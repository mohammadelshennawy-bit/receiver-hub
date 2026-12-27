import type { TvCaps } from '../tv/types';
import { indexDb, type Channel, type ChannelDb } from '../schema';
import { closest, matchSatellites } from './merge';

/** سبب عدم إمكان إضافة القناة إلى ملف الشاشة */
export type AddBlock = 'format' | 'tp' | 'donor' | 'data';
export const ADD_BLOCK: Record<AddBlock, string> = {
  format: 'صيغة ملف الشاشة لا تقبل قنوات جديدة',
  tp: 'التردد غير موجود في ملف الشاشة',
  donor: 'لا توجد قناة من النوع نفسه على التردد لنسخ سجلها',
  data: 'الملف الآخر لا يحمل بيانات البث الكافية (SID أو PID)',
};
export interface AddPlan { donors: Map<string, Channel>; blocked: Map<string, AddBlock> }

/**
 * القنوات الناقصة التي يمكن إضافتها إلى ملف الشاشة. الشرط: ترددها موجود في الملف وعليه قناة من النوع نفسه،
 * فيُنسخ سجلها بكل ما تعرفه الشاشة عن التردد. لا يُضاف تردد جديد.
 */
export function planAdd(source: ChannelDb, tv: ChannelDb, caps: TvCaps, missing: Channel[]): AddPlan {
  const donors = new Map<string, Channel>(), blocked = new Map<string, AddBlock>();
  const satOf = matchSatellites(tv, source);
  const tps = indexDb(source).tp;
  const onTp = new Map<string, Channel[]>();
  for (const c of tv.channels) if (c.tpId && c.ref !== undefined) onTp.set(c.tpId, [...(onTp.get(c.tpId) ?? []), c]);
  const used = new Set(tv.channels.map((c) => `${c.tpId}|${c.sid}`));
  for (const c of missing) {
    const stop = (why: AddBlock) => blocked.set(c.id, why);
    if (!caps.add) { stop('format'); continue; }
    const t = c.tpId ? tps.get(c.tpId) : undefined;
    const sat = t && satOf.get(t.satId);
    const to = t && sat ? closest(tv.transponders.filter((x) => x.satId === sat), t) : undefined;
    if (!to) { stop('tp'); continue; }
    if (!c.sid || (caps.add.pids && !(c.kind === 'tv' ? c.vpid : c.apid)) || used.has(`${to.id}|${c.sid}`)) { stop('data'); continue; }
    const same = (onTp.get(to.id) ?? []).filter((x) => x.kind === c.kind);
    const donor = same.find((x) => x.codec === c.codec && x.scrambled === c.scrambled) ?? same.find((x) => x.codec === c.codec) ?? same[0];
    if (!donor) { stop('donor'); continue; }
    used.add(`${to.id}|${c.sid}`);
    donors.set(c.id, donor);
  }
  return { donors, blocked };
}
