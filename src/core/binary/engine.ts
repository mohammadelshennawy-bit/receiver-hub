import { copyShared } from './siblings';
import { concatBytes, equalBytes, intSize, readInt, writeInt } from '../bytes';
import { checksum } from '../checksum';
import { decodeDvbField, encodeDvbField } from '../encoding';
import {
  DEFAULT_FAV_NAMES, newId, type Channel, type ChannelDb, type ChannelKind, type Codec,
  type Polarization, type Satellite,
} from '../schema';
import type { BinaryProfile, NumField } from './profile';

export type FormatErrorCode = 'magic' | 'truncated' | 'size-mismatch' | 'record-size' | 'counts' | 'checksum' | 'implausible' | 'flash-dump';
export class FormatError extends Error {
  constructor(public code: FormatErrorCode, message: string) { super(message); }
}

export interface BinaryInfo {
  profileId: string;
  recordSize: number;
  recordLabel: string;
  /** حجم السجل من الأحجام الموثقة في ملف التعريف */
  recordKnown: boolean;
  versionWord?: number;
  counts: { satellites: number; transponders: number; tv: number; radio: number };
  size: number;
}
export interface ParsedBinary { db: ChannelDb; info: BinaryInfo }

const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16));

export function matchesMagic(p: BinaryProfile, data: Uint8Array): boolean {
  const m = fromHex(p.magic.hex);
  return data.length >= p.headerSize && equalBytes(data.subarray(p.magic.offset, p.magic.offset + m.length), m);
}

const MiB = 1024 * 1024;
/** نسخة فلاش كاملة (تحوي Bootloader) وليست ملف قنوات. */
export const looksLikeFlashDump = (data: Uint8Array) => [1, 2, 4, 8, 16, 32].some((n) => data.length === n * MiB);

/* ---------- حقول ---------- */

const shiftOf = (mask: number) => { let s = 0; while (!((mask >>> s) & 1)) s++; return s; };
const maskMax = (f: NumField) => (f.mask ? f.mask >>> shiftOf(f.mask) : 256 ** intSize[f.type] - 1);

function getRaw(rec: Uint8Array, f: NumField, p: BinaryProfile): number {
  const v = readInt(rec, f.offset, f.type, p.endian);
  return f.mask ? (v & f.mask) >>> shiftOf(f.mask) : v;
}
const get = (rec: Uint8Array, f: NumField | undefined, p: BinaryProfile, dflt = 0) =>
  f ? getRaw(rec, f, p) / (f.scale ?? 1) : dflt;

function set(rec: Uint8Array, f: NumField, p: BinaryProfile, value: number): void {
  const v = Math.round(value * (f.scale ?? 1));
  if (v < 0 || v > maskMax(f)) throw new RangeError(`القيمة ${value} خارج مدى الحقل`);
  const word = f.mask
    ? ((readInt(rec, f.offset, f.type, p.endian) & ~f.mask) | (v << shiftOf(f.mask))) >>> 0
    : v;
  writeInt(rec, f.offset, f.type, p.endian, word);
}
const getMapped = (rec: Uint8Array, f: NumField | undefined, p: BinaryProfile) => (f ? f.map?.[String(getRaw(rec, f, p))] : undefined);
function setMapped(rec: Uint8Array, f: NumField, p: BinaryProfile, value: string): boolean {
  const hit = Object.entries(f.map ?? {}).find(([, v]) => v === value);
  if (hit) set(rec, f, p, Number(hit[0]));
  return !!hit;
}
const textOf = (rec: Uint8Array, f: { offset: number; size: number }, p: BinaryProfile) =>
  decodeDvbField(rec.subarray(f.offset, f.offset + f.size), p.defaultEncoding);

/* ---------- قراءة السجلات ---------- */

type SatValues = Omit<Satellite, 'id' | 'raw'>;
function readSat(rec: Uint8Array, p: BinaryProfile): SatValues {
  const f = p.satellite.fields;
  const pos = get(rec, f.position, p);
  return {
    name: textOf(rec, f.name, p),
    position: f.west && get(rec, f.west, p) ? -pos : pos,
    lnbLow: f.lnbLow && get(rec, f.lnbLow, p),
    lnbHigh: f.lnbHigh && get(rec, f.lnbHigh, p),
  };
}
function readTp(rec: Uint8Array, p: BinaryProfile) {
  const f = p.transponder.fields;
  return {
    name: f.name ? textOf(rec, f.name, p) : undefined,
    freq: get(rec, f.freq, p), sr: get(rec, f.sr, p),
    pol: (getMapped(rec, f.pol, p) ?? 'H') as Polarization,
    satIndex: get(rec, f.satIndex, p),
  };
}
type ChanValues = Omit<Channel, 'id' | 'tpId' | 'raw' | 'nameAr' | 'nameEn'> & { tpIndex: number };
function readChan(rec: Uint8Array, p: BinaryProfile, kind: ChannelKind): ChanValues {
  const f = p.channel.fields;
  return {
    kind, name: textOf(rec, f.name, p), tpIndex: get(rec, f.tpIndex, p),
    sid: get(rec, f.sid, p), tsid: get(rec, f.tsid, p), onid: get(rec, f.onid, p),
    vpid: get(rec, f.vpid, p), apid: get(rec, f.apid, p), pcr: get(rec, f.pcr, p), pmt: get(rec, f.pmt, p),
    scrambled: !!get(rec, f.scrambled, p), codec: (getMapped(rec, f.codec, p) ?? 'unknown') as Codec,
    lock: !!get(rec, f.lock, p), skip: !!get(rec, f.skip, p), favs: get(rec, f.favs, p),
  };
}

/* ---------- القراءة ---------- */

function region(p: BinaryProfile, size: number) {
  const c = p.checksum;
  const at = c.offset! < 0 ? size + c.offset! : c.offset!;
  return { at, end: c.end <= 0 ? size + c.end : c.end };
}
function computeChecksum(p: BinaryProfile, data: Uint8Array): number {
  const c = p.checksum;
  if (c.algo === 'none') return 0;
  const { at, end } = region(p, data.length);
  const copy = data.slice();
  copy.fill(0, at, at + intSize[c.type!]);
  return checksum(c.algo, copy.subarray(c.start, end));
}

export function verifyChecksum(p: BinaryProfile, data: Uint8Array): boolean {
  if (p.checksum.algo === 'none') return true;
  const { at } = region(p, data.length);
  return readInt(data, at, p.checksum.type!, p.endian) === computeChecksum(p, data);
}

export function parseBinary(p: BinaryProfile, data: Uint8Array): ParsedBinary {
  if (looksLikeFlashDump(data))
    throw new FormatError('flash-dump', 'هذا الملف بحجم شريحة فلاش كاملة (يحتوي على Bootloader والسوفت وير)، وليس ملف قنوات. لا يُعدَّل هنا حمايةً للجهاز.');
  if (!matchesMagic(p, data)) throw new FormatError('magic', `الترويسة لا تطابق صيغة ${p.name}.`);

  const n = (k: keyof BinaryProfile['counts']) => get(data, p.counts[k], p);
  const counts = { satellites: n('satellites'), transponders: n('transponders'), tv: n('tv'), radio: n('radio') };
  const channels = counts.tv + counts.radio;
  if (counts.satellites > 1000 || counts.transponders > 50_000 || channels > 100_000)
    throw new FormatError('counts', 'أعداد السجلات في الترويسة غير معقولة. الملف تالف أو من نسخة مختلفة.');

  const fixed = p.headerSize + counts.satellites * p.satellite.size + counts.transponders * p.transponder.size + p.footerSize;
  const known = p.channel.sizes.map((s) => s.size);
  let recordSize = known[0];
  if (p.padding.mode === 'template') {
    if (fixed + channels * recordSize > data.length) throw new FormatError('truncated', 'الجداول أكبر من حجم الملف.');
  } else {
    const rest = data.length - fixed;
    if (rest < 0) throw new FormatError('truncated', 'الملف مقطوع: حجمه أقل من الجداول المذكورة في الترويسة.');
    if (channels === 0 ? rest !== 0 : rest % channels !== 0)
      throw new FormatError('size-mismatch', 'حجم الملف لا يطابق أعداد السجلات في الترويسة.');
    if (channels) recordSize = rest / channels;
  }
  const label = p.channel.sizes.find((s) => s.size === recordSize)?.label;
  if (!label && !(p.channel.maxUnknownSize && recordSize >= p.channel.sharedPrefix && recordSize <= p.channel.maxUnknownSize))
    throw new FormatError('record-size', `حجم سجل القناة (${recordSize} بايت) غير معروف في ${p.name}.`);

  if (!verifyChecksum(p, data))
    throw new FormatError('checksum', 'الـ Checksum في الملف الأصلي لا يطابق الخوارزمية المعرّفة. الكتابة ممنوعة لأن الخوارزمية أو الملف غير صحيح.');

  const db: ChannelDb = { satellites: [], transponders: [], channels: [], favNames: [...p.favorites.names, ...DEFAULT_FAV_NAMES.slice(p.favorites.names.length)] };
  const tpIndexes: number[] = [];
  const satIndexes: number[] = [];
  let bad = 0;
  let at = p.headerSize;
  const sizeOf = { satellites: p.satellite.size, transponders: p.transponder.size, tv: recordSize, radio: recordSize };
  for (const table of p.tableOrder) {
    for (let i = 0; i < counts[table]; i++, at += sizeOf[table]) {
      const bytes = data.slice(at, at + sizeOf[table]);
      const raw = { format: p.id, bytes };
      if (table === 'satellites') db.satellites.push({ id: newId('s'), ...readSat(bytes, p), raw });
      else if (table === 'transponders') {
        const { satIndex, ...tp } = readTp(bytes, p);
        satIndexes.push(satIndex);
        db.transponders.push({ id: newId('t'), satId: '', ...tp, raw });
        if (tp.freq < 900 || tp.freq > 22_000 || tp.sr < 100) bad++;
      } else {
        const { tpIndex, ...c } = readChan(bytes, p, table);
        tpIndexes.push(tpIndex);
        const kind = getMapped(bytes, p.channel.fields.kind, p);
        if (kind !== undefined ? kind !== table : !!p.channel.fields.kind) bad++;
        db.channels.push({ id: newId('c'), tpId: null, ...c, raw });
      }
    }
  }
  // قناة تشير إلى تردد غير موجود تُقرأ كقناة معطلة؛ وفهرسها الأصلي محفوظ في السجل الخام.
  db.transponders.forEach((t, i) => { t.satId = db.satellites[satIndexes[i]]?.id ?? ''; });
  db.channels.forEach((c, i) => { c.tpId = db.transponders[tpIndexes[i]]?.id ?? null; });

  const total = db.transponders.length + db.channels.length;
  if (total && bad / total > 0.05)
    throw new FormatError('implausible', 'محتوى السجلات غير منطقي (ترددات أو أنواع قنوات خارج المدى). الأغلب أن الملف من نسخة ببنية مختلفة.');

  return {
    db,
    info: {
      profileId: p.id, recordSize, recordLabel: label ?? `نسخة غير موثقة (${recordSize} بايت)`, recordKnown: !!label,
      versionWord: p.versionField && readInt(data, p.versionField.offset, p.versionField.type, p.endian),
      counts, size: data.length,
    },
  };
}

/* ---------- الحقن ---------- */

export interface InjectionReport {
  sizeBefore: number;
  sizeAfter: number;
  sizeExpected: number;
  /** سجلات نُقلت من المرجع بلا أي تغيير */
  untouched: number;
  edited: number;
  created: number;
  removed: number;
  truncatedNames: { from: string; to: string }[];
  unmappedChars: { name: string; chars: string[] }[];
  /** تعديلات لا مكان لها في الصيغة ولن تصل إلى الجهاز */
  notStored: string[];
  checksum: { algo: string; value?: string };
}

/** تكتب الحقول التي تغيّرت فقط، فيبقى كل بايت غير مفهوم كما هو. */
function patch<T extends object>(before: T | null, after: T, writers: { [K in keyof T]?: (v: T[K]) => void }) {
  let changed = false;
  for (const k of Object.keys(writers) as (keyof T)[]) {
    const write = writers[k];
    if (!write || after[k] === undefined || (before && before[k] === after[k])) continue;
    write(after[k]);
    changed = true;
  }
  return changed;
}

export function injectBinary(p: BinaryProfile, template: Uint8Array, db: ChannelDb): { bytes: Uint8Array; report: InjectionReport } {
  const ref = parseBinary(p, template);
  const { recordSize } = ref.info;
  const report: InjectionReport = {
    sizeBefore: template.length, sizeAfter: 0, sizeExpected: 0, untouched: 0, edited: 0, created: 0, removed: 0,
    truncatedNames: [], unmappedChars: [], notStored: [], checksum: { algo: p.checksum.algo },
  };
  const notStored = new Set<string>();
  const tally = (raw: boolean, changed: boolean) => { if (!raw) report.created++; else if (changed) report.edited++; else report.untouched++; };

  const writeText = (rec: Uint8Array, f: { offset: number; size: number }, value: string) => {
    const e = encodeDvbField(value, f.size, rec.subarray(f.offset, f.offset + f.size), p.defaultEncoding);
    rec.set(e.field, f.offset);
    if (e.truncated) report.truncatedNames.push({ from: value, to: e.written });
    if (e.unmapped.length) report.unmappedChars.push({ name: value, chars: e.unmapped });
  };
  const base = (raw: { format: string; bytes: Uint8Array } | undefined, size: number, init: [number, number][]) => {
    if (raw?.format === p.id) {
      if (raw.bytes.length === size) return { rec: raw.bytes.slice(), fromRaw: true };
      // سجل من نسخة أخرى للصيغة نفسها: الجزء المشترك فقط
      const rec = new Uint8Array(size);
      rec.set(raw.bytes.subarray(0, Math.min(size, p.channel.sharedPrefix)));
      return { rec, fromRaw: true };
    }
    const rec = new Uint8Array(size);
    for (const [at, v] of init) if (at < size) rec[at] = v;
    return { rec, fromRaw: false };
  };

  const satIndex = new Map(db.satellites.map((s, i) => [s.id, i]));
  const tpIndex = new Map(db.transponders.map((t, i) => [t.id, i]));

  const satRecords = db.satellites.map((s) => {
    // قمر من ملف بصيغة أخرى: إعدادات الطبق وLNB تؤخذ من القمر نفسه في ملف الجهاز
    const own = s.raw?.format === p.id || !s.position ? undefined : ref.db.satellites.find((x) => Math.abs(x.position - s.position) <= 0.5);
    const { rec, fromRaw } = base(own?.raw ?? s.raw, p.satellite.size, p.satellite.init);
    if (!fromRaw) copyShared('satellite', s.raw, p.id, rec);
    const f = p.satellite.fields;
    const changed = patch<SatValues>(fromRaw ? readSat(rec, p) : null, { name: s.name, position: s.position, lnbLow: own ? own.lnbLow : s.lnbLow, lnbHigh: own ? own.lnbHigh : s.lnbHigh }, {
      name: (v) => writeText(rec, f.name, v),
      position: (v) => { set(rec, f.position, p, Math.abs(v)); if (f.west) set(rec, f.west, p, v < 0 ? 1 : 0); },
      ...(f.lnbLow && { lnbLow: (v: number | undefined) => set(rec, f.lnbLow!, p, v!) }),
      ...(f.lnbHigh && { lnbHigh: (v: number | undefined) => set(rec, f.lnbHigh!, p, v!) }),
    });
    tally(fromRaw, changed);
    return rec;
  });

  const tpRecords = db.transponders.map((t) => {
    const { rec, fromRaw } = base(t.raw, p.transponder.size, p.transponder.init);
    if (!fromRaw) copyShared('transponder', t.raw, p.id, rec);
    const f = p.transponder.fields;
    const before = fromRaw ? readTp(rec, p) : null;
    const sat = satIndex.get(t.satId);
    // قمر مجهول: نُبقي الفهرس الأصلي ما دام السجل من المرجع
    if (sat === undefined && !before) throw new Error(`التردد ${t.freq} ${t.pol} غير مرتبط بقمر.`);
    const changed = patch(before, { name: t.name, freq: t.freq, sr: t.sr, pol: t.pol, satIndex: sat ?? before!.satIndex }, {
      ...(f.name && { name: (v: string | undefined) => writeText(rec, f.name!, v ?? '') }),
      freq: (v) => set(rec, f.freq, p, v),
      sr: (v) => set(rec, f.sr, p, v),
      pol: (v) => { if (!setMapped(rec, f.pol, p, v)) throw new Error(`الاستقطاب ${v} غير مدعوم في ${p.name}.`); },
      satIndex: (v) => set(rec, f.satIndex, p, v),
    });
    tally(fromRaw, changed);
    return rec;
  });

  const chanRecord = (c: Channel) => {
    const { rec, fromRaw } = base(c.raw, recordSize, p.channel.init);
    // قناة من صيغة شقيقة: الصوت الثاني ونوع الصوت لا مكان لهما في المخطط، فيُنقلان كما هما
    if (!fromRaw) copyShared('channel', c.raw, p.id, rec);
    const f = p.channel.fields;
    const before = fromRaw ? readChan(rec, p, c.kind) : null;
    const tp = c.tpId === null ? undefined : tpIndex.get(c.tpId);
    if (tp === undefined && !before) throw new Error(`القناة «${c.name}» غير مرتبطة بتردد.`);
    let idx = tp ?? before!.tpIndex;
    // قناة بلا تردد: نضمن ألا يقع فهرسها المعلّق على تردد حقيقي بعد إعادة الترقيم
    if (tp === undefined && idx < db.transponders.length) idx = maskMax(f.tpIndex);
    if (p.favorites.count < 16 && c.favs >>> p.favorites.count) notStored.add(`مجموعات المفضلة بعد ${p.favorites.count}`);
    if (c.lock && !f.lock) notStored.add('القفل (Lock)');
    if (c.skip && !f.skip) notStored.add('التخطي (Skip)');
    const num = (field: NumField | undefined) => (field ? (v: number) => set(rec, field, p, v) : undefined);
    const bit = (field: NumField | undefined) => (field ? (v: boolean) => set(rec, field, p, v ? 1 : 0) : undefined);
    const after: ChanValues = {
      kind: c.kind, name: c.name, tpIndex: idx, sid: c.sid, tsid: c.tsid, onid: c.onid, vpid: c.vpid, apid: c.apid,
      pcr: c.pcr, pmt: c.pmt, scrambled: c.scrambled, codec: c.codec, lock: c.lock, skip: c.skip,
      favs: c.favs & (2 ** p.favorites.count - 1),
    };
    if (before) before.favs &= 2 ** p.favorites.count - 1;
    const changed = patch<ChanValues>(before, after, {
      name: (v) => writeText(rec, f.name, v), tpIndex: num(f.tpIndex), sid: num(f.sid), tsid: num(f.tsid), onid: num(f.onid),
      vpid: num(f.vpid), apid: num(f.apid), pcr: num(f.pcr), pmt: num(f.pmt), favs: num(f.favs),
      scrambled: bit(f.scrambled), lock: bit(f.lock), skip: bit(f.skip),
      codec: f.codec && ((v) => { if (setMapped(rec, f.codec!, p, v) && f.hdFlag) set(rec, f.hdFlag, p, v === 'h264' ? 1 : 0); }),
      kind: f.kind && !before ? (v) => { setMapped(rec, f.kind!, p, v); } : undefined,
    });
    tally(fromRaw, changed);
    return rec;
  };
  const tv = db.channels.filter((c) => c.kind === 'tv').map(chanRecord);
  const radio = db.channels.filter((c) => c.kind === 'radio').map(chanRecord);

  const tables = { satellites: satRecords, transponders: tpRecords, tv, radio };
  const header = template.slice(0, p.headerSize);
  for (const k of ['satellites', 'transponders', 'tv', 'radio'] as const) set(header, p.counts[k], p, tables[k].length);
  const footer = template.slice(template.length - p.footerSize);
  const body = concatBytes([header, ...p.tableOrder.flatMap((t) => tables[t])]);

  let bytes: Uint8Array;
  if (p.padding.mode === 'template') {
    if (body.length + footer.length > template.length)
      throw new Error(`القائمة أكبر من المساحة المتاحة في الملف المرجعي بمقدار ${body.length + footer.length - template.length} بايت.`);
    bytes = new Uint8Array(template.length).fill(p.padding.fill);
    const oldEnd = p.headerSize + ref.info.counts.satellites * p.satellite.size + ref.info.counts.transponders * p.transponder.size
      + (ref.info.counts.tv + ref.info.counts.radio) * recordSize;
    // منطقة الحشو الأصلية تُنسخ كما هي، ولا يُملأ إلا ما أخلته السجلات المحذوفة
    bytes.set(template.subarray(oldEnd), oldEnd);
    bytes.set(body);
    bytes.set(footer, bytes.length - footer.length);
    report.sizeExpected = template.length;
  } else {
    bytes = concatBytes([body, footer]);
    report.sizeExpected = p.headerSize + satRecords.length * p.satellite.size + tpRecords.length * p.transponder.size
      + (tv.length + radio.length) * recordSize + p.footerSize;
  }
  if (p.checksum.algo !== 'none') {
    const { at } = region(p, bytes.length);
    const value = computeChecksum(p, bytes);
    writeInt(bytes, at, p.checksum.type!, p.endian, value);
    report.checksum.value = '0x' + value.toString(16).toUpperCase().padStart(intSize[p.checksum.type!] * 2, '0');
  }
  report.sizeAfter = bytes.length;
  const refTotal = ref.info.counts.satellites + ref.info.counts.transponders + ref.info.counts.tv + ref.info.counts.radio;
  report.removed = Math.max(0, refTotal - report.untouched - report.edited);
  report.notStored = [...notStored];
  return { bytes, report };
}

/** ملف أولي فارغ لأغراض الاختبار والبيانات التجريبية فقط؛ لا يصلح كمرجع لجهاز. */
export function blankTemplate(p: BinaryProfile, versionWord = 0): Uint8Array {
  const size = p.headerSize + p.footerSize;
  const b = new Uint8Array(size);
  b.set(fromHex(p.magic.hex), p.magic.offset);
  if (p.versionField) writeInt(b, p.versionField.offset, p.versionField.type, p.endian, versionWord);
  return b;
}
