import type { Channel } from '../schema';

/** يضع كل قناة جديدة بعد آخر قناة من فئتها، أو في النهاية إن لم توجد فئتها. */
export function placeByCategory(list: Channel[], added: Channel[], catOf: (c: Channel) => string): Channel[] {
  const last = new Map<string, number>();
  list.forEach((c, i) => last.set(catOf(c), i));
  const after = new Map<number, Channel[]>();
  const tail: Channel[] = [];
  for (const c of added) { const i = last.get(catOf(c)); if (i === undefined) tail.push(c); else after.set(i, [...(after.get(i) ?? []), c]); }
  return [...list.flatMap((c, i) => [c, ...(after.get(i) ?? [])]), ...tail];
}
