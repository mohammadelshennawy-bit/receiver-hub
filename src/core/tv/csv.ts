import { emptyDb, newId, type Channel, type ChannelDb } from '../schema';
import { positionFromName } from './boards';
import { fromBin, readText, toBin } from './text';
import { renumber, type Slot, type TvParsed } from './types';

/**
 * DVBS_Program.csv وDVBS_CHANNEL_TABLE.csv: لوحات Sharp وTornado وUnionaire وأشباهها.
 * ثلاثة أسطر رأس، ثم سطر لكل قناة، ثم [E]. الترتيب هو ترتيب الأسطر، ومعه الرقم إن وُجد عموده.
 */
const HEAD = /^﻿?-+(DVBS|S2) Program Data!-+/;
export const isDvbsCsv = (d: Uint8Array) => HEAD.test(new TextDecoder().decode(d.subarray(0, 200)));

interface Line { at: number; f: string[]; kind: Channel['kind'] | null }
function read(data: Uint8Array) {
  const s = toBin(data);
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  const lines = s.split(nl);
  const cols = (lines[2] ?? '').toLowerCase().split(',').map((c) => c.trim());
  const col = (n: string) => cols.indexOf(n);
  if (col('channel name') < 0 || col('service type') < 0) throw new Error('أعمدة ملف DVBS_Program.csv مختلفة عن المعروف. لم يُعدَّل شيء.');
  let end = lines.findIndex((l, i) => i > 2 && l.startsWith('[E]'));
  if (end < 0) end = lines.length;
  const rows = lines.slice(3, end).flatMap((l, i): Line[] => {
    if (!l) return [];
    const f = l.split(',');
    const type = (f[col('service type')] ?? '').trim().toLowerCase();
    return [{ at: i + 3, f, kind: type === 'dtv' || type === '1' ? 'tv' : type === 'radio' || type === '2' ? 'radio' : null }];
  });
  const program = col('program index') >= 0;
  // العمود الأول في الصيغ البسيطة رقم داخلي لا يُغيَّر، والشاشة ترقّم حسب ترتيب الأسطر
  const numbers = program ? [col('channel number'), col('program index')] : col('channel number') >= 0 && col('lcn') >= 0 ? [col('lcn')] : [];
  const count = { tv: 0, radio: 0 };
  // معرّف السجل محتواه دون عمود الرقم، لأن رقم السطر يتغير بعد الترتيب
  const seen = new Map<string, number>();
  const refOf = (f: string[]) => { const k = f.map((v, i) => (numbers.includes(i) ? '' : v)).join(','); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return `${k}#${n}`; };
  const items = rows.filter((r) => r.kind).map((r) => ({ ...r, ref: refOf(r.f), kind: r.kind!, number: (numbers.length && Number(r.f[numbers[0]])) || ++count[r.kind!] }));
  return { s, nl, lines, col, end, rows, items, numbers };
}
export function parseDvbsCsv(data: Uint8Array): TvParsed {
  const { col, items } = read(data);
  if (!items.length) throw new Error('الملف لا يحتوي قنوات. ابحث على القمر من الشاشة أولًا، ثم صدّر الملف من جديد.');
  const db = emptyDb();
  const sats = new Map<string, string>(), tps = new Map<string, string>();
  const list = items.slice().sort((a, b) => a.number - b.number).map((r): Channel => {
    const g = (n: string) => (col(n) >= 0 ? readText(r.f[col(n)] ?? '').trim() : '');
    const n = (k: string) => Number(g(k)) || 0;
    const tp = g('transponder').split(/\s+/);
    const freq = Number(tp[0]) || n('frequency(mhz)') || n('frequency');
    const polText = tp[1] || g('polarity');
    const pol = /^(0|h)/i.test(polText) ? 'H' : 'V';
    const satName = g('satname') || 'قمر الشاشة';
    let tpId: string | null = null;
    if (freq) {
      if (!sats.has(satName)) { const id = newId('s'); sats.set(satName, id); db.satellites.push({ id, name: satName, position: positionFromName(satName) }); }
      const key = `${satName}|${freq}|${pol}`;
      tpId = tps.get(key) ?? null;
      if (!tpId) { tpId = newId('t'); tps.set(key, tpId); db.transponders.push({ id: tpId, satId: sats.get(satName)!, freq, pol, sr: Number(tp[2]) || n('symbolrate(ks/s)') || n('symbol rate') }); }
    }
    return { id: newId('c'), ref: r.ref, kind: r.kind, name: g('channel name'), tpId, sid: n('serviceid'), tsid: n('ts id'), onid: n('orig network id'), vpid: n('video_pid'), apid: n('audio_pid'), pcr: n('pcr pid'), pmt: n('pmtpid'), scrambled: /^(scramble|1)$/i.test(g('free or scramble')), codec: 'unknown', lock: false, skip: false, favs: 0 };
  });
  db.channels = [...list.filter((c) => c.kind === 'tv'), ...list.filter((c) => c.kind === 'radio')];
  return { format: 'dvbs-csv', brand: 'Tornado / Unionaire / Sharp', label: 'DVBS_Program.csv', db, sampleTested: false, caps: { rename: false, remove: 'delete', lock: false, skip: false, favs: 0 }, notes: ['هذه الصيغة تقبل الترتيب والحذف فقط. الأسماء والمفضلات تأتي من الشاشة.'] };
}
export function writeDvbsCsv(data: Uint8Array, db: ChannelDb): Uint8Array {
  const { nl, lines, end, rows, items, numbers } = read(data);
  const slots = items.map((r): Slot => ({ ref: r.ref, kind: r.kind, number: r.number }));
  const { number, removed } = renumber(slots, db);
  if (!removed.size && slots.every((s) => number.get(s.ref) === s.number)) return data.slice();
  const byRef = new Map(items.map((r) => [r.ref, r]));
  const line = (ref: string) => {
    const r = byRef.get(ref)!;
    if (!numbers.length || number.get(ref) === r.number) return lines[r.at];
    const f = [...r.f];
    for (const k of numbers) f[k] = String(number.get(ref));
    return f.join(',');
  };
  const order = [...db.channels.filter((c) => c.kind === 'tv'), ...db.channels.filter((c) => c.kind === 'radio')].map((c) => line(c.ref as string));
  return fromBin([...lines.slice(0, 3), ...order, ...rows.filter((r) => !r.kind).map((r) => lines[r.at]), ...lines.slice(end)].join(nl));
}
