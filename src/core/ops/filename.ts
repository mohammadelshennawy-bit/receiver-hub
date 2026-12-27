import { formatPosition } from '../schema';
import type { ChannelDb } from '../schema';
import { commonOf } from './satellites';

/** اسم الملف: الجهاز أو الإعداد، ثم القمر، ثم التاريخ والوقت. مثل ‎Foetec_sunplus HSP V2_Nilesat_2026-12-27_15.06.33‎ */
export function describeFile(db: ChannelDb, o: { device?: string; stamp: string }): string {
  const satOf = new Map(db.transponders.map((t) => [t.id, t.satId]));
  const count = new Map<string, number>();
  for (const c of db.channels) { const s = c.tpId && satOf.get(c.tpId); if (s) count.set(s, (count.get(s) ?? 0) + 1); }
  const names = [...new Set(db.satellites.filter((s) => count.get(s.id)).sort((a, b) => count.get(b.id)! - count.get(a.id)!)
    .map((s) => commonOf(s)?.en ?? (s.position ? formatPosition(s.position).replace('°', '') : cleanFileName(s.name, true))).filter(Boolean))];
  // الأكثر قنوات أولًا
  const sats = names.length > 2 ? `${names[0]}+${names.length - 1}` : names.join('+');
  return cleanFileName([cleanFileName(o.device ?? '', true), sats, o.stamp].filter(Boolean).join('_'), true);
}
/** يضع التاريخ والوقت في آخر الاسم بدل القديم إن وُجد. */
export const restamp = (stem: string, stamp: string) => `${stem.replace(/(_\d{4}-\d{2}-\d{2}_\d{2}\.\d{2}\.\d{2})?(_work)?( \(\d+\))?$/, '')}_${stamp}`;
/** يحذف ما لا يقبله نظام FAT32 على الفلاشة. */
export function cleanFileName(s: string, ascii = false): string {
  // eslint-disable-next-line no-control-regex
  let t = s.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (ascii) t = t.replace(/[^\x20-\x7e]/g, '').replace(/_{2,}/g, '_');
  return t.replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120);
}
