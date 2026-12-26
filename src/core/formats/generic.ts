import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import {
  DEFAULT_FAV_NAMES, emptyDb, formatPosition, indexDb, newChannel, newId, qualityOf,
  type Channel, type ChannelDb, type Codec, type Polarization,
} from '../schema';

/** صف مسطح: الشكل المشترك لـ CSV وXML وأي مصدر خارجي. */
export interface FlatRow {
  number: number; kind: 'tv' | 'radio'; name: string; nameAr: string; nameEn: string;
  satellite: string; position: number; frequency: number; polarization: Polarization; symbolRate: number; fec: string; system: string;
  sid: number; tsid: number; onid: number; vpid: number; apid: number; pcr: number; pmt: number;
  codec: Codec; quality: string; scrambled: boolean; lock: boolean; skip: boolean; favs: string;
}
const COLUMNS: (keyof FlatRow)[] = [
  'number', 'kind', 'name', 'nameAr', 'nameEn', 'satellite', 'position', 'frequency', 'polarization', 'symbolRate', 'fec', 'system',
  'sid', 'tsid', 'onid', 'vpid', 'apid', 'pcr', 'pmt', 'codec', 'quality', 'scrambled', 'lock', 'skip', 'favs',
];

const favList = (mask: number) => Array.from({ length: 16 }, (_, i) => i + 1).filter((i) => (mask >> (i - 1)) & 1).join('|');
const favMask = (s: string) => s.split(/[|,;\s]+/).map(Number).filter((n) => n >= 1 && n <= 16).reduce((m, n) => m | (1 << (n - 1)), 0);

export function flatten(db: ChannelDb): FlatRow[] {
  const ix = indexDb(db);
  const n = { tv: 0, radio: 0 };
  return db.channels.map((c) => {
    const t = c.tpId ? ix.tp.get(c.tpId) : undefined;
    const s = t && ix.sat.get(t.satId);
    return {
      number: ++n[c.kind], kind: c.kind, name: c.name, nameAr: c.nameAr ?? '', nameEn: c.nameEn ?? '',
      satellite: s?.name ?? '', position: s?.position ?? 0, frequency: t?.freq ?? 0, polarization: t?.pol ?? 'H',
      symbolRate: t?.sr ?? 0, fec: t?.fec ?? '', system: t?.system ?? '',
      sid: c.sid, tsid: c.tsid, onid: c.onid, vpid: c.vpid, apid: c.apid, pcr: c.pcr, pmt: c.pmt,
      codec: c.codec, quality: qualityOf(c), scrambled: c.scrambled, lock: c.lock, skip: c.skip, favs: favList(c.favs),
    };
  });
}

const ALIASES: Record<string, keyof FlatRow> = {};
const alias = (k: keyof FlatRow, ...names: string[]) => [k, ...names].forEach((n) => { ALIASES[norm(n)] = k; });
function norm(s: string) { return s.toLowerCase().replace(/[\s_\-.()/]+/g, ''); }
alias('name', 'channel', 'channel name', 'title', 'service', 'service name', 'اسم القناة', 'القناة', 'الاسم');
alias('nameAr', 'name_ar', 'arabic', 'الاسم العربي'); alias('nameEn', 'name_en', 'english', 'الاسم الإنجليزي');
alias('kind', 'type', 'النوع'); alias('satellite', 'sat', 'القمر'); alias('position', 'orbital', 'الموقع المداري');
alias('frequency', 'freq', 'tp', 'التردد'); alias('polarization', 'pol', 'polarity', 'الاستقطاب');
alias('symbolRate', 'sr', 'symbol rate', 'معدل الترميز', 'الترميز'); alias('fec', 'معامل التصحيح'); alias('system', 'delivery');
alias('sid', 'service id', 'serviceid'); alias('tsid', 'ts id'); alias('onid', 'nid', 'network id');
alias('vpid', 'video pid', 'videopid'); alias('apid', 'audio pid', 'audiopid'); alias('pcr', 'pcr pid'); alias('pmt', 'pmt pid');
alias('codec', 'video type'); alias('scrambled', 'encrypted', 'ca', 'مشفرة', 'التشفير'); alias('lock', 'locked', 'قفل', 'القفل');
alias('skip', 'skipped', 'hidden', 'تخطي', 'التخطي'); alias('favs', 'fav', 'favorite', 'favourites', 'المفضلة'); alias('number', 'no', 'lcn', 'الرقم');

const truthy = (v: string) => /^(1|true|yes|y|x|\$|نعم|مشفرة?)$/i.test(v.trim());
const int = (v: string | undefined) => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.-]/g, ''))); return Number.isFinite(n) && n > 0 ? n : 0; };
const pid = (v: string | undefined) => { const n = int(v); return n > 0x1fff ? 0 : n; };
const u16 = (v: string | undefined) => { const n = int(v); return n > 0xffff ? 0 : n; };

export function unflatten(rows: Partial<Record<keyof FlatRow, string>>[]): ChannelDb {
  const db = emptyDb();
  const sats = new Map<string, string>();
  const tps = new Map<string, string>();
  for (const r of rows) {
    const name = (r.name || r.nameAr || r.nameEn || '').trim();
    if (!name) continue;
    let tpId: string | null = null;
    let freq = int(r.frequency);
    if (freq >= 1_000_000) freq = Math.round(freq / 1000);
    if (freq) {
      const satName = r.satellite?.trim() || 'Satellite';
      let satId = sats.get(satName);
      if (!satId) {
        satId = newId('s');
        sats.set(satName, satId);
        const inName = /(\d+(?:\.\d+)?)\s*°?\s*([EW])\b/i.exec(satName);
        const position = Number(r.position) || (inName ? Number(inName[1]) * (inName[2].toUpperCase() === 'W' ? -1 : 1) : 0);
        db.satellites.push({ id: satId, name: satName, position, lnbLow: 9750, lnbHigh: 10600 });
      }
      const pol = (/^[HVLR]/i.exec((r.polarization ?? '').trim())?.[0].toUpperCase() ?? 'H') as Polarization;
      const sr = u16(r.symbolRate) || 27500;
      const key = `${satId}|${freq}|${pol}|${sr}`;
      tpId = tps.get(key) ?? null;
      if (!tpId) {
        tpId = newId('t');
        tps.set(key, tpId);
        db.transponders.push({ id: tpId, satId, freq, pol, sr, fec: r.fec || undefined, system: r.system === 'DVB-S2' ? 'DVB-S2' : r.system === 'DVB-S' ? 'DVB-S' : undefined });
      }
    }
    const codec = (['mpeg2', 'h264', 'hevc'] as const).find((c) => c === r.codec?.toLowerCase().replace(/[.\-]/g, '').replace('h265', 'hevc'));
    db.channels.push(newChannel({
      name, nameAr: r.nameAr || undefined, nameEn: r.nameEn || undefined, kind: /^(r|رادي)/i.test(r.kind ?? '') ? 'radio' : 'tv', tpId,
      sid: u16(r.sid), tsid: u16(r.tsid), onid: u16(r.onid), vpid: pid(r.vpid), apid: pid(r.apid), pcr: pid(r.pcr), pmt: pid(r.pmt),
      codec: codec ?? 'unknown', scrambled: truthy(r.scrambled ?? ''), lock: truthy(r.lock ?? ''), skip: truthy(r.skip ?? ''), favs: favMask(r.favs ?? ''),
    }));
  }
  if (!db.channels.length) throw new Error('لم يُعثر على أي قناة. تأكد من وجود عمود أو حقل باسم name.');
  return db;
}

/* ---------- CSV ---------- */

/** يمنع تفسير الخلية كمعادلة عند فتح الملف في Excel. */
const csvCell = (v: unknown) => {
  const s = String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (db: ChannelDb) =>
  '\ufeff' + [COLUMNS.join(','), ...flatten(db).map((r) => COLUMNS.map((c) => csvCell(typeof r[c] === 'boolean' ? Number(r[c]) : r[c])).join(','))].join('\r\n') + '\r\n';

export function splitCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function parseCsv(text: string): ChannelDb {
  const head = text.slice(0, text.indexOf('\n') < 0 ? undefined : text.indexOf('\n'));
  const delimiter = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const [header, ...rows] = splitCsv(text, delimiter);
  const keys = (header ?? []).map((h) => ALIASES[norm(h)]);
  if (!keys.some((k) => k === 'name' || k === 'nameAr' || k === 'nameEn')) throw new Error('ملف CSV بلا عمود لاسم القناة (name / channel / اسم القناة).');
  return unflatten(rows.map((r) => Object.fromEntries(keys.flatMap((k, i) => (k ? [[k, (r[i] ?? '').replace(/^'(?=[=+\-@])/, '')]] : [])))));
}

/* ---------- XML ---------- */

export function toXml(db: ChannelDb): string {
  const channel = flatten(db).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'boolean' ? Number(v) : v])));
  return new XMLBuilder({ format: true, processEntities: true }).build({
    '?xml': { '@_version': '1.0', '@_encoding': 'UTF-8' }, channelList: { version: 1, channel },
  }).replace('<?xml>', '<?xml').replace(/<\?xml[^>]*>/, '<?xml version="1.0" encoding="UTF-8"?>');
}

export function parseXml(text: string): ChannelDb {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false, parseAttributeValue: false, processEntities: true }).parse(text);
  const found: Record<string, unknown>[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node !== 'object' || node === null) return;
    for (const [k, v] of Object.entries(node)) {
      if (/^(channel|service|program|ch)$/i.test(k)) for (const x of Array.isArray(v) ? v : [v]) if (typeof x === 'object' && x) found.push(x);
      walk(v);
    }
  };
  walk(doc);
  return unflatten(found.map((x) => Object.fromEntries(Object.entries(x).flatMap(([k, v]) => {
    const key = ALIASES[norm(k)];
    return key && typeof v !== 'object' ? [[key, String(v)]] : [];
  }))));
}

/* ---------- JSON ---------- */

const b64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const JSON_FORMAT = 'receiver-hub/channel-db';

/** نسخة احتياطية كاملة: تشمل السجلات الخام، فتعود القائمة قابلة للحقن بلا فقد. */
export function toJson(db: ChannelDb): string {
  return JSON.stringify({ format: JSON_FORMAT, version: 1, exportedAt: new Date().toISOString(), db }, (_k, v) => (v instanceof Uint8Array ? { $b64: b64(v) } : v));
}

export function parseJson(text: string): ChannelDb {
  const j = JSON.parse(text, (_k, v) => (v && typeof v === 'object' && typeof v.$b64 === 'string' ? unb64(v.$b64) : v));
  if (j?.format === JSON_FORMAT) {
    const d = j.db as ChannelDb;
    if (!Array.isArray(d?.channels) || !Array.isArray(d.transponders) || !Array.isArray(d.satellites)) throw new Error('نسخة JSON الاحتياطية ناقصة.');
    // معرّفات جديدة لكل العناصر: تمنع التصادم عند الدمج مع القائمة المفتوحة
    const map = new Map<string, string>();
    const re = (id: string, p: string) => { if (!map.has(id)) map.set(id, newId(p)); return map.get(id)!; };
    return {
      satellites: d.satellites.map((s) => ({ ...s, id: re(s.id, 's') })),
      transponders: d.transponders.map((t) => ({ ...t, id: re(t.id, 't'), satId: re(t.satId, 's') })),
      channels: d.channels.map((c) => ({ ...newChannel({ name: String(c.name ?? '') }), ...c, id: newId('c'), tpId: c.tpId ? re(c.tpId, 't') : null })),
      favNames: Array.isArray(d.favNames) && d.favNames.length === 16 ? d.favNames : [...DEFAULT_FAV_NAMES],
    };
  }
  const list: unknown = Array.isArray(j) ? j : j?.channels;
  if (!Array.isArray(list)) throw new Error('ملف JSON لا يحتوي قائمة channels.');
  return unflatten(list.map((x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).flatMap(([k, v]) => {
    const key = ALIASES[norm(k)];
    return key && v !== null && typeof v !== 'object' ? [[key, String(v)]] : [];
  }))));
}

/* ---------- M3U (SAT>IP) ---------- */

export function toM3u(db: ChannelDb, host = 'SATIP-SERVER'): string {
  const ix = indexDb(db);
  const one = (s: string) => s.replace(/[\r\n"]+/g, ' ');
  const line = (c: Channel) => {
    const t = c.tpId ? ix.tp.get(c.tpId) : undefined;
    const s = t && ix.sat.get(t.satId);
    if (!t) return [];
    const pids = [0, c.pmt, c.vpid, c.apid, c.pcr].filter((p, i, a) => (i === 0 || (p && p !== 0x1fff)) && a.indexOf(p) === i).join(',');
    const q = [`freq=${t.freq}`, `pol=${t.pol.toLowerCase()}`, `sr=${t.sr}`, t.system && `msys=${t.system === 'DVB-S2' ? 'dvbs2' : 'dvbs'}`, t.fec && `fec=${t.fec.replace('/', '')}`, `pids=${pids}`].filter(Boolean).join('&');
    return [`#EXTINF:-1 group-title="${one(s ? `${s.name} ${formatPosition(s.position)}` : '')}"${c.kind === 'radio' ? ' radio="true"' : ''},${one(c.name)}`, `rtsp://${host}/?src=1&${q}`];
  };
  return ['#EXTM3U', ...db.channels.flatMap(line)].join('\n') + '\n';
}
