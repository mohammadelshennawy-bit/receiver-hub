import type { Database } from 'sql.js';
import { checksum } from '../checksum';
import { emptyDb, newId, type Channel, type ChannelDb, type Polarization } from '../schema';
import { cloneRow, openDb, rowsOf } from './samsung';
import { codecOfService, kindOfService, nextNumbers, renumber, type Inserted, type NewRecord, type Ref, type Slot, type TvParsed } from './types';

/** شاشات Hisense وToshiba (VIDAA) وTCL. كلها قواعد SQLite، وتختلف في الجداول وطريقة الترقيم. */

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v ?? 0) || 0;
const bothKinds = (list: Channel[]) => [...list.filter((c) => c.kind === 'tv'), ...list.filter((c) => c.kind === 'radio')];
const hasTable = (d: Database, name: string) => rowsOf(d, `select 1 from sqlite_master where type='table' and name='${name}' collate nocase`).length > 0;

/** الموقع المداري من اسم القمر، مثل «ASTRA1 19.2°E» أو «Nilesat 7W». */
export function positionFromName(name: string): number {
  const m = /(\d{1,3}(?:[.,]\d)?)\s*°?\s*([EW])\b/i.exec(name);
  if (m) return Number(m[1].replace(',', '.')) * (m[2].toUpperCase() === 'W' ? -1 : 1);
  return /nile ?sat/i.test(name) ? -7 : /arab ?sat|badr/i.test(name) ? 26 : 0;
}
/** يبني الأقمار والترددات عند أول استخدام فقط. */
function tables(db: ChannelDb) {
  const sats = new Map<string, string>(), tps = new Map<string, string>();
  const sat = (key: string, name: string, position: number) => { let id = sats.get(key); if (!id) { id = newId('s'); sats.set(key, id); db.satellites.push({ id, name, position }); } return id; };
  return { sat, tp: (key: string, satId: string, freq: number, pol: Polarization, sr: number) => { let id = tps.get(key); if (!id) { id = newId('t'); tps.set(key, id); db.transponders.push({ id, satId, freq, sr, pol }); } return id; } };
}
const base = { apid: 0, pcr: 0, pmt: 0, codec: 'unknown' as const, vpid: 0, lock: false, skip: false, favs: 0 };
/** ينفذ التعديل داخل معاملة واحدة، ويعيد الأصل كما هو إن لم يتغير شيء. */
function edit(data: Uint8Array, fn: (d: Database, run: (q: string, p?: (string | number | Uint8Array)[]) => void) => void): Uint8Array {
  const d = openDb(data);
  let dirty = false;
  try {
    d.run('begin');
    fn(d, (q, p = []) => { d.run(q, p); dirty = true; });
    d.run('commit');
    if (!dirty) return data.slice();
    d.run('reindex');
    return d.export();
  } finally { d.close(); }
}
const foreign = (known: Set<Ref>, db: ChannelDb) => { for (const c of db.channels) if (c.ref === undefined || !known.has(c.ref)) throw new Error(`«${c.name}» ليست من هذا الملف. ملفات الشاشات لا تقبل إضافة قنوات من ملف آخر.`); };

/* ---------- servicelist.db: ‏Hisense وToshiba من 2017 (VIDAA) ---------- */

/** البنية نفسها بأسماء جداول مختلفة بين إصداري 2017 و2021 */
const V17 = { lists: 'FavoriteList', items: 'FavoriteItem', list: 'FavoriteId', num: 'ChannelNum', sel: 'Selectable', vis: 'Visible', del: 'isDeleted', lock: 'Protected', dvb: 'DvbService', svcLock: 'ParentalLock', favs: ['FavTag', 'FavTag2', 'FavTag3', 'FavTag4'] };
const V21 = { lists: 'ServiceList', items: 'ServiceItem', list: 'ServiceListId', num: 'ChannelNumber', sel: 'ServiceItem3', vis: 'ServiceItem4', del: 'ServiceItem6', lock: 'ServiceItem7', dvb: 'DigitalService', svcLock: 'Service11', favs: ['Service16', 'Service17', 'Service18', 'Service19'] };
interface ListRow { list: number; ref: number; num: number; kind: Channel['kind']; raw: Row }

function readServicelist(d: Database) {
  const v = hasTable(d, 'FavoriteItem') ? V17 : V21;
  const lists = rowsOf(d, `select Pid, Name from ${v.lists} order by Pid`).map((r) => ({ id: N(r.Pid), name: String(r.Name ?? '') }));
  const all = lists.find((l) => l.name === '$all')?.id;
  const favs = [1, 2, 3, 4].map((k) => lists.find((l) => l.name === `FAV${k}`)?.id);
  const real = lists.filter((l) => !l.name.startsWith('$') && !/^FAV/i.test(l.name));
  const tuner = v === V21
    ? 'select TunerId id, Oid, Tid, Satellite, Frequency freq, Sr sr, Polarization pol, Frontend fe from Tuner'
    : `select t.TunerId id, Oid, Tid, Satellite, Frontend fe, x.freq, x.sr, x.pol from Tuner t left join (${['DvbSTuner', 'DvbS2Tuner'].filter((t) => hasTable(d, t)).map((t) => `select TunerId, Frequency freq, SymbolRate sr, Polarization pol from ${t}`).join(' union all ') || 'select 0 TunerId, 0 freq, 0 sr, 0 pol'}) x on x.TunerId=t.TunerId`;
  const tuners = new Map(rowsOf(d, tuner).map((r) => [N(r.id), r]));
  const rows: ListRow[] = [];
  for (const l of real) for (const r of rowsOf(d, `select i.ServiceId ref, i.${v.num} num, i.${v.sel} isel, i.${v.vis} ivis, i.${v.lock} ilock, s.Name name, s.Encrypted enc, s.MediaType media, s.Visible svis, s.Selectable ssel, s.${v.svcLock} slock, x.TunerId tuner, x.Sid sid
    from ${v.items} i join Service s on s.Pid=i.ServiceId join ${v.dvb} x on x.ServiceId=s.Pid where i.${v.list}=${l.id} and i.${v.del}=0 order by num, ref`)) {
    if (N(r.media) === 1 || N(r.media) === 2) rows.push({ list: l.id, ref: N(r.ref), num: N(r.num), kind: N(r.media) === 2 ? 'radio' : 'tv', raw: r });
  }
  const seen = new Set<number>();
  for (const r of rows) { if (seen.has(r.ref)) throw new Error('قناة مكررة في أكثر من قائمة قمر داخل هذا الملف، وهي حالة غير مدعومة.'); seen.add(r.ref); }
  const fav = new Map<number, number>();
  favs.forEach((id, k) => { if (id) for (const r of rowsOf(d, `select ServiceId ref from ${v.items} where ${v.list}=${id} and ${v.del}=0`)) fav.set(N(r.ref), (fav.get(N(r.ref)) ?? 0) | (1 << k)); });
  return { v, all, favs, real, tuners, rows, fav };
}
export function parseServicelist(data: Uint8Array): TvParsed {
  const d = openDb(data);
  try {
    const { v, favs, real, tuners, rows, fav } = readServicelist(d);
    if (!rows.length) throw new Error('الملف لا يحتوي قنوات. ابحث على القمر من الشاشة أولًا، ثم صدّر الملف من جديد.');
    const db = emptyDb();
    const t = tables(db);
    const name = new Map(real.map((l) => [l.id, l.name]));
    const list = rows.map((r): Channel => {
      const x = tuners.get(N(r.raw.tuner));
      const n = name.get(r.list)!;
      const sat = N(x?.fe) === 4 || !x;
      const satId = t.sat(String(r.list), n, sat ? positionFromName(n) : 0);
      return { ...base, id: newId('c'), ref: r.ref, kind: r.kind, name: String(r.raw.name ?? '').trim(), tpId: x ? t.tp(String(r.raw.tuner) + '|' + r.list, satId, Math.round(N(x.freq) / 1000), N(x.pol) === 1 ? 'V' : 'H', N(x.sr)) : null,
        sid: N(r.raw.sid), tsid: N(x?.Tid), onid: N(x?.Oid), scrambled: !!N(r.raw.enc), lock: !!N(r.raw.slock) || N(r.raw.ilock) === 1, skip: !N(r.raw.svis) || !N(r.raw.ssel) || N(r.raw.isel) === 0 || N(r.raw.ivis) === 0, favs: fav.get(r.ref) ?? 0 };
    });
    db.channels = bothKinds(list);
    return { format: 'hisense-servicelist', brand: 'Hisense / Toshiba', label: `servicelist.db ${v === V17 ? 2017 : 2021} (Toshiba / Hisense)`, db, sampleTested: true, perSat: real.length > 1,
      caps: { rename: true, remove: 'delete', lock: true, skip: true, favs: favs.every(Boolean) ? 4 : 0, ...(v === V17 && { add: { pids: false } }) }, notes: real.length > 1 ? ['لكل قمر في هذه الشاشة قائمة ترقيم مستقلة، فرتّب كل قمر وحده.'] : [] };
  } finally { d.close(); }
}
/** نسخة 2017 فقط: نسخة 2021 تخزن جدول PMT كاملًا لكل قناة، ولا يمكن استنتاجه. */
export function insertServicelist(data: Uint8Array, list: NewRecord[]): Inserted {
  const d = openDb(data);
  try {
    const { v, all, rows } = readServicelist(d);
    if (v !== V17) throw new Error('هذه النسخة من servicelist.db لا تقبل إضافة قنوات.');
    const next = new Map([...new Set(rows.map((r) => r.list))].map((l) => [l, nextNumbers(rows.filter((r) => r.list === l).map((r) => ({ ref: r.ref, kind: r.kind, number: r.num })))]));
    const byRef = new Map(rows.map((r) => [r.ref, r]));
    let id = N(rowsOf(d, 'select max(Pid) n from Service')[0].n);
    d.run('begin');
    const refs = list.map((r) => {
      const donor = byRef.get(Number(r.donor));
      if (!donor) throw new Error('السجل المطلوب نسخه غير موجود في الملف.');
      const ref = ++id, num = next.get(donor.list)!(r.kind);
      const favs = Object.fromEntries(v.favs.map((f) => [f, 0]));
      cloneRow(d, 'Service', 'Pid=?', [donor.ref], { Pid: ref, Uuid: `ch${crypto.randomUUID()}`, Encrypted: r.scrambled ? 1 : 0, Visible: 1, Selectable: 1, [v.svcLock]: 0, ...favs });
      cloneRow(d, v.dvb, 'ServiceId=?', [donor.ref], { ServiceId: ref, Sid: r.sid });
      for (const l of all ? [donor.list, all] : [donor.list]) if (l === donor.list || rowsOf(d, `select 1 from ${v.items} where ${v.list}=${l} and ServiceId=${donor.ref}`).length)
        cloneRow(d, v.items, `${v.list}=? and ServiceId=?`, [l, donor.ref], { ServiceId: ref, [v.num]: num, [v.lock]: 0, [v.sel]: -1, [v.vis]: -1 }, ['Id']);
      return ref;
    });
    d.run('commit');
    d.run('reindex');
    return { data: d.export(), refs };
  } finally { d.close(); }
}
export function writeServicelist(data: Uint8Array, db: ChannelDb): Uint8Array {
  const orig = new Map(parseServicelist(data).db.channels.map((c) => [c.ref!, c]));
  foreign(new Set(orig.keys()), db);
  const now = new Map(db.channels.map((c) => [c.ref!, c]));
  return edit(data, (d, run) => {
    const { v, all, favs, real, rows } = readServicelist(d);
    const item = (set: string, list: number, p: number[], ref: number) => { run(`update ${v.items} set ${set} where ${v.list}=? and ServiceId=?`, [...p, list, ref]); if (all) run(`update ${v.items} set ${set} where ${v.list}=? and ServiceId=?`, [...p, all, ref]); };
    let moved = false;
    for (const l of real) {
      const slots = rows.filter((r) => r.list === l.id).map((r): Slot => ({ ref: r.ref, kind: r.kind, number: r.num }));
      const mine = new Set(slots.map((s) => s.ref));
      const { number, removed } = renumber(slots, { ...db, channels: db.channels.filter((c) => mine.has(c.ref!)) });
      for (const s of slots) if (number.get(s.ref) !== s.number || removed.has(s.ref)) { moved = true; item(`${v.num}=?, ${v.del}=?`, l.id, [number.get(s.ref)!, removed.has(s.ref) ? 1 : 0], s.ref as number); }
    }
    // أرقام LCN المحفوظة تعيد ترتيب الشاشة بعد الاستيراد
    if (moved && hasTable(d, 'Lcn')) run(`delete from Lcn where ${v.list} in (${real.map((l) => l.id).join(',')}${all ? `,${all}` : ''})`);
    const listOf = new Map(rows.map((r) => [r.ref, r.list]));
    for (const [ref, o] of orig) {
      const c = now.get(ref), id = ref as number;
      if (c && c.name !== o.name) run('update Service set Name=? where Pid=?', [c.name, id]);
      if (c && c.lock !== o.lock) { run(`update Service set ${v.svcLock}=? where Pid=?`, [c.lock ? 1 : 0, id]); item(`${v.lock}=?`, listOf.get(id)!, [c.lock ? -1 : 0], id); }
      if (c && c.skip !== o.skip) { run('update Service set Visible=?, Selectable=? where Pid=?', [c.skip ? 0 : 1, c.skip ? 0 : 1, id]); item(`${v.sel}=?, ${v.vis}=?`, listOf.get(id)!, [c.skip ? 0 : -1, c.skip ? 0 : -1], id); }
      const want = c?.favs ?? 0;
      favs.forEach((fid, k) => {
        if (!fid || !(((want ^ o.favs) >> k) & 1)) return;
        const on = (want >> k) & 1;
        run(`update Service set ${v.favs[k]}=? where Pid=?`, [on, id]);
        run(`delete from ${v.items} where ${v.list}=? and ServiceId=?`, [fid, id]);
        if (on) run(`insert into ${v.items} (${v.list}, ServiceId, ${v.num}) select ?, ?, ifnull(max(${v.num}), 0) + 1 from ${v.items} where ${v.list}=?`, [fid, id, fid]);
      });
    }
  });
}

/* ---------- channel.db: ‏Hisense 2016 وToshiba سلسلة L58 ---------- */

const VISIBLE = 8, LOCK = 256, EDITED = 1024 | 8, NUMBER_SHIFT = 18;
/** رقم القائمة التي تحمل قنوات الأقمار: الأكبر بين svl_1..svl_6 */
function satList(d: Database): number {
  let best = 0, max = 0;
  for (let k = 1; k <= 6; k++) if (['svl_#', 'svl_#_data_dvb', 'tsl_#', 'tsl_#_data_sat_dig'].every((t) => hasTable(d, t.replace('#', String(k))))) {
    const n = N(rowsOf(d, `select count(*) n from svl_${k} s join tsl_${k}_data_sat_dig t on t.tsl_rec_id=s.tsl_rec_id`)[0].n);
    if (n > max) { max = n; best = k; }
  }
  if (!best) throw new Error('الملف لا يحتوي قنوات أقمار. ابحث على القمر من الشاشة أولًا، ثم صدّر الملف من جديد.');
  return best;
}
const channelRows = (d: Database, k: number) => rowsOf(d, `select s.svl_rec_id ref, s.channel_id cid, s.e_serv_type type, s.ac_name name, s.nw_mask mask, s.prog_id sid, s.tsl_rec_id tp, x.b_free_ca_mode ca, x.sdt_service_type sdt, t."t_desc.on_id" onid, t."t_desc.ts_id" tsid, t."t_ref.satl_rec_id" sat, q.freq, q.sym_rate sr, q.e_pol pol, q.orb_pos orb
  from svl_${k} s join svl_${k}_data_dvb x on x.svl_rec_id=s.svl_rec_id join tsl_${k} t on t.tsl_rec_id=s.tsl_rec_id join tsl_${k}_data_sat_dig q on q.tsl_rec_id=s.tsl_rec_id where s.e_serv_type in (1,2) order by s.channel_id, s.svl_rec_id`);
const numberOf = (cid: unknown) => N(cid) >>> NUMBER_SHIFT;
export function parseChannelDb(data: Uint8Array): TvParsed {
  const d = openDb(data);
  try {
    const db = emptyDb();
    const t = tables(db);
    const names = new Map<number, string>();
    for (let k = 1; k <= 6; k++) if (hasTable(d, `satl_${k}`)) for (const r of rowsOf(d, `select i2_orb_pos p, ac_sat_name n from satl_${k}`)) names.set(N(r.p), String(r.n ?? '').trim());
    db.channels = bothKinds(channelRows(d, satList(d)).map((r): Channel => {
      const pos = N(r.orb) / 10;
      const satId = t.sat(String(r.orb), names.get(N(r.orb)) || `${Math.abs(pos)}${pos < 0 ? 'W' : 'E'}`, pos);
      return { ...base, id: newId('c'), ref: N(r.ref), kind: N(r.type) === 2 ? 'radio' : 'tv', name: String(r.name ?? '').trim(), tpId: t.tp(String(r.tp), satId, N(r.freq), N(r.pol) === 2 ? 'V' : 'H', N(r.sr)), sid: N(r.sid), tsid: N(r.tsid), onid: N(r.onid), scrambled: !!N(r.ca), codec: codecOfService(N(r.sdt)), lock: !!(N(r.mask) & LOCK), skip: !(N(r.mask) & VISIBLE) };
    }));
    return { format: 'hisense-channel', brand: 'Hisense / Toshiba', label: 'channel.db (Toshiba / Hisense)', db, sampleTested: true, caps: { rename: true, remove: 'hide', lock: true, skip: true, favs: 0 }, notes: [] };
  } finally { d.close(); }
}
export function writeChannelDb(data: Uint8Array, db: ChannelDb): Uint8Array {
  const orig = new Map(parseChannelDb(data).db.channels.map((c) => [c.ref!, c]));
  const now = new Map(db.channels.map((c) => [c.ref!, c]));
  return edit(data, (d, run) => {
    const k = satList(d);
    const rows = channelRows(d, k);
    const { number, removed } = renumber(rows.map((r) => ({ ref: N(r.ref), kind: N(r.type) === 2 ? 'radio' : 'tv', number: numberOf(r.cid) })), db);
    let moved = false;
    for (const r of rows) {
      const ref = N(r.ref), c = now.get(ref), o = orig.get(ref)!, n = number.get(ref)!;
      if (n !== numberOf(r.cid)) { moved = true; run(`update svl_${k} set channel_id=(channel_id & 262143) | (? << ${NUMBER_SHIFT}), ch_id_txt=?, option_mask=option_mask | ${EDITED} where svl_rec_id=?`, [n, `${n}   0`, ref]); }
      if (c && c.name !== o.name) run(`update svl_${k} set ac_name=?, option_mask=option_mask | ${EDITED} where svl_rec_id=?`, [c.name, ref]);
      const lock = c ? c.lock : o.lock, skip = removed.has(ref) || !!c?.skip;
      if (lock !== o.lock || skip !== o.skip) run(`update svl_${k} set nw_mask=? where svl_rec_id=?`, [(N(r.mask) & ~(LOCK | VISIBLE)) | (lock ? LOCK : 0) | (skip ? 0 : VISIBLE), ref]);
    }
    if (moved) run(`update svl_${k}_data_dvb set cur_lcn=0, original_lcn=0, lcn_idx=0`);
  });
}

/* ---------- أرشيف tar: ‏TCL ---------- */

const ascii = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, (b.indexOf(0) + b.length + 1) % (b.length + 1) || b.length));
interface Member { name: string; at: number; size: number }
function members(d: Uint8Array): Member[] {
  const out: Member[] = [];
  for (let at = 0; at + 512 <= d.length && d[at];) {
    const size = parseInt(ascii(d.subarray(at + 124, at + 136)).trim() || '0', 8);
    if (!Number.isFinite(size) || at + 512 + size > d.length) throw new Error('أرشيف tar تالف أو ناقص.');
    if (d[at + 156] === 0x30 || !d[at + 156]) out.push({ name: ascii(d.subarray(at, at + 100)), at, size });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
export const isTar = (d: Uint8Array) => d.length > 1024 && ascii(d.subarray(257, 262)) === 'ustar';
export const readTar = (d: Uint8Array): Record<string, Uint8Array> => Object.fromEntries(members(d).map((m) => [m.name, d.subarray(m.at + 512, m.at + 512 + m.size)]));
export const isTcl = (d: Uint8Array) => members(d).some((m) => /(^|\/)DtvData\.db$/.test(m.name));
/** يستبدل محتوى ملفات داخل الأرشيف، ويترك باقي الرؤوس والملفات كما هي. */
function patchTar(d: Uint8Array, files: Record<string, Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = [];
  let from = 0;
  for (const m of members(d)) {
    const body = files[m.name];
    if (!body) continue;
    const head = d.slice(m.at, m.at + 512);
    head.set(new TextEncoder().encode(body.length.toString(8).padStart(11, '0')), 124);
    head.fill(0x20, 148, 156);
    head.set(new TextEncoder().encode(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `), 148);
    const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);
    padded.set(body);
    parts.push(d.subarray(from, m.at), head, padded);
    from = m.at + 512 + Math.ceil(m.size / 512) * 512;
  }
  parts.push(d.subarray(from));
  const used = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(Math.ceil(used / 512) * 512);
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
}
/** الشاشة تحسب CRC على أول 0x4B000 بايت فقط من قاعدة القنوات */
const tclCrc = (b: Uint8Array) => checksum('crc16-ccitt', b.subarray(0, 0x4b000));
const NAME_SIZE = 64, DELETED = 65535;
function openTcl(data: Uint8Array) {
  const files = readTar(data);
  const find = (re: RegExp) => Object.keys(files).find((n) => re.test(n));
  const dtv = find(/(^|\/)DtvData\.db$/)!, crc = find(/(^|\/)cloneCRC\.bin$/), sat = find(/(^|\/)satellite\.db$/);
  if (crc && (files[crc][2] | (files[crc][3] << 8)) !== tclCrc(files[dtv])) throw new Error('الـ Checksum في ملف TCL لا يطابق محتواه. الملف تالف أو عُدّل ببرنامج آخر.');
  return { files, dtv, crc, sat };
}
const tclRows = (d: Database) => rowsOf(d, `select p.u32Index ref, p.ProgNum num, p.ServiceName name, p.ServiceID sid, p.VideoPID vpid, p.PCRPID pcr, p.PmtPID pmt, p.u16MuxTblID mux, p.EditFlag edit, a.RealServiceType type, a.IsScramble enc, a.IsSkipped skip, a.IsLock lk, a.IsFavor fav, m.Freq freq, m.SymbolRate sr, m.Polarity pol, m.SatId sat, m.TransportStreamId tsid, m.OriginalNetworkId onid
  from ProgramInfoTbl p join AtrributeTbl a on a.u32Index=p.u32Index join CurCIOPSerType c on c.u8DtvRoute=p.u8DtvRoute left join MuxInfoTbl m on m.u16MuxTblID=p.u16MuxTblID and m.u8DtvRoute=p.u8DtvRoute
  where c.RouteName='dvbs' and a.IsDelete=0 and p.ProgNum<>${DELETED} order by num, ref`).filter((r) => kindOfService(N(r.type)));
const nameText = (v: unknown) => (v instanceof Uint8Array ? new TextDecoder().decode(v.subarray(0, v.indexOf(0) < 0 ? v.length : v.indexOf(0))) : String(v ?? '').replace(/\0.*$/s, '')).trim();
export function parseTcl(data: Uint8Array): TvParsed {
  const { files, dtv, sat } = openTcl(data);
  const db = emptyDb();
  const t = tables(db);
  const info = new Map<number, { name: string; pos: number }>();
  if (sat) { const s = openDb(files[sat]); try { for (const r of rowsOf(s, 'select SateliteID id, SateliteName n, Longitude p from SateliteInfoTbl')) { const n = nameText(r.n); info.set(N(r.id), { name: n, pos: N(r.p) / 100 || positionFromName(n) }); } } finally { s.close(); } }
  const d = openDb(files[dtv]);
  try {
    const rows = tclRows(d);
    if (!rows.length) throw new Error('الملف لا يحتوي قنوات أقمار. ابحث على القمر من الشاشة أولًا، ثم صدّر الملف من جديد.');
    db.channels = bothKinds(rows.map((r): Channel => {
      const s = info.get(N(r.sat));
      const satId = t.sat(String(r.sat), s?.name || `Sat ${N(r.sat)}`, s?.pos ?? 0);
      return { ...base, id: newId('c'), ref: N(r.ref), kind: kindOfService(N(r.type))!, name: nameText(r.name), tpId: r.freq == null ? null : t.tp(String(r.mux), satId, Math.round(N(r.freq) / 1000), N(r.pol) === 0 ? 'H' : 'V', N(r.sr)), sid: N(r.sid), tsid: N(r.tsid), onid: N(r.onid), vpid: N(r.vpid), pcr: N(r.pcr), pmt: N(r.pmt), scrambled: !!N(r.enc), codec: codecOfService(N(r.type)), lock: !!N(r.lk), skip: !!N(r.skip), favs: N(r.fav) ? 1 : 0 };
    }));
    return { format: 'tcl-tar', brand: 'TCL', label: 'TCL (.tar)', db, sampleTested: true, caps: { rename: true, remove: 'delete', lock: true, skip: true, favs: 1, add: { pids: true } }, notes: [] };
  } finally { d.close(); }
}
export function writeTcl(data: Uint8Array, db: ChannelDb): Uint8Array {
  const { files, dtv, crc } = openTcl(data);
  const orig = new Map(parseTcl(data).db.channels.map((c) => [c.ref!, c]));
  const now = new Map(db.channels.map((c) => [c.ref!, c]));
  const next = edit(files[dtv], (d, run) => {
    const rows = tclRows(d);
    const { number, removed } = renumber(rows.map((r) => ({ ref: N(r.ref), kind: kindOfService(N(r.type))!, number: N(r.num) })), db);
    for (const r of rows) {
      const ref = N(r.ref), c = now.get(ref), o = orig.get(ref)!;
      if (removed.has(ref)) { run('update ProgramInfoTbl set ProgNum=?, EditFlag=EditFlag | 16 where u32Index=?', [DELETED, ref]); run('update AtrributeTbl set IsDelete=1 where u32Index=?', [ref]); continue; }
      if (!c) continue;
      if (number.get(ref) !== N(r.num)) run('update ProgramInfoTbl set ProgNum=?, EditFlag=EditFlag | 2 where u32Index=?', [number.get(ref)!, ref]);
      if (c.name !== o.name) {
        const text = new TextEncoder().encode(c.name);
        if (text.length >= NAME_SIZE) throw new Error(`«${c.name}» أطول من المساحة المتاحة للاسم في هذه الشاشة. اختصره.`);
        const blob = new Uint8Array(NAME_SIZE);
        blob.set(text);
        run('update ProgramInfoTbl set ServiceName=? where u32Index=?', [blob, ref]);
        run('update AtrributeTbl set IsRename=1 where u32Index=?', [ref]);
      }
      const bit = (on: boolean, was: boolean, mask: number, col: string) => { if (on === was) return; if (mask) run(`update ProgramInfoTbl set EditFlag=${on ? `EditFlag | ${mask}` : `EditFlag & ~${mask}`} where u32Index=?`, [ref]); run(`update AtrributeTbl set ${col}=? where u32Index=?`, [on ? 1 : 0, ref]); };
      bit(c.favs > 0, o.favs > 0, 1, 'IsFavor');
      bit(c.skip, o.skip, 8, 'IsSkipped');
      bit(c.lock, o.lock, 0, 'IsLock');
    }
  });
  if (next.length === files[dtv].length && next.every((b, i) => b === files[dtv][i])) return data.slice();
  return packTcl(data, files, dtv, crc, next);
}
function packTcl(data: Uint8Array, files: Record<string, Uint8Array>, dtv: string, crc: string | undefined, next: Uint8Array) {
  const out: Record<string, Uint8Array> = { [dtv]: next };
  if (crc) { const c = files[crc].slice(); const x = tclCrc(next); c[2] = x & 255; c[3] = x >> 8; out[crc] = c; }
  return patchTar(data, out);
}
export function insertTcl(data: Uint8Array, list: NewRecord[]): Inserted {
  const { files, dtv, crc } = openTcl(data);
  const refs: Ref[] = [];
  const db = edit(files[dtv], (d, run) => {
    const rows = tclRows(d);
    const next = nextNumbers(rows.map((r) => ({ ref: N(r.ref), kind: kindOfService(N(r.type))!, number: N(r.num) })));
    let id = N(rowsOf(d, 'select max(u32Index) n from ProgramInfoTbl')[0].n);
    const audio = hasTable(d, 'AudioInfoTbl');
    for (const r of list) {
      const donor = Number(r.donor), ref = ++id;
      cloneRow(d, 'PrograminfoTbl', 'u32Index=?', [donor], { u32Index: ref, ServiceID: r.sid, ProgNum: next(r.kind), VideoPID: r.vpid || 0x1fff, PCRPID: r.pcr || r.vpid || r.apid, PmtPID: r.pmt || 0x1fff, EditFlag: 2, CurrentAudioIndex: 255, CurSubtitleIndex: 65535, PmtVersion: 255 });
      cloneRow(d, 'AtrributeTbl', 'u32Index=?', [donor], { u32Index: ref, IsScramble: r.scrambled ? 1 : 0, IsSkipped: 0, IsLock: 0, IsFavor: 0, IsRename: 1, FavChannelNo: 65535 });
      const track = audio && r.apid ? rowsOf(d, `select AudioIndex i from AudioInfoTbl where u32Index=${donor} order by AudioIndex limit 1`)[0] : undefined;
      if (track) cloneRow(d, 'AudioInfoTbl', 'u32Index=? and AudioIndex=?', [donor, N(track.i)], { u32Index: ref, AudioIndex: 0, AudioPid: r.apid });
      refs.push(ref);
    }
    run('pragma user_version');
  });
  return { data: packTcl(data, files, dtv, crc, db), refs };
}
