import type { ChannelDb } from '../schema';
import { commonOf } from './satellites';

/** اسم ملف يصف محتواه: النوع والجهاز والقمر وعدد القنوات والتاريخ. */
export function describeFile(db: ChannelDb, o: { merged: boolean; device?: string; day: string; lang: 'ar' | 'en' }): string {
  const satOf = new Map(db.transponders.map((t) => [t.id, t.satId]));
  const count = new Map<string, number>();
  for (const c of db.channels) { const s = c.tpId && satOf.get(c.tpId); if (s) count.set(s, (count.get(s) ?? 0) + 1); }
  const ar = o.lang === 'ar';
  const names = [...new Set([...db.satellites].filter((s) => count.get(s.id)).sort((a, b) => count.get(b.id)! - count.get(a.id)!).map((s) => {
    const known = commonOf(s);
    if (!ar && known) return known.id.toUpperCase();
    return (known?.name ?? s.name).replace(/\s*\d+(\.\d+)?[EW]\b/g, '').replace(/\s*\/.*$/, '').trim();
  }).filter(Boolean))];
  const sats = names.length > 2 ? [names[0], ar ? `و${names.length - 1} أقمار` : `+${names.length - 1}sats`] : names;
  const tv = db.channels.filter((c) => c.kind === 'tv').length, radio = db.channels.length - tv;
  const parts = ar
    ? [o.merged ? 'مدمج' : 'معدل', o.device, ...sats, `${tv} تلفزيون`, radio > 0 && `${radio} راديو`, o.day]
    : [o.merged ? 'MERGED' : 'EDITED', o.device, ...sats, `TV${tv}`, radio > 0 && `R${radio}`, o.day];
  return cleanFileName(parts.filter(Boolean).join(ar ? ' ' : '_'), !ar);
}
/** يحذف ما لا يقبله نظام FAT32 على الفلاشة. */
export function cleanFileName(s: string, ascii = false): string {
  // eslint-disable-next-line no-control-regex
  let t = s.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (ascii) t = t.replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, '-').replace(/_{2,}/g, '_');
  return t.replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120);
}
