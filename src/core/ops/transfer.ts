import type { Channel, ChannelDb } from '../schema';
import { classify, isForeign } from './classify';
import { diffDbs } from './merge';
import { placeByCategory } from './place';

/**
 * ينقل ترتيبي إلى ملف أحدث بدل إضافة الجديد إلى ملفي.
 * مناسب للشاشات: ملفها لا يقبل قنوات من خارجه، فيكون الملف المُصدَّر بعد البحث هو الأساس.
 */
export function transferOrder(mine: ChannelDb, latest: ChannelDb, opts: { keepNew: Set<string>; place: 'end' | 'category'; rename: boolean; favs: number; mark?: (name: string) => string }): { db: ChannelDb; newIds: Set<string>; matched: number } {
  const { pairs, newChannels } = diffDbs(mine, latest);
  const mineOf = new Map(pairs.map((p) => [p.latest.id, p.mine]));
  const rank = new Map(mine.channels.map((c, i) => [c.id, i]));
  const mask = (1 << opts.favs) - 1;
  const known = latest.channels.filter((c) => mineOf.has(c.id)).sort((a, b) => rank.get(mineOf.get(a.id)!.id)! - rank.get(mineOf.get(b.id)!.id)!)
    .map((c): Channel => { const m = mineOf.get(c.id)!; return { ...c, name: opts.rename && m.name.trim() ? m.name : c.name, lock: m.lock, skip: m.skip, favs: m.favs & mask }; });
  const fresh = newChannels.filter((c) => opts.keepNew.has(c.id)).map((c) => (opts.mark ? { ...c, name: opts.mark(c.name) } : c));
  const satPos = new Map(latest.satellites.map((s) => [s.id, s.position]));
  const tp = new Map(latest.transponders.map((t) => [t.id, satPos.get(t.satId)]));
  const catOf = (c: Channel) => classify(c, isForeign(c.tpId ? tp.get(c.tpId) : undefined));
  const list = (kind: Channel['kind']) => {
    const a = known.filter((c) => c.kind === kind), b = fresh.filter((c) => c.kind === kind);
    if (opts.place === 'end') return [...a, ...b];
    return placeByCategory(a, b, catOf);
  };
  return { db: { ...latest, channels: [...list('tv'), ...list('radio')] }, newIds: new Set(fresh.map((c) => c.id)), matched: known.length };
}
