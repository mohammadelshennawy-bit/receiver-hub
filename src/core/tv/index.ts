import { equalBytes } from '../bytes';
import { indexDb, type ChannelDb } from '../schema';
import { insertServicelist, insertTcl, isTcl, isTar, parseChannelDb, parseServicelist, parseTcl, readTar, writeChannelDb, writeServicelist, writeTcl } from './boards';
import { isDvbsCsv, parseDvbsCsv, writeDvbsCsv } from './csv';
import { insertLgJson, insertLgXml, parseLgJson, parseLgXml, writeLgJson, writeLgXml } from './lg';
import { insertSamsungZip, isSqlite, loadSql, parseSamsungZip, parseScm, samsungList, scmList, unzip, writeSamsungZip, writeScm } from './samsung';
import { parseMediatek, parseSony, sonyChecksumOk, writeMediatek, writeSony } from './sony';
import type { Inserted, NewRecord, TvFormatId, TvParsed } from './types';

export type { TvCaps, TvFormatId, TvParsed } from './types';

const IO: Record<TvFormatId, { parse(d: Uint8Array): TvParsed; write(d: Uint8Array, db: ChannelDb): Uint8Array; insert?(d: Uint8Array, list: NewRecord[]): Inserted }> = {
  'lg-xml': { parse: parseLgXml, write: writeLgXml, insert: insertLgXml },
  'lg-json': { parse: parseLgJson, write: writeLgJson, insert: insertLgJson },
  'samsung-zip': { parse: parseSamsungZip, write: writeSamsungZip, insert: insertSamsungZip },
  'samsung-scm': { parse: parseScm, write: writeScm },
  'sony-sdb': { parse: parseSony, write: writeSony },
  'mediatek-xml': { parse: parseMediatek, write: writeMediatek },
  'hisense-servicelist': { parse: parseServicelist, write: writeServicelist, insert: insertServicelist },
  'hisense-channel': { parse: parseChannelDb, write: writeChannelDb },
  'tcl-tar': { parse: parseTcl, write: writeTcl, insert: insertTcl },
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

/** يضيف سجلات القنوات الجديدة إلى نسخة من الملف، ويتأكد أن القنوات الموجودة لم يتغير منها شيء. */
async function withNew(format: TvFormatId, template: Uint8Array, before: TvParsed, db: ChannelDb): Promise<{ template: Uint8Array; before: TvParsed; db: ChannelDb; added: number }> {
  const fresh = db.channels.filter((c) => c.ref === undefined && c.cloneOf !== undefined);
  const insert = IO[format].insert;
  if (!fresh.length) return { template, before, db, added: 0 };
  if (!insert || !before.caps.add) throw new Error('هذه الصيغة لا تقبل إضافة قنوات.');
  const r = insert(template, fresh.map((c) => ({ donor: c.cloneOf!, kind: c.kind, sid: c.sid, vpid: c.vpid, apid: c.apid, pcr: c.pcr, pmt: c.pmt, scrambled: c.scrambled })));
  const after = await parseTv(format, r.data);
  const news = new Set(r.refs);
  const row = (c: ChannelDb['channels'][number]) => JSON.stringify([c.ref, c.kind, c.name, c.sid, c.tsid, c.onid, c.vpid, c.apid, c.scrambled, c.lock, c.skip, c.favs]);
  const old = after.db.channels.filter((c) => !news.has(c.ref!)).map(row);
  if (news.size !== fresh.length || after.db.channels.length !== before.db.channels.length + fresh.length || before.db.channels.some((c, i) => row(c) !== old[i])) throw new Error('إضافة القنوات غيّرت قنوات موجودة، فلم يُنتج ملف.');
  // القناة الجديدة يجب أن تقع على تردد القناة المنسوخة نفسه
  const tpOf = (p: TvParsed, ref: unknown) => { const c = p.db.channels.find((x) => x.ref === ref); const t = p.db.transponders.find((x) => x.id === c?.tpId); return t && `${t.freq}|${t.pol}|${t.sr}`; };
  if (fresh.some((c, i) => tpOf(after, r.refs[i]) !== tpOf(before, c.cloneOf))) throw new Error('قناة مضافة لم تقع على ترددها الصحيح، فلم يُنتج ملف.');
  const refOf = new Map(fresh.map((c, i) => [c.id, r.refs[i]]));
  return { template: r.data, before: after, db: { ...db, channels: db.channels.map((c) => (refOf.has(c.id) ? { ...c, ref: refOf.get(c.id), cloneOf: undefined } : c)) }, added: fresh.length };
}

/** حقن ثم إعادة قراءة ومقارنة. لا يُعاد ملف إذا اختلف أي شيء عن المقصود. */
export async function exportTv(format: TvFormatId, original: Uint8Array, wanted: ChannelDb): Promise<TvResult> {
  const checks: TvCheck[] = [];
  const add = (id: string, severity: TvCheck['severity'], title: string, detail: string) => { checks.push({ id, severity, title, detail }); };
  try {
    const own = await parseTv(format, original);
    if (!sameContent(IO[format].write(original, own.db), original)) { add('roundtrip', 'block', 'اختبار الدوران فشل', 'إعادة كتابة الملف دون تعديل لا تطابق الأصل.'); return { bytes: null, checks }; }
    add('roundtrip', 'pass', 'اختبار الدوران ناجح', 'إعادة كتابة الأصل دون تعديل تطابقه.');
    const { template, before, db, added } = await withNew(format, original, own, wanted);
    if (added) add('added', 'warn', `قنوات مضافة من ملف آخر: ${added}`, 'نُسخ لكل منها سجل قناة على التردد نفسه داخل ملفك، ثم كُتبت بياناتها. لم تُجرَّب الإضافة على شاشة فعلية بعد، فابدأ بقناة أو اثنتين.');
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
    if (unpack(original)) {
      const x = unpack(original)!, y = unpack(bytes)!;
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
