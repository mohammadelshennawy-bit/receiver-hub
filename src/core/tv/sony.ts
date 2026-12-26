import { checksum as algoChecksum } from '../checksum';
import { emptyDb, newId, type Channel, type ChannelDb } from '../schema';
import { applyEdits, element, elements, escapeXml, fromBin, readText, toBin, unescapeXml, writeText, type Edit } from './text';
import { tpBuilder } from './lg';
import { codecOfService, kindOfService, renumber, type TvParsed } from './types';

/* ---------- Sony sdb.xml ----------
 * الـ Checksum هو CRC-32 بترتيب MSB أولًا مع عكس الناتج.
 * كل حقل عمود مستقل: <Name loop="N"> ثم سطر لكل قناة. نسختان: Android (العنصر FormateVer) وKDL (العنصر FormatVer). */

interface Column { open: number; start: number; end: number; lines: string[]; nl: string }
function column(s: string, tag: string, from: number, to: number): Column | null {
  const e = element(s, tag, from, to);
  if (!e) return null;
  const body = s.slice(e.start, e.end);
  const nl = body.startsWith('\r\n') ? '\r\n' : '\n';
  const inner = body.slice(nl.length, body.length - (body.length > nl.length ? nl.length : 0));
  return { open: e.open, start: e.start, end: e.end, nl, lines: inner === '' && /loop="0"/.test(s.slice(e.open, e.start)) ? [] : inner.split(nl) };
}
const LISTS = ['sdbGs', 'sdbPs', 'sdbCis', 'sdbC', 'sdbT', 'SdbGs', 'SdbPs', 'SdbCis', 'SdbC', 'SdbT'];
const int = (v: string | undefined) => (v === undefined ? 0 : Number(v.trim()) || 0);

function open(data: Uint8Array) {
  const s = toBin(data);
  const android = !!element(s, 'FormateVer');
  if (!android && !element(s, 'FormatVer')) throw new Error('نسخة ملف Sony غير معروفة.');
  let best: { tag: string; from: number; to: number; count: number } | null = null;
  for (const tag of LISTS) {
    const e = element(s, tag);
    const svc = e && element(s, 'Service', e.start, e.end);
    if (!e || !svc) continue;
    const count = column(s, 'Name', svc.start, svc.end)?.lines.length ?? 0;
    const sat = /s$/.test(tag);
    if (count && (!best || (sat && !/s$/.test(best.tag)) || (sat === /s$/.test(best.tag) && count > best.count))) best = { tag, from: e.start, to: e.end, count };
  }
  if (!best) throw new Error('ملف Sony لا يحتوي قنوات.');
  const { from, to, tag } = best;
  const sub = (name: string) => element(s, name, from, to);
  const svc = sub('Service')!;
  const prog = android ? null : sub('Programme');
  const mux = sub('Multiplex');
  const sc = (t: string) => column(s, t, svc.start, svc.end);
  const pc = (t: string) => (prog ? column(s, t, prog.start, prog.end) : null);
  const mc = (t: string) => (mux ? column(s, t, mux.start, mux.end) : null);
  return { s, android, tag, from, to, svc, prog, sc, pc, mc, sat: /s$/.test(tag) };
}

function live(f: ReturnType<typeof open>): { ref: number; kind: 'tv' | 'radio'; number: number; row: number }[] {
  if (f.android) {
    const no = f.sc('No')!.lines, mask = f.sc('ui4_nw_mask')!.lines, kept = f.sc('b_deleted_by_user')!.lines;
    return no.flatMap((v, i) => {
      const x = int(v);
      const kind = (x & 7) === 1 ? 'tv' as const : (x & 7) === 2 ? 'radio' as const : null;
      return kind && (int(mask[i]) & 0x200) && kept[i].trim() === '1' ? [{ ref: i, row: i, kind, number: x >>> 18 }] : [];
    });
  }
  const type = new Map(f.sc('ServiceRowId')!.lines.map((id, i) => [id, { i, kind: kindOfService(int(f.sc('Type')!.lines[i])) }]));
  return f.pc('ServiceRowId')!.lines.flatMap((id, row) => { const t = type.get(id); return t?.kind ? [{ ref: t.i, row, kind: t.kind, number: int(f.pc('No')!.lines[row]) }] : []; });
}

function checksum(s: string, android: boolean): number {
  const a = s.indexOf('<SdbXml>');
  let b = s.indexOf('</SdbXml>') + 9;
  if (android) b = s.indexOf('\n', b) + 1;
  return algoChecksum('crc32-mpeg2', fromBin(s.slice(a, b).replace(/\r\n/g, '\n')));
}
const storedSum = (s: string) => { const e = element(s, 'CheckSum'); return e ? parseInt(s.slice(e.start, e.end).replace(/^0x/i, ''), 16) >>> 0 : null; };
/** بعض النسخ تخزن المكمل الثنائي للقيمة؛ نستنتج ذلك من الملف الأصلي نفسه. */
function sumMode(s: string, android: boolean): 'plain' | 'inverted' | null {
  const c = checksum(s, android), x = storedSum(s);
  return x === c ? 'plain' : x === (~c >>> 0) ? 'inverted' : null;
}

export function parseSony(data: Uint8Array): TvParsed {
  const f = open(data);
  const db = emptyDb();
  const b = tpBuilder(db);
  const names = f.sc('Name')!.lines;
  const col = (c: Column | null) => (i: number) => c?.lines[i];
  const slots = live(f);
  const satl = element(f.s, 'SATL_REC', f.from, f.to);
  const sats = new Map<string, { name: string; pos: number }>();
  if (satl) { const id = column(f.s, 'ui2_satl_rec_id', satl.start, satl.end), nm = column(f.s, 'ac_sat_name', satl.start, satl.end), ps = column(f.s, 'i2_orb_pos', satl.start, satl.end); id?.lines.forEach((x, i) => sats.set(x, { name: readText(nm?.lines[i] ?? x), pos: int(ps?.lines[i]) / 10 })); }
  const muxOf = f.android ? 'MuxID' : 'MuxRowId';
  const mux = new Map((f.mc(muxOf)?.lines ?? []).map((id, i) => [id, i]));
  const freq = col(f.android ? f.mc('ui4_freq') ?? f.mc('SysFreq') : f.mc('Freq'));
  const pol = col(f.android ? f.mc('e_pol') : f.mc('Pola'));
  const sr = col(f.android ? f.mc('ui4_sym_rate') : f.mc('SymbolRate'));
  const satOf = col(f.mc('ui2_satl_rec_id'));
  const s = { mux: col(f.sc(muxOf)), sid: col(f.android ? f.sc('ui2_prog_id') : f.sc('Sid')), type: col(f.android ? f.sc('ui1_sdt_service_type') : f.sc('Type')), mask: col(f.sc('ui4_nw_mask')), att: col(f.sc('Attribute')), ca: col(f.sc('t_free_ca_mode')), flag: col(f.pc('Flag')), tsid: col(f.sc(f.android ? 'ui2_ts_id' : 'Tsid')), onid: col(f.sc(f.android ? 'ui2_on_id' : 'Onid')) };
  const rows = slots.map(({ ref: i, row, kind, number }) => {
    const m = mux.get(s.mux(i) ?? '');
    const satKey = m === undefined ? '' : satOf(m) ?? '';
    const si = sats.get(satKey);
    const satId = b.sat(satKey, si?.name ?? (f.sat ? 'Satellite' : 'أرضي وكابل'), si?.pos ?? 0);
    let mhz = m === undefined ? 0 : int(freq(m));
    if (!f.android) mhz /= 1000; else if (!f.sat) mhz /= 1_000_000;
    const p = m === undefined ? '' : (pol(m) ?? '').trim();
    const type = int(s.type(i));
    const rate = m === undefined ? 0 : int(sr(m));
    return { number, c: {
      id: newId('c'), ref: i, kind, name: unescapeXml(unescapeXml(readText(names[i]))), tpId: b.tp(satId, Math.round(mhz), p === '1' || p === 'H_L' ? 'H' : 'V', rate > 100_000 ? rate / 1000 : rate),
      sid: int(s.sid(i)), tsid: int(s.tsid(i)) & 0xffff, onid: int(s.onid(i)) & 0xffff, vpid: 0, apid: 0, pcr: 0, pmt: 0,
      scrambled: f.android ? !!(int(s.mask(i)) & 0x800) || s.ca(i)?.trim() === '1' : !!(int(s.att(i)) & 8), codec: codecOfService(type), lock: false,
      skip: f.android && !(int(s.mask(i)) & 8), favs: f.android ? (int(s.mask(i)) >> 4) & 15 : int(s.flag(row)) & 15,
    } satisfies Channel };
  });
  db.channels = rows.sort((x, y) => x.number - y.number).map((r) => r.c).sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'tv' ? -1 : 1));
  const mode = sumMode(f.s, f.android);
  return {
    format: 'sony-sdb', brand: 'Sony', label: `Sony sdb.xml (${f.android ? 'Android' : 'KDL'})`, db, sampleTested: true,
    caps: { rename: true, remove: 'delete', lock: false, skip: f.android, favs: 4 },
    notes: mode ? [] : ['الـ Checksum في الملف الأصلي لا يطابق محتواه. قد يكون عُدّل ببرنامج آخر. سيُكتب Checksum صحيح في الناتج.'],
  };
}

export function writeSony(data: Uint8Array, db: ChannelDb): Uint8Array {
  const f = open(data);
  const slots = live(f);
  const { number, removed } = renumber(slots, db);
  const byRef = new Map(db.channels.map((c) => [c.ref!, c]));
  const orig = new Map(parseSony(data).db.channels.map((c) => [c.ref!, c]));
  const edits: Edit[] = [];
  const put = (c: Column, lines: string[]) => {
    if (lines.length !== c.lines.length) {
      const tag = f.s.slice(c.open, c.start);
      edits.push({ start: c.open, end: c.start, text: tag.replace(/loop="\d+"/, `loop="${lines.length}"`) });
    } else if (lines.every((l, i) => l === c.lines[i])) return;
    edits.push({ start: c.start, end: c.end, text: c.nl + lines.map((l) => l + c.nl).join('') });
  };
  const nameCol = f.sc('Name')!;
  put(nameCol, nameCol.lines.map((v, i) => { const c = byRef.get(i), o = orig.get(i); return c && o && c.name !== o.name ? writeText(escapeXml(f.android || /&amp;amp;/.test(f.s) ? escapeXml(c.name) : c.name)) : v; }));
  if (f.android) {
    const no = f.sc('No')!, mask = f.sc('ui4_nw_mask')!, del = f.sc('b_deleted_by_user')!, opt = f.sc('ui4_nw_option_mask'), fav = f.sc('aui1_custom_data');
    put(no, no.lines.map((v, i) => (number.has(i) ? String((number.get(i)! << 18) | (int(v) & 0x3ffff)) : v)));
    put(mask, mask.lines.map((v, i) => {
      const x = int(v);
      if (removed.has(i)) return String((x & ~0x206) >>> 0);
      const c = byRef.get(i), o = orig.get(i);
      if (!c || !o || (c.favs === o.favs && c.skip === o.skip)) return v;
      return String(((x & ~0xf8) | ((c.favs & 15) << 4) | (c.skip ? 0 : 8)) >>> 0);
    }));
    put(del, del.lines.map((v, i) => (removed.has(i) ? '0' : v)));
    if (opt) put(opt, opt.lines.map((v, i) => { const c = byRef.get(i); return removed.has(i) ? String((int(v) | 0x2000) >>> 0) : c && c.name !== orig.get(i)!.name ? String((int(v) | 8) >>> 0) : v; }));
    if (fav) {
      const top = [0, 0, 0, 0];
      const at = (v: string) => v.split(' ');
      fav.lines.forEach((v) => at(v).slice(0, 4).forEach((x, k) => { top[k] = Math.max(top[k], int(x)); }));
      put(fav, fav.lines.map((v, i) => {
        const c = byRef.get(i), o = orig.get(i);
        if (!c || !o || c.favs === o.favs) return v;
        const p = at(v);
        for (let k = 0; k < 4 && k < p.length; k++) if (((c.favs ^ o.favs) >> k) & 1) p[k] = (c.favs >> k) & 1 ? String(++top[k]) : '0';
        return p.join(' ');
      }));
    }
  } else {
    // KDL: جدول Programme مرتب بالرقم، وتُنقل صفوفه كاملة
    const rowOf = new Map(slots.map((x) => [x.row, x.ref]));
    const noCol = f.pc('No')!;
    const rows = noCol.lines.map((v, row) => { const ref = rowOf.get(row); return { row, ref, no: ref === undefined ? int(v) : number.get(ref)! }; }).filter((r) => r.ref === undefined || !removed.has(r.ref)).sort((x, y) => x.no - y.no || x.row - y.row);
    for (const m of f.s.slice(f.prog!.start, f.prog!.end).matchAll(/<(\w+)[^>]*loop="/g)) {
      const c = f.pc(m[1])!;
      put(c, rows.map((r) => (m[1] === 'No' ? String(r.no) : m[1] === 'Flag' && r.ref !== undefined && byRef.get(r.ref)!.favs !== orig.get(r.ref)!.favs ? String((int(c.lines[r.row]) & ~15) | (byRef.get(r.ref)!.favs & 15)) : c.lines[r.row])));
    }
  }
  if (!edits.length) return data.slice();
  let out = applyEdits(f.s, edits);
  const e = element(out, 'CheckSum');
  if (e) {
    const old = out.slice(e.start, e.end);
    const c = checksum(out, f.android);
    const v = ((sumMode(f.s, f.android) ?? 'plain') === 'inverted' ? ~c >>> 0 : c).toString(16);
    const hex = /[A-F]/.test(old.slice(2)) || (/^0x/.test(old) && !/[a-f]/.test(old.slice(2))) ? v.toUpperCase() : v;
    out = out.slice(0, e.start) + (/^0x/i.test(old) ? '0x' : '') + hex + out.slice(e.end);
  }
  return fromBin(out);
}
export const sonyChecksumOk = (data: Uint8Array) => { const s = toBin(data); return storedSum(s) === null || sumMode(s, !!element(s, 'FormateVer')) !== null; };

/* ---------- MediaTek service_list_transfer: Sony BRAVIA 2024+ وPhilips ---------- */

function mtk(data: Uint8Array) {
  const s = toBin(data);
  const lists = [...elements(s, 'service_list_info')].map((l) => ({ ...l, head: s.slice(l.open, l.start), items: [...elements(s, 'service_info', l.start, l.end)] }));
  const pick = lists.filter((l) => l.items.length).sort((a, b) => Number(/SATELLITE/.test(b.head)) - Number(/SATELLITE/.test(a.head)) || b.items.length - a.items.length)[0];
  if (!pick) throw new Error('الملف لا يحتوي قنوات.');
  const span = (i: number, tag: string) => element(s, tag, pick.items[i].start, pick.items[i].end);
  const val = (i: number, tag: string) => { const e = span(i, tag); return e ? s.slice(e.start, e.end) : ''; };
  const slots = pick.items.flatMap((_, i) => { const kind = kindOfService(int(val(i, 'sdt_service_type'))); return kind ? [{ ref: i, kind, number: int(val(i, 'major_channel_number')) }] : []; });
  return { s, slots, span, val, sat: /SATELLITE/.test(pick.head) };
}
export function parseMediatek(data: Uint8Array): TvParsed {
  const { slots, val, sat } = mtk(data);
  const db = emptyDb();
  const b = tpBuilder(db);
  let tuned = true;
  const rows = slots.map(({ ref: i, kind, number }) => {
    const f = int(val(i, 'frequency'));
    if (!f) tuned = false;
    const name = val(i, 'satelliteName');
    const satId = b.sat(name, readText(name) || (sat ? 'Satellite' : 'أرضي وكابل'), 0);
    return { number, c: {
      id: newId('c'), ref: i, kind, name: unescapeXml(readText(val(i, 'service_name'))), tpId: f ? b.tp(satId, f > 100_000 ? Math.round(f / 1000) : f, /v/i.test(val(i, 'polarization')) ? 'V' : 'H', int(val(i, 'symbol_rate'))) : null,
      sid: int(val(i, 'service_id')), tsid: int(val(i, 'transport_stream_id')), onid: int(val(i, 'original_network_id')), vpid: 0, apid: 0, pcr: 0, pmt: 0,
      scrambled: int(val(i, 'scrambled')) === 1, codec: codecOfService(int(val(i, 'sdt_service_type'))), lock: int(val(i, 'lock')) === 1, skip: false, favs: 0,
    } satisfies Channel };
  });
  db.channels = rows.sort((x, y) => x.number - y.number).map((r) => r.c).sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'tv' ? -1 : 1));
  if (!tuned) db.satellites = [];
  return {
    format: 'mediatek-xml', brand: 'Sony / Philips', label: 'Android TV (service_list_transfer)', db, sampleTested: true,
    caps: { rename: true, remove: 'none', lock: false, skip: false, favs: 0 },
    notes: [...(tuned ? [] : ['هذا الملف لا يذكر الترددات، فالمقارنة فيه تتم بالاسم فقط.']), 'هذه الصيغة لا تسمح بحذف القنوات. ما تحذفه يُنقل إلى نهاية القائمة.'],
  };
}
export function writeMediatek(data: Uint8Array, db: ChannelDb): Uint8Array {
  const { s, slots, span } = mtk(data);
  const { number } = renumber(slots, db);
  const byRef = new Map(db.channels.map((c) => [c.ref!, c]));
  const orig = new Map(parseMediatek(data).db.channels.map((c) => [c.ref!, c]));
  const edits: Edit[] = [];
  for (const x of slots) {
    const set = (tag: string, text: string) => { const e = span(x.ref, tag); if (e && s.slice(e.start, e.end) !== text) edits.push({ start: e.start, end: e.end, text }); };
    const c = byRef.get(x.ref);
    const renamed = c && c.name !== orig.get(x.ref)!.name;
    if (renamed) set('service_name', writeText(escapeXml(c.name)));
    if (number.get(x.ref) !== x.number) set('major_channel_number', String(number.get(x.ref)));
    if (renamed || number.get(x.ref) !== x.number) set('user_edit_flag', 'update');
  }
  return fromBin(applyEdits(s, edits));
}
