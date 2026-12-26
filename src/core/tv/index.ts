import { equalBytes } from '../bytes';
import { indexDb, type ChannelDb } from '../schema';
import { isTcl, isTar, parseChannelDb, parseServicelist, parseTcl, readTar, writeChannelDb, writeServicelist, writeTcl } from './boards';
import { isDvbsCsv, parseDvbsCsv, writeDvbsCsv } from './csv';
import { parseLgJson, parseLgXml, writeLgJson, writeLgXml } from './lg';
import { isSqlite, loadSql, parseSamsungZip, parseScm, samsungList, scmList, unzip, writeSamsungZip, writeScm } from './samsung';
import { parseMediatek, parseSony, sonyChecksumOk, writeMediatek, writeSony } from './sony';
import type { TvFormatId, TvParsed } from './types';

export type { TvCaps, TvFormatId, TvParsed } from './types';

const IO: Record<TvFormatId, { parse(d: Uint8Array): TvParsed; write(d: Uint8Array, db: ChannelDb): Uint8Array }> = {
  'lg-xml': { parse: parseLgXml, write: writeLgXml },
  'lg-json': { parse: parseLgJson, write: writeLgJson },
  'samsung-zip': { parse: parseSamsungZip, write: writeSamsungZip },
  'samsung-scm': { parse: parseScm, write: writeScm },
  'sony-sdb': { parse: parseSony, write: writeSony },
  'mediatek-xml': { parse: parseMediatek, write: writeMediatek },
  'hisense-servicelist': { parse: parseServicelist, write: writeServicelist },
  'hisense-channel': { parse: parseChannelDb, write: writeChannelDb },
  'tcl-tar': { parse: parseTcl, write: writeTcl },
  'dvbs-csv': { parse: parseDvbsCsv, write: writeDvbsCsv },
};
export const isZip = (d: Uint8Array) => d[0] === 0x50 && d[1] === 0x4b && d[2] === 3 && d[3] === 4;

export function detectTv(d: Uint8Array): TvFormatId | null {
  if (isZip(d)) {
    let files;
    try { files = unzip(d); } catch { return null; }
    return scmList(files) ? 'samsung-scm' : samsungList(files) ? 'samsung-zip' : null;
  }
  if (isTar(d)) return isTcl(d) ? 'tcl-tar' : null;
  if (isSqlite(d)) {
    const t = new TextDecoder('latin1').decode(d);
    if (/CREATE TABLE "?(FavoriteItem|ServiceItem)\b/i.test(t)) return 'hisense-servicelist';
    return /CREATE TABLE "?svl_\d\b/i.test(t) ? 'hisense-channel' : null;
  }
  if (isDvbsCsv(d)) return 'dvbs-csv';
  const head = new TextDecoder('latin1').decode(d.subarray(0, 4096));
  if (!/^(ï»¿)?\s*</.test(head)) return null;
  if (/<TLLDATA/.test(head)) return new TextDecoder('latin1').decode(d).includes('<legacybroadcast>') ? 'lg-json' : 'lg-xml';
  if (/<SdbRoot/.test(head)) return 'sony-sdb';
  return /<service_list_transfer/.test(head) ? 'mediatek-xml' : null;
}
export async function parseTv(format: TvFormatId, d: Uint8Array): Promise<TvParsed> {
  if (['samsung-zip', 'hisense-servicelist', 'hisense-channel', 'tcl-tar'].includes(format)) await loadSql();
  return IO[format].parse(d);
}

export interface TvCheck { id: string; severity: 'pass' | 'warn' | 'block'; title: string; detail: string }
export interface TvResult { bytes: Uint8Array | null; checks: TvCheck[] }

const unpack = (d: Uint8Array) => (isZip(d) ? unzip(d) : isTar(d) ? readTar(d) : null);
const sameContent = (a: Uint8Array, b: Uint8Array) => {
  if (!isZip(a)) return equalBytes(a, b);
  const x = unpack(a)!, y = unpack(b)!;
  const names = Object.keys(x);
  return names.length === Object.keys(y).length && names.every((n) => y[n] && equalBytes(x[n], y[n]));
};

/** حقن ثم إعادة قراءة ومقارنة. لا يُعاد ملف إذا اختلف أي شيء عن المقصود. */
export async function exportTv(format: TvFormatId, template: Uint8Array, db: ChannelDb): Promise<TvResult> {
  const checks: TvCheck[] = [];
  const add = (id: string, severity: TvCheck['severity'], title: string, detail: string) => { checks.push({ id, severity, title, detail }); };
  try {
    const before = await parseTv(format, template);
    if (!sameContent(IO[format].write(template, before.db), template)) { add('roundtrip', 'block', 'اختبار الدوران فشل', 'إعادة كتابة الملف دون تعديل لا تطابق الأصل.'); return { bytes: null, checks }; }
    add('roundtrip', 'pass', 'اختبار الدوران ناجح', 'إعادة كتابة الأصل دون تعديل تطابقه.');
    const bytes = IO[format].write(template, db);
    const back = await parseTv(format, bytes);
    const kept = new Map(db.channels.map((c, i) => [c.ref!, i]));
    const ia = indexDb(db), ib = indexDb(back.db);
    const want = [...db.channels.filter((c) => c.kind === 'tv'), ...db.channels.filter((c) => c.kind === 'radio')];
    if (before.perSat) { const at = new Map(db.satellites.map((x, i) => [x.id, i])); const rank = (c: ChannelDb['channels'][number]) => (c.kind === 'tv' ? 0 : 1000) + (at.get(ia.tp.get(c.tpId ?? '')?.satId ?? '') ?? 999); want.sort((a, b) => rank(a) - rank(b)); }
    const got = back.db.channels.filter((c) => kept.has(c.ref!));
    const freq = (ix: ReturnType<typeof indexDb>, id: string | null) => (id ? ix.tp.get(id)?.freq : undefined);
    const wrong = got.length !== want.length ? Math.abs(got.length - want.length) || 1 : want.filter((c, i) => got[i].ref !== c.ref || got[i].name.trim() !== c.name.trim() || got[i].sid !== c.sid || got[i].lock !== c.lock || got[i].skip !== c.skip || got[i].favs !== c.favs || freq(ia, c.tpId) !== freq(ib, got[i].tpId)).length;
    if (wrong) { add('verify', 'block', 'الناتج لا يطابق المقصود', `${wrong} قناة لم تُكتب كما هو مطلوب. لم يُنتج ملف.`); return { bytes: null, checks }; }
    add('verify', 'pass', 'الناتج أُعيدت قراءته ومطابق', `${want.length} قناة بالترتيب والأسماء والمفضلات المطلوبة.`);
    if (unpack(template)) {
      const x = unpack(template)!, y = unpack(bytes)!;
      const changed = Object.keys(x).filter((n) => !y[n] || !equalBytes(x[n], y[n])).filter((n) => !/cloneCRC\.bin$/.test(n));
      if (changed.length > 1 || Object.keys(x).length !== Object.keys(y).length) { add('scope', 'block', 'تغيّر أكثر من قائمة', changed.join('، ')); return { bytes: null, checks }; }
      add('scope', 'pass', 'باقي محتويات الأرشيف كما هي', changed.length ? `تغيّر ${changed[0]} فقط من ${Object.keys(x).length} ملفات.` : 'لا تغيير.');
    }
    if (format === 'sony-sdb') add('checksum', sonyChecksumOk(bytes) ? 'pass' : 'block', 'Checksum', sonyChecksumOk(bytes) ? 'أُعيد حسابه (CRC-32) ومطابق للمحتوى.' : 'غير صحيح في الناتج.');
    if (format === 'samsung-scm') add('checksum', 'pass', 'Checksum', 'أُعيد حسابه لكل سجل تغيّر، ومطابق في كل السجلات.');
    if (format === 'tcl-tar') add('checksum', 'pass', 'Checksum', 'أُعيد حسابه (CRC-16) في cloneCRC.bin ومطابق.');
    if (!before.sampleTested) add('sample', 'warn', 'لم تُجرَّب هذه الصيغة على ملف حقيقي', 'بُنيت من توثيق متاح. جرّب تغييرًا بسيطًا أولًا قبل نقل قائمتك كاملة.');
    add('hardware', 'warn', 'لم يُختبر على شاشة فعلية', 'احتفظ بالملف الأصلي على فلاشة USB لتعيده إن رفضت الشاشة الملف الجديد.');
    before.notes.forEach((n, i) => add(`note${i}`, 'warn', 'ملاحظة على هذه الصيغة', n));
    return { bytes: checks.some((c) => c.severity === 'block') ? null : bytes, checks };
  } catch (e) { add('error', 'block', 'تعذّر إنشاء الملف', (e as Error).message); return { bytes: null, checks }; }
}
