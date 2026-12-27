import { unzipSync, zipSync } from 'fflate';
import type { Database, SqlJsStatic } from 'sql.js';
import { equalBytes } from '../bytes';
import { emptyDb, newId, type Channel, type ChannelDb } from '../schema';
import { codecOfService, kindOfService, nextNumbers, renumber, type Inserted, type NewRecord, type Slot, type TvParsed } from './types';

export type Files = Record<string, Uint8Array>;
export const unzip = (data: Uint8Array): Files => unzipSync(data);
const zip = (files: Files) => zipSync(files, { level: 6, mtime: '1980-01-01T00:00:00' });

let sql: SqlJsStatic | null = null;
export async function loadSql(): Promise<void> {
  if (sql) return;
  const init = (await import('sql.js')).default;
  if (typeof window === 'undefined') sql = await init();
  else { const { default: url } = await import('sql.js/dist/sql-wasm-browser.wasm?url'); sql = await init({ locateFile: () => url }); }
}
export const openDb = (b: Uint8Array): Database => { if (!sql) throw new Error('محرك SQLite غير محمّل.'); return new sql.Database(b); };
export const rowsOf = (d: Database, q: string) => { const r = d.exec(q)[0]; return r ? r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : []; };

type Cell = string | number | null | Uint8Array;
/** ينسخ صفًا داخل جدوله بكل أعمدته، ما عدا القيم المعطاة. القيمة big تُكتب عددًا كاملًا بلا فقد دقة. */
export function cloneRow(d: Database, table: string, where: string, args: Cell[], values: Record<string, Cell | { big: string }>, omit: string[] = []) {
  const cols = rowsOf(d, `pragma table_info("${table}")`).map((r) => String(r.name)).filter((c) => !omit.includes(c));
  const given = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  const params: Cell[] = [];
  const list = cols.map((c) => {
    const v = given.get(c.toLowerCase());
    if (v === undefined) return `"${c}"`;
    if (v && typeof v === 'object' && 'big' in v) { params.push(v.big); return 'cast(? as integer)'; }
    params.push(v as Cell);
    return '?';
  });
  d.run(`insert into "${table}" (${cols.map((c) => `"${c}"`).join(',')}) select ${list.join(',')} from "${table}" where ${where}`, [...params, ...args]);
  if (d.getRowsModified() !== 1) throw new Error(`تعذّر نسخ سجل القناة داخل جدول ${table}.`);
}

/** رقم الخدمة داخل srvId */
const sidOf = (srvId: string) => Number((BigInt(srvId) >> 23n) & 0xffffn);

/* ---------- Samsung .zip: ‏Tizen من 2015 (سلسلة J) وما بعدها، قواعد SQLite ---------- */

type NameEnc = 'be' | 'le' | 'envelope';
/** النص مخزن UTF-16 بترتيب بايتات معكوس عن ترميز القاعدة، ونسخة 1242 تغلفه داخل UTF-8. */
function detectEnc(names: Uint8Array[]): NameEnc {
  let even = 0, odd = 0, high = 0, total = 0;
  for (const b of names) { total += b.length; for (let i = 0; i < b.length; i++) { if (b[i] >= 0x80) high++; else if (b[i] === 0) { if (i % 2) odd++; else even++; } } }
  return total && high >= total * 0.95 ? 'envelope' : even >= odd ? 'be' : 'le';
}
function decodeName(b: Uint8Array | null, enc: NameEnc): string {
  if (!b) return '';
  if (enc !== 'envelope') return new TextDecoder(enc === 'be' ? 'utf-16be' : 'utf-16le').decode(b.length % 2 ? b.subarray(0, -1) : b).replace(/\0/g, '').trim();
  let out = '';
  for (let i = 0; i + 2 < b.length && b[i] >= 0xe0 && b[i] < 0xf0; i += 3) {
    const u = ((b[i] & 15) << 4) | ((b[i + 1] & 0x3c) >> 2) | ((((b[i + 1] & 3) << 6) | (b[i + 2] & 0x3f)) << 8);
    if (u && u !== 0xfdff && u !== 0xfffd) out += String.fromCharCode(u);
  }
  return out.trim();
}
const encodeName = (s: string, enc: NameEnc) => { const b = new Uint8Array(s.length * 2); const v = new DataView(b.buffer); for (let i = 0; i < s.length; i++) v.setUint16(i * 2, s.charCodeAt(i), enc === 'le'); return b; };
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const isSqlite = (b: Uint8Array) => b.length > 512 && new TextDecoder('latin1').decode(b.subarray(0, 15)) === 'SQLite format 3';
export function samsungList(files: Files): string | null {
  const c = Object.keys(files).filter((n) => /(^|\/)dvb[sct][^/.]*$/.test(n) && isSqlite(files[n]));
  return c.find((n) => /dvbs/.test(n)) ?? c.sort((a, b) => files[b].length - files[a].length)[0] ?? null;
}
const QUERY = `select cast(SRV.srvId as text) id, CHNL.chNum tp, CHNL.freq freq, major, progNum sid, cast(srvName as blob) name, srvType type, hidden, scrambled, lockMode, numSel, tsid, onid, vidPid
  from SRV join SRV_DVB on SRV.srvId=SRV_DVB.srvId join CHNL on CHNL.chId=SRV.chId where ifnull(elim,0)=0 order by major, SRV.srvId`;
const slotsOf = (rows: Record<string, unknown>[]): Slot[] => rows.flatMap((r) => { const kind = kindOfService(Number(r.type)); return kind ? [{ ref: String(r.id), kind, number: Number(r.major) }] : []; });

export function parseSamsungZip(data: Uint8Array): TvParsed {
  const files = unzip(data);
  const list = samsungList(files);
  if (!list) throw new Error('ملف Samsung لا يحتوي قائمة قنوات رقمية.');
  const db = emptyDb();
  const sats = new Map<number, string>(), tps = new Map<number, string>();
  const d = openDb(files[list]);
  try {
    const rows = rowsOf(d, QUERY);
    const enc = detectEnc(rows.map((r) => r.name).filter((x): x is Uint8Array => x instanceof Uint8Array));
    const satFile = Object.keys(files).find((n) => /(^|\/)sat$/.test(n) && isSqlite(files[n]));
    if (satFile && /dvbs/.test(list)) {
      const used = new Set(rows.map((r) => Number(r.tp)));
      const q = openDb(files[satFile]);
      try {
        const info = new Map(rowsOf(q, 'select satId, cast(satName as blob) name, satPos, satDir from SAT').map((r) => [Number(r.satId), r]));
        for (const t of rowsOf(q, 'select tpId, satId, tpFreq, tpPol, tpSr from SAT_TP')) {
          if (!used.has(Number(t.tpId))) continue;
          const sid = Number(t.satId);
          if (!sats.has(sid)) { const s = info.get(sid); const id = newId('s'); sats.set(sid, id); db.satellites.push({ id, name: decodeName(s?.name as Uint8Array, enc) || `Sat ${sid}`, position: (Math.abs(Number(s?.satPos ?? 0)) / 10) * (Number(s?.satDir) === 0 ? -1 : 1) }); }
          const id = newId('t');
          tps.set(Number(t.tpId), id);
          db.transponders.push({ id, satId: sats.get(sid)!, freq: Math.round(Number(t.tpFreq) / 1000), sr: Number(t.tpSr) > 100_000 ? Number(t.tpSr) / 1000 : Number(t.tpSr), pol: Number(t.tpPol) === 0 ? 'H' : 'V' });
        }
      } finally { q.close(); }
    }
    const fav = new Map<string, number>();
    for (const r of rowsOf(d, 'select cast(srvId as text) srvId, fav from SRV_FAV where pos >= 0')) fav.set(String(r.srvId), (fav.get(String(r.srvId)) ?? 0) | (1 << (Number(r.fav) - 1)));
    const chans = rows.flatMap((r): Channel[] => {
      const kind = kindOfService(Number(r.type));
      return kind ? [{ id: newId('c'), ref: String(r.id), kind, name: decodeName(r.name as Uint8Array, enc), tpId: tps.get(Number(r.tp)) ?? null, sid: Number(r.sid), tsid: Number(r.tsid), onid: Number(r.onid), vpid: Number(r.vidPid) || 0, apid: 0, pcr: 0, pmt: 0, scrambled: !!r.scrambled, codec: codecOfService(Number(r.type)), lock: !!r.lockMode, skip: r.numSel === 0, favs: fav.get(String(r.id)) ?? 0 }] : [];
    });
    if (!chans.length) throw new Error('قائمة القنوات في ملف Samsung فارغة.');
    db.channels = [...chans.filter((c) => c.kind === 'tv'), ...chans.filter((c) => c.kind === 'radio')];
    return {
      format: 'samsung-zip', brand: 'Samsung', label: `Samsung Tizen (.zip، قائمة ${list.split('/').pop()})`, db, sampleTested: true,
      caps: { rename: enc !== 'envelope', remove: 'delete', lock: true, skip: true, favs: 5, ...(enc !== 'envelope' && tps.size > 0 && rows.every((r) => sidOf(String(r.id)) === Number(r.sid)) && { add: { pids: true } }) },
      notes: enc === 'envelope' ? ['أسماء هذه النسخة (1242) لا يُعاد كتابتها بأمان، فتعديل الأسماء متوقف.'] : [],
    };
  } finally { d.close(); }
}

export function insertSamsungZip(data: Uint8Array, list: NewRecord[]): Inserted {
  const files = unzip(data);
  const name = samsungList(files)!;
  const d = openDb(files[name]);
  try {
    const next = nextNumbers(slotsOf(rowsOf(d, QUERY)));
    d.run('begin');
    const refs = list.map((r) => {
      const donor = String(r.donor);
      const own = rowsOf(d, `select progNum sid from SRV where srvId=${BigInt(donor)}`)[0];
      if (!own) throw new Error('السجل المطلوب نسخه غير موجود في الملف.');
      // srvId: رقم الخدمة من البت 23، ورقم القناة من البت 10، وما فوقهما يصف القمر والتردد
      const sid = Number(own.sid);
      if (sidOf(donor) !== sid) throw new Error('أرقام القنوات في هذه النسخة من ملفات Samsung بتركيب غير معروف، فلا تُضاف إليها قنوات.');
      const num = next(r.kind);
      const id = String((BigInt(donor) & ~(0x1fffffffn << 10n)) | (BigInt(r.sid) << 23n) | (BigInt(num & 0x1fff) << 10n));
      cloneRow(d, 'SRV', 'srvId=cast(? as integer)', [donor], { srvId: { big: id }, major: num, progNum: r.sid, vidPid: r.vpid || 0x1fff, pcr: r.pcr || r.vpid || r.apid, scrambled: r.scrambled ? 1 : 0, lockMode: 0, numSel: 1, hidden: 0 });
      cloneRow(d, 'SRV_DVB', 'srvId=cast(? as integer)', [donor], { srvId: { big: id } });
      return id;
    });
    d.run('commit');
    d.run('reindex');
    return { data: zip({ ...files, [name]: d.export() }), refs };
  } finally { d.close(); }
}
export function writeSamsungZip(data: Uint8Array, db: ChannelDb): Uint8Array {
  const files = unzip(data);
  const list = samsungList(files)!;
  const orig = new Map(parseSamsungZip(data).db.channels.map((c) => [c.ref!, c]));
  const d = openDb(files[list]);
  let dirty = false;
  const run = (q: string, p: (number | string)[] = []) => { d.run(q, p); dirty = true; };
  try {
    const rows = rowsOf(d, QUERY);
    const enc = detectEnc(rows.map((r) => r.name).filter((x): x is Uint8Array => x instanceof Uint8Array));
    const slots = slotsOf(rows);
    const { number, removed } = renumber(slots, db);
    d.run('begin');
    for (const s of slots) if (!removed.has(s.ref) && number.get(s.ref) !== s.number) run('update SRV set major=? where srvId=cast(? as integer)', [number.get(s.ref)!, s.ref]);
    if (removed.size) {
      const tables = rowsOf(d, "select name from sqlite_master where type='table' and sql like '%srvId integer%'").map((r) => String(r.name)).sort((a, b) => Number(a === 'SRV') - Number(b === 'SRV'));
      for (const ref of removed) for (const t of tables) run(`delete from "${t.replace(/"/g, '""')}" where srvId=cast(? as integer)`, [ref]);
    }
    for (const c of db.channels) {
      const o = orig.get(c.ref!)!;
      if (c.lock !== o.lock) run('update SRV set lockMode=? where srvId=cast(? as integer)', [c.lock ? 1 : 0, c.ref!]);
      if (c.skip !== o.skip) run('update SRV set numSel=? where srvId=cast(? as integer)', [c.skip ? 0 : 1, c.ref!]);
      // cast يحفظ البايتات كما هي مع بقاء النوع TEXT، وهو ما تقرؤه الشاشة
      if (c.name !== o.name) run(`update SRV set srvName=cast(x'${hex(encodeName(c.name, enc))}' as text) where srvId=cast(? as integer)`, [c.ref!]);
      for (let k = 0; k < 5; k++) if (((c.favs ^ o.favs) >> k) & 1) {
        if ((c.favs >> k) & 1) run('insert into SRV_FAV (srvId, fav, pos) select cast(? as integer), ?, ifnull(max(pos), -1) + 1 from SRV_FAV where fav=?', [c.ref!, k + 1, k + 1]);
        else run('delete from SRV_FAV where srvId=cast(? as integer) and fav=?', [c.ref!, k + 1]);
      }
    }
    d.run('commit');
    if (!dirty) return data.slice();
    d.run('reindex');
    return zip({ ...files, [list]: d.export() });
  } finally { d.close(); }
}

/* ---------- Samsung .scm: ‏2010 إلى 2015 تقريبًا، سجلات ثنائية ثابتة ---------- */

/** أحجام سجل map-SateD، وموضع الـ Checksum (مجموع البايتات قبله)، ومواضع المفضلات. */
const SCM = {
  144: { sum: 143, favs: [142], mode: 'mask' },
  168: { sum: 167, favs: [140, 144, 148, 152, 156], mode: 'index' },
  172: { sum: 171, favs: [140, 144, 148, 152, 156], mode: 'bool' },
} as const;
type ScmSize = keyof typeof SCM;
export const scmList = (files: Files) => Object.keys(files).find((n) => /(^|\/)map-SateD$/.test(n)) ?? null;
const sumOf = (b: Uint8Array, at: number, len: number) => { let x = 0; for (let i = 0; i < len; i++) x = (x + b[at + i]) & 255; return x; };
/** الحجم الصحيح هو الذي تطابق معه بايتات الـ Checksum لكل السجلات المستخدمة. */
function scmSize(b: Uint8Array): ScmSize {
  for (const size of [168, 172, 144] as const) {
    if (b.length % size) continue;
    let used = 0, ok = 0;
    for (let at = 0; at < b.length; at += size) if (b[at + 7] & 1) { used++; if (sumOf(b, at, SCM[size].sum) === b[at + SCM[size].sum]) ok++; }
    if (used && ok === used) return size;
  }
  if (b.every((x, i) => i % 168 !== 7 || !(x & 1)) && b.length % 168 === 0) throw new Error('قائمة الأقمار في هذا الملف فارغة. القنوات فيه أرضية أو كابل.');
  throw new Error('لا يطابق حجم السجلات أو الـ Checksum في map-SateD أي نسخة معروفة، فلم يُعدَّل شيء.');
}
const utf16be = (b: Uint8Array) => { const s = new TextDecoder('utf-16be').decode(b); const z = s.indexOf('\0'); return (z < 0 ? s : s.slice(0, z)).trim(); };
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function parseScm(data: Uint8Array): TvParsed {
  const files = unzip(data);
  const list = scmList(files)!;
  const b = files[list];
  const size = scmSize(b);
  const v = dv(b);
  const db = emptyDb();
  const dir = list.slice(0, -'map-SateD'.length);
  const sats = new Map<number, string>(), tps = new Map<number, string>();
  const sd = files[`${dir}SatDataBase.dat`];
  const info = new Map<number, { name: string; pos: number }>();
  if (sd) { const w = dv(sd); for (let at = 4; at + 145 <= sd.length; at += 145) if (sd[at] === 0x55) info.set(w.getInt32(at + 1, true), { name: new TextDecoder('utf-16le').decode(sd.subarray(at + 9, at + 137)).split('\0')[0], pos: (w.getInt32(at + 141, true) / 10) * (w.getInt32(at + 137, true) ? 1 : -1) }); }
  const tpRec = new Map<number, { sat: number; freq: number; sr: number; pol: 'H' | 'V' }>();
  for (const [file, recs] of [['TransponderDataBase.dat', 45], ['UserTransponderDataBase.dat', 45]] as const) {
    const t = files[dir + file];
    if (!t) continue;
    const w = dv(t);
    const old = (t.length - 4) % recs !== 0 && (t.length - 4) % 49 === 0;
    const len = old ? 49 : recs;
    for (let at = 4; at + len <= t.length; at += len) if (t[at] !== 0) tpRec.set(w.getInt32(at + 1, true), { sat: w.getInt32(at + 5, true), freq: w.getInt32(at + 9, true), sr: w.getInt32(at + (old ? 17 : 13), true), pol: w.getInt32(at + (old ? 21 : 17), true) === 0 ? 'H' : 'V' });
  }
  const spec = SCM[size];
  const rows: { number: number; c: Channel }[] = [];
  for (let at = 0, ref = 0; at < b.length; at += size, ref++) {
    if (!(b[at + 7] & 1)) continue;
    const type = b[at + 14];
    const kind = kindOfService(type);
    if (!kind) continue;
    const ti = v.getUint16(at + 18, true);
    const t = tpRec.get(ti);
    if (t && !tps.has(ti)) {
      if (!sats.has(t.sat)) { const id = newId('s'); sats.set(t.sat, id); db.satellites.push({ id, name: info.get(t.sat)?.name ?? `Sat ${t.sat}`, position: info.get(t.sat)?.pos ?? 0 }); }
      const id = newId('t');
      tps.set(ti, id);
      db.transponders.push({ id, satId: sats.get(t.sat)!, freq: t.freq > 100_000 ? Math.round(t.freq / 1000) : t.freq, sr: t.sr > 100_000 ? t.sr / 1000 : t.sr, pol: t.pol });
    }
    let favs = 0;
    if (spec.mode === 'mask') favs = b[at + spec.favs[0]] & 15;
    else spec.favs.forEach((o, k) => { const x = v.getInt32(at + o, true); if (spec.mode === 'bool' ? x !== 0 : x !== -1) favs |= 1 << k; });
    rows.push({ number: v.getUint16(at, true), c: {
      id: newId('c'), ref, kind, name: utf16be(b.subarray(at + 36, at + 136)), tpId: tps.get(ti) ?? null, sid: v.getUint16(at + 16, true), tsid: v.getUint16(at + 24, true), onid: v.getUint16(at + 28, true),
      vpid: v.getUint16(at + 2, true), apid: 0, pcr: v.getUint16(at + 4, true), pmt: 0, scrambled: !!(b[at + 136] & 1), codec: codecOfService(type), lock: !!(b[at + 13] & 1), skip: false, favs,
    } });
  }
  if (!rows.length) throw new Error('قائمة الأقمار في ملف Samsung فارغة.');
  db.channels = rows.sort((x, y) => x.number - y.number).map((r) => r.c).sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'tv' ? -1 : 1));
  return { format: 'samsung-scm', brand: 'Samsung', label: `Samsung .scm (سجل ${size} بايت)`, db, sampleTested: size === 168, caps: { rename: true, remove: 'delete', lock: true, skip: false, favs: spec.mode === 'mask' ? 4 : 5 }, notes: [] };
}

export function writeScm(data: Uint8Array, db: ChannelDb): Uint8Array {
  const files = unzip(data);
  const list = scmList(files)!;
  const src = files[list];
  const size = scmSize(src);
  const spec = SCM[size];
  const b = src.slice();
  const v = dv(b);
  const parsed = parseScm(data);
  const orig = new Map(parsed.db.channels.map((c) => [c.ref!, c]));
  const slots = parsed.db.channels.map((c) => ({ ref: Number(c.ref), kind: c.kind, number: v.getUint16(Number(c.ref) * size, true) }));
  const { number, removed } = renumber(slots, db);
  const top = spec.favs.map((o) => Math.max(0, ...slots.map((s) => v.getInt32(s.ref * size + o, true))));
  const touched = new Set<number>();
  for (const s of slots) {
    const at = s.ref * size;
    if (number.get(s.ref) !== s.number) { v.setUint16(at, number.get(s.ref)!, true); touched.add(s.ref); }
    if (removed.has(s.ref)) { b[at + 7] &= ~1; touched.add(s.ref); }
  }
  for (const c of db.channels) {
    const o = orig.get(c.ref!)!;
    const ref = Number(c.ref);
    const at = ref * size;
    if (c.name !== o.name) { b.fill(0, at + 36, at + 136); b.set(encodeName(c.name.slice(0, 49), 'be'), at + 36); touched.add(ref); }
    if (c.lock !== o.lock) { b[at + 13] = (b[at + 13] & ~1) | (c.lock ? 1 : 0); touched.add(ref); }
    if (c.favs !== o.favs) {
      touched.add(ref);
      if (spec.mode === 'mask') b[at + spec.favs[0]] = (b[at + spec.favs[0]] & 0xf0) | (c.favs & 15);
      else spec.favs.forEach((off, k) => { if (((c.favs ^ o.favs) >> k) & 1) v.setInt32(at + off, (c.favs >> k) & 1 ? (spec.mode === 'bool' ? 1 : ++top[k]) : spec.mode === 'bool' ? 0 : -1, true); });
    }
  }
  for (const ref of touched) b[ref * size + spec.sum] = sumOf(b, ref * size, spec.sum);
  return equalBytes(b, src) ? data.slice() : zip({ ...files, [list]: b });
}
