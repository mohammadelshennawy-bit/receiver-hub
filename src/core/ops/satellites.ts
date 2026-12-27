import type { ChannelDb } from '../schema';

/** الأقمار المستقبَلة في مصر والمنتشرة في ملفات القنوات المتداولة. الشرق موجب والغرب سالب. */
export interface CommonSat { id: string; /** الاسم في أسماء الملفات */ en: string; name: string; from: number; to: number; note: string }
export const COMMON_SATS: CommonSat[] = [
  { id: 'nilesat', en: 'Nilesat', name: 'نايل سات 7W', from: -7.6, to: -6.6, note: 'يشمل Eutelsat 7 West على نفس الاتجاه' },
  { id: 'e8w', en: 'Eutelsat 8W', name: 'يوتلسات 8W', from: -8.6, to: -7.7, note: 'يُستقبل غالبًا بنفس طبق نايل سات' },
  { id: 'arabsat', en: 'Arabsat 26E', name: 'عرب سات / بدر 26E', from: 25.9, to: 26.4, note: '' },
  { id: 'eshail', en: 'Eshailsat', name: 'سهيل سات 25.5E', from: 25.2, to: 25.89, note: '' },
  { id: 'hotbird', en: 'Hotbird', name: 'هوت بيرد 13E', from: 12.6, to: 13.4, note: '' },
  { id: 'astra19', en: 'Astra 19E', name: 'أسترا 19.2E', from: 18.9, to: 19.5, note: '' },
  { id: 'e16e', en: 'Eutelsat 16E', name: 'يوتلسات 16E', from: 15.6, to: 16.4, note: '' },
  { id: 'e7e', en: 'Eutelsat 7E', name: 'يوتلسات 7E', from: 6.6, to: 7.4, note: '' },
  { id: 'arabsat30', en: 'Arabsat 30E', name: 'عرب سات 30.5E', from: 30.1, to: 30.9, note: '' },
  { id: 'hellas39', en: 'Hellas Sat', name: 'هيلاسات 39E', from: 38.6, to: 39.4, note: '' },
  { id: 'turksat42', en: 'Turksat', name: 'تركسات 42E', from: 41.6, to: 42.4, note: '' },
  { id: 'azerspace46', en: 'Azerspace', name: 'أذربيجان 46E', from: 45.6, to: 46.4, note: '' },
  { id: 'yahsat', en: 'Yahsat', name: 'ياه سات 52.5E', from: 52.1, to: 52.9, note: '' },
];

/** auto: نايل سات إن وُجد في الملف، وإلا كل الأقمار. common: الشائعة كلها. pos:… قمر آخر في الملف. */
export type SatScope = 'auto' | 'all' | 'common' | (string & {});

const NAMED: Record<string, RegExp> = { nilesat: /nile ?sat|نايل/i };
/** بعض الملفات تترك موقع القمر صفرًا وتكتفي باسمه */
const isSat = (c: CommonSat, s: { name: string; position: number }) => (s.position >= c.from && s.position <= c.to) || (s.position === 0 && !!NAMED[c.id]?.test(s.name));
export const commonOf = (s: { name: string; position: number }) => COMMON_SATS.find((c) => isSat(c, s));

/** أقمار الملف داخل النطاق، أو null إذا كان النطاق كل الأقمار. */
export function satsInScope(db: ChannelDb, scope: SatScope): Set<string> | null {
  const ids = (f: (s: ChannelDb['satellites'][number]) => boolean) => new Set(db.satellites.filter(f).map((s) => s.id));
  if (scope === 'all') return null;
  if (scope === 'auto') { const nile = ids((s) => commonOf(s)?.id === 'nilesat'); return nile.size ? nile : null; }
  if (scope === 'common') return ids((s) => !!commonOf(s));
  if (scope.startsWith('pos:')) return ids((s) => s.position === Number(scope.slice(4)));
  return ids((s) => commonOf(s)?.id === scope);
}
/** القنوات داخل النطاق، أو null للكل. */
export function channelsInScope(db: ChannelDb, scope: SatScope): Set<string> | null {
  const sats = satsInScope(db, scope);
  if (!sats) return null;
  const tps = new Set(db.transponders.filter((t) => sats.has(t.satId)).map((t) => t.id));
  return new Set(db.channels.filter((c) => c.tpId && tps.has(c.tpId)).map((c) => c.id));
}
/** يحذف ترددات الأقمار الأخرى وقنواتها. سجلات الأقمار نفسها تبقى لأن الجهاز يربط بها إعدادات الطبق. */
export function keepOnlyScope(db: ChannelDb, scope: SatScope): ChannelDb {
  const sats = satsInScope(db, scope);
  if (!sats?.size) return db;
  const satOf = new Map(db.transponders.map((t) => [t.id, t.satId]));
  return { ...db, transponders: db.transponders.filter((t) => sats.has(t.satId)), channels: db.channels.filter((c) => { const s = c.tpId && satOf.get(c.tpId); return !s || sats.has(s); }) };
}
