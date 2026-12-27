import { indexDb, type Channel, type ChannelDb, type Transponder } from '../schema';
import { classify, isForeign, normName } from './classify';
import { placeByCategory } from './place';
import { applyMerge, diffDbs, type Diff } from './merge';

/**
 * مقارنة ملفين جنبًا إلى جنب: «الأصلي» و«الجديد».
 * كل صف يحمل حالة واحدة، والصف المحدد يعني:
 * جديد أو ناقص: يوجد في المدمج. تغيّر: يأخذ المدمج قيمة الجديد.
 */
export type RowState = 'new' | 'gone' | 'moved' | 'changed' | 'same';
export interface ChannelRow { id: string; state: RowState; mine?: Channel; latest?: Channel }
export interface TpRow { id: string; state: RowState; mine?: Transponder; latest?: Transponder }
export interface Pair {
  diff: Diff;
  channels: ChannelRow[];
  tps: TpRow[];
  /** قنوات في الأصلي خارج نطاق المقارنة وليست في الجديد: أقمار أخرى */
  elsewhere: Channel[];
}
const ORDER: RowState[] = ['new', 'gone', 'moved', 'changed', 'same'];
const byState = <T extends { state: RowState }>(rows: T[]) => ORDER.flatMap((s) => rows.filter((r) => r.state === s));
/** فروق طفيفة في معدل الترميز (27500 و27502) لا تعني تغييرًا */
const SR_TOL = 50;

/** تردد في الأصلي قد يقابله ترددان متلاصقان في الجديد: صف واحد بالأقرب */
function uniqueTps(pairs: Diff['tpPairs']) {
  const gap = (p: Diff['tpPairs'][number]) => Math.abs(p.mine.freq - p.latest.freq) * 1e6 + Math.abs(p.mine.sr - p.latest.sr);
  const best = new Map<string, Diff['tpPairs'][number]>();
  for (const p of pairs) { const b = best.get(p.mine.id); if (!b || gap(p) < gap(b)) best.set(p.mine.id, p); }
  return [...best.values()];
}

export function comparePair(mine: ChannelDb, latest: ChannelDb, only: Set<string> | null): Pair {
  const diff = diffDbs(mine, latest, only);
  const moved = new Set(diff.moved.map((m) => m.mine.id));
  const channels: ChannelRow[] = [
    ...diff.newChannels.map((c): ChannelRow => ({ id: `n${c.id}`, state: 'new', latest: c })),
    ...diff.missing.map((c): ChannelRow => ({ id: `m${c.id}`, state: 'gone', mine: c })),
    ...diff.pairs.map((p): ChannelRow => ({ id: `p${p.latest.id}`, state: moved.has(p.mine.id) ? 'moved' : normName(p.mine.name) !== normName(p.latest.name) ? 'changed' : 'same', mine: p.mine, latest: p.latest })),
  ];
  const tps: TpRow[] = [
    ...diff.newTransponders.map((t): TpRow => ({ id: `n${t.id}`, state: 'new', latest: t })),
    ...diff.goneTransponders.map((t): TpRow => ({ id: `m${t.id}`, state: 'gone', mine: t })),
    ...uniqueTps(diff.tpPairs).map((p): TpRow => ({ id: `p${p.mine.id}`, state: Math.abs(p.mine.sr - p.latest.sr) > SR_TOL ? 'changed' : 'same', mine: p.mine, latest: p.latest })),
  ];
  const all = only ? diffDbs(mine, latest) : diff;
  const listed = new Set(diff.missing.map((c) => c.id));
  return { diff, channels: byState(channels), tps: byState(tps), elsewhere: [...all.missing, ...all.elsewhere].filter((c) => !listed.has(c.id)) };
}

/** order: قنوات الجديد كما هي، بترتيب الأصلي. orderadd: ومعها ما ينقصها من الأصلي */
export type MergeMode = 'add' | 'sync' | 'retune' | 'base' | 'order' | 'orderadd';
/** الصفوف المحددة لكل طريقة دمج جاهزة */
export function presetFor(pair: Pair, mode: MergeMode): Set<string> {
  const on: Record<RowState, boolean> = { new: mode !== 'retune', gone: mode !== 'sync' && mode !== 'order', moved: true, changed: mode === 'base' || mode === 'order' || mode === 'orderadd', same: false };
  return new Set([
    ...pair.channels.filter((r) => on[r.state]).map((r) => r.id),
    ...pair.tps.filter((r) => on[r.state] || r.state === 'changed').map((r) => r.id),
  ]);
}

/** تحديد تردد جديد أو ناقص يشمل قنواته، وإلغاؤه كذلك. */
export function toggleRows(pair: Pair, take: Set<string>, ids: string[], on: boolean): Set<string> {
  const next = new Set(take);
  const tps = new Set<string>();
  for (const id of ids) { if (on) next.add(id); else next.delete(id); }
  const picked = new Set(ids);
  for (const r of pair.tps) if (picked.has(r.id) && (r.state === 'new' || r.state === 'gone')) tps.add((r.mine ?? r.latest)!.id);
  if (tps.size) for (const r of pair.channels) if ((r.state === 'new' || r.state === 'gone') && tps.has((r.mine ?? r.latest)!.tpId ?? '')) { if (on) next.add(r.id); else next.delete(r.id); }
  return next;
}

/** يضع على كل قناة في الناتج حالتها في المقارنة. ‎`idOf`‎: معرّف قناة الصف داخل الناتج. */
export function markStates(channels: Channel[], pair: Pair, mine: ChannelDb, latest: ChannelDb, idOf: (r: ChannelRow) => string | undefined): Channel[] {
  const a = tpTextOf(mine), b = tpTextOf(latest);
  const marks = new Map<string, Channel['diff']>();
  for (const r of pair.channels) {
    const id = idOf(r);
    if (!id || r.state === 'same') continue;
    const note = r.state === 'moved' ? `الأصلي ${a(r.mine!.tpId)}، الجديد ${b(r.latest!.tpId)}` : r.state === 'changed' ? `الأصلي «${r.mine!.name.trim()}»، الجديد «${r.latest!.name.trim()}»` : undefined;
    marks.set(id, { state: r.state, note });
  }
  return channels.map((c) => (marks.has(c.id) || c.diff ? { ...c, diff: marks.get(c.id) } : c));
}

export interface PairMergeOptions {
  /** الملف الذي يحدد القنوات والمفضلات، والترتيب ما لم يُطلب غيره */
  base: 'mine' | 'latest';
  /** مع أساس «الجديد»: رتّب قنواته مثل الأصلي */
  likeMine?: boolean;
  /** مع likeMine: انقل المفضلة والقفل والتخطي من الأصلي */
  flags?: boolean;
  place: 'end' | 'category';
  /** رمز يضاف لأسماء القنوات الجديدة */
  mark?: (name: string) => string;
  /** مع أساس «الجديد»: أضف قنوات الأصلي على الأقمار الأخرى */
  elsewhere?: boolean;
}
export interface PairMergeResult { db: ChannelDb; addedIds: Set<string>; counts: { added: number; removed: number; retuned: number; renamed: number } }

export function mergePair(mine: ChannelDb, latest: ChannelDb, pair: Pair, take: Set<string>, o: PairMergeOptions): PairMergeResult {
  const { diff } = pair;
  const flip = o.base === 'latest';
  const [base, other] = flip ? [latest, mine] : [mine, latest];
  const rows = (s: RowState, on: boolean) => pair.channels.filter((r) => r.state === s && take.has(r.id) === on);
  const tpRows = (s: RowState, on: boolean) => pair.tps.filter((r) => r.state === s && take.has(r.id) === on);
  const ids = (list: ({ id: string } | undefined)[]) => new Set(list.map((x) => x!.id));

  const incoming = flip ? [...diff.missing, ...(o.elsewhere ? pair.elsewhere : [])] : diff.newChannels;
  const d: Diff = flip
    ? { ...diff, newChannels: incoming, newTransponders: diff.goneTransponders, moved: diff.moved.map((m) => ({ mine: m.latest, latest: m.mine, from: m.to, to: m.from })) }
    : diff;
  const channelIds = flip ? ids(rows('gone', true).map((r) => r.mine)) : ids(rows('new', true).map((r) => r.latest));
  if (flip && o.elsewhere) pair.elsewhere.forEach((c) => channelIds.add(c.id));
  const dropped = flip ? ids(rows('new', false).map((r) => r.latest)) : ids(rows('gone', false).map((r) => r.mine));
  const r = applyMerge(base, other, d, {
    channelIds,
    transponderIds: flip ? ids(tpRows('gone', true).map((x) => x.mine)) : ids(tpRows('new', true).map((x) => x.latest)),
    movedIds: flip ? ids(rows('moved', false).map((x) => x.latest)) : ids(rows('moved', true).map((x) => x.mine)),
    removeChannelIds: dropped, place: o.place, rename: flip ? undefined : o.mark,
  });

  // الاسم: يتبع الأساس إلا ما اختير غيره
  const names = new Map<string, string>();
  for (const x of rows('changed', !flip)) names.set((flip ? x.latest! : x.mine!).id, (flip ? x.mine! : x.latest!).name);
  if (flip && o.mark) for (const x of rows('new', true)) names.set(x.latest!.id, o.mark(x.latest!.name));
  let channels = names.size ? r.db.channels.map((c) => (names.has(c.id) ? { ...c, name: names.get(c.id)! } : c)) : r.db.channels;
  if (flip && o.likeMine) {
    // نظير كل قناة في الأصلي: المشتركة بالمطابقة، والمضافة منه بترتيب إضافتها
    const twin = new Map(diff.pairs.map((p) => [p.latest.id, p.mine]));
    const own = incoming.filter((c) => channelIds.has(c.id));
    [...r.addedIds].forEach((id, i) => twin.set(id, own[i]));
    channels = orderLike(mine, { ...r.db, channels }, twin, o.place, !!o.flags);
  }

  const used = new Set(channels.map((c) => c.tpId));
  const goneTps = flip ? ids(tpRows('new', false).map((x) => x.latest)) : ids(tpRows('gone', false).map((x) => x.mine));
  const rate = new Map(tpRows('changed', !flip).map((x) => (flip ? [x.latest!.id, x.mine!.sr] : [x.mine!.id, x.latest!.sr])));
  const transponders = r.db.transponders.filter((t) => !goneTps.has(t.id) || used.has(t.id)).map((t) => (rate.has(t.id) ? { ...t, sr: rate.get(t.id)! } : t));

  // القنوات المضافة أخذت معرّفات جديدة، بترتيب إضافتها
  const added = incoming.filter((c) => channelIds.has(c.id));
  const newIdOf = new Map([...r.addedIds].map((id, i) => [added[i].id, id]));
  channels = markStates(channels, pair, mine, latest, (x) => (flip ? x.latest?.id ?? newIdOf.get(x.mine!.id) : x.mine?.id ?? newIdOf.get(x.latest!.id)));

  const after = new Set(channels.map((c) => c.id));
  return {
    db: { ...r.db, transponders, channels }, addedIds: flip ? new Set(rows('new', true).map((x) => x.latest!.id)) : r.addedIds,
    counts: { added: r.addedIds.size, removed: base.channels.filter((c) => !after.has(c.id)).length, retuned: rows('moved', !flip).length, renamed: rows('changed', !flip).length },
  };
}

/** القنوات التي لها نظير تأخذ مكانه، والباقي في النهاية أو بجوار فئته. */
function orderLike(mine: ChannelDb, db: ChannelDb, twin: Map<string, Channel>, place: 'end' | 'category', flags: boolean): Channel[] {
  const rank = new Map(mine.channels.map((c, i) => [c.id, i]));
  const pos = new Map(db.satellites.map((s) => [s.id, s.position]));
  const tp = new Map(db.transponders.map((t) => [t.id, pos.get(t.satId)]));
  // الجديد يكرر القناة أحيانًا: نسخة واحدة تأخذ المكان، والأولى بالاسم نفسه، حتى لا يتزحزح ترقيم ما بعدها
  const holder = new Map<string, Channel>();
  for (const c of db.channels) {
    const m = twin.get(c.id);
    if (m && (!holder.has(m.id) || (normName(holder.get(m.id)!.name) !== normName(m.name) && normName(c.name) === normName(m.name)))) holder.set(m.id, c);
  }
  const at = (c: Channel) => { const m = twin.get(c.id); return m && holder.get(m.id) === c ? rank.get(m.id) : undefined; };
  return (['tv', 'radio'] as const).flatMap((kind) => {
    const list = db.channels.filter((c) => c.kind === kind);
    const known = list.filter((c) => at(c) !== undefined).sort((a, b) => at(a)! - at(b)!)
      .map((c) => { const m = twin.get(c.id)!; return flags ? { ...c, favs: m.favs, lock: m.lock, skip: m.skip } : c; });
    const rest = list.filter((c) => at(c) === undefined);
    return place === 'category' ? placeByCategory(known, rest, (c) => classify(c, isForeign(c.tpId ? tp.get(c.tpId) : undefined))) : [...known, ...rest];
  });
}

/** نص التردد لعرضه بجوار القناة */
export function tpTextOf(db: ChannelDb) {
  const ix = indexDb(db);
  return (id: string | null | undefined) => { const t = id ? ix.tp.get(id) : undefined; return t ? `${t.freq} ${t.pol}` : ''; };
}
