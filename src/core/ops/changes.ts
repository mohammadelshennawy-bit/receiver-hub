import { indexDb, type Channel, type ChannelDb } from '../schema';

/** ملخص الفروق بين القائمة عند الاستيراد وحالتها الحالية، للمعاينة قبل التصدير. */
export interface ChangeSummary {
  renamed: { before: string; after: string }[];
  added: Channel[];
  removed: Channel[];
  retuned: { name: string; before: string; after: string }[];
  flags: number;
  /** قنوات تغيّر ترتيبها بالنسبة لجاراتها */
  reordered: number;
}

export function summarizeChanges(before: ChannelDb, after: ChannelDb): ChangeSummary {
  const old = new Map(before.channels.map((c) => [c.id, c]));
  const now = new Set(after.channels.map((c) => c.id));
  const bi = indexDb(before);
  const ai = indexDb(after);
  const tpText = (ix: typeof bi, c: Channel) => { const t = c.tpId ? ix.tp.get(c.tpId) : undefined; return t ? `${t.freq} ${t.pol} ${t.sr}` : '—'; };
  const s: ChangeSummary = { renamed: [], added: [], removed: before.channels.filter((c) => !now.has(c.id)), retuned: [], flags: 0, reordered: 0 };
  for (const c of after.channels) {
    const o = old.get(c.id);
    if (!o) { s.added.push(c); continue; }
    if (o.name !== c.name) s.renamed.push({ before: o.name, after: c.name });
    const [a, b] = [tpText(bi, o), tpText(ai, c)];
    if (a !== b) s.retuned.push({ name: c.name, before: a, after: b });
    if (o.favs !== c.favs || o.lock !== c.lock || o.skip !== c.skip) s.flags++;
  }
  // عدد القنوات خارج أطول تسلسل محافظ على الترتيب = أقل عدد نقلات فعلي
  const pos = new Map(before.channels.map((c, i) => [c.id, i]));
  const seq = after.channels.flatMap((c) => (pos.has(c.id) ? [pos.get(c.id)!] : []));
  const tails: number[] = [];
  for (const v of seq) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < v) lo = m + 1; else hi = m; }
    tails[lo] = v;
  }
  s.reordered = seq.length - tails.length;
  return s;
}
