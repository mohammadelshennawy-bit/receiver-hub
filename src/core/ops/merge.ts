import { followRaw } from '../binary/siblings';
import { hasPid, indexDb, newId, type Channel, type ChannelDb, type Satellite, type Transponder } from '../schema';
import { bareName, classify, isForeign } from './classify';
import { commonOf } from './satellites';
import { placeByCategory } from './place';

/** المقارنة: «قائمتي» هي الأصل الذي لا يُعاد ترتيبه، و«الأحدث» مصدر الإضافات. */
export interface Diff {
  /** بماذا تطابقت القنوات: التردد مع رقم الخدمة، أو الاسم، أو بيانات البث */
  how: { tp: number; name: number; service: number };
  newTransponders: Transponder[];
  newChannels: Channel[];
  /** القناة نفسها انتقلت إلى تردد آخر */
  moved: { mine: Channel; latest: Channel; from: Transponder; to: Transponder }[];
  /** في قائمتي وليست في الأحدث */
  missing: Channel[];
  /** تردداتي التي لم تعد في الأحدث: مقترح حذفها */
  goneTransponders: Transponder[];
  /** كل قناة مشتركة بين الملفين، ثابتة أو منتقلة */
  pairs: { mine: Channel; latest: Channel }[];
  same: number;
  /** الترددات الموجودة في الملفين */
  tpPairs: { mine: Transponder; latest: Transponder }[];
  /** قنواتي على أقمار لا يذكرها الملف الآخر أو خارج نطاق المقارنة */
  elsewhere: Channel[];
}

const FREQ_TOL = 2;
const sameTp = (a: Transponder, b: Transponder) => a.pol === b.pol && Math.abs(a.freq - b.freq) <= FREQ_TOL;
/** الملفات تكرر التردد أحيانًا بفارق 1MHz: الأقرب أولًا */
export const closest = (list: Transponder[], t: Transponder) => list.filter((x) => sameTp(x, t)).sort((a, b) => Math.abs(a.freq - t.freq) - Math.abs(b.freq - t.freq) || Math.abs(a.sr - t.sr) - Math.abs(b.sr - t.sr))[0] as Transponder | undefined;
/** هوية القناة في البث: رقم الخدمة مع الشبكة، أو مع مسارات الصوت والصورة */
const SERVICE_KEYS: ((c: Channel) => string)[] = [
  (c) => (c.sid && c.tsid && c.onid ? `${c.sid}|${c.tsid}|${c.onid}` : ''),
  (c) => (c.sid && hasPid(c.vpid || c.apid) && hasPid(c.apid) ? `${c.sid}|${c.vpid}|${c.apid}` : ''),
];

export function matchSatellites(mine: ChannelDb, latest: ChannelDb): Map<string, string> {
  const m = new Map<string, string>();
  for (const s of latest.satellites) {
    const hit = mine.satellites.find((x) => Math.abs(x.position - s.position) <= 0.5 && x.position !== 0) ?? mine.satellites.find((x) => x.name.trim().toLowerCase() === s.name.trim().toLowerCase())
      // ملفات بعض الشاشات تذكر اسم القمر دون موقعه
      ?? mine.satellites.find((x) => (!x.position || !s.position) && !!commonOf(x) && commonOf(x) === commonOf(s));
    if (hit) m.set(s.id, hit.id);
  }
  // ملف لا يذكر موقع القمر ولا اسمًا معروفًا له (Sony وبعض ملفات Samsung): يُعرف القمر من تردداته
  const unknown = (s: Satellite) => !s.position && !commonOf(s);
  const of = (db: ChannelDb, id: string) => db.transponders.filter((t) => t.satId === id);
  const used = new Set(m.values());
  const options = latest.satellites.filter((s) => !m.has(s.id)).flatMap((s) => mine.satellites.filter((x) => !used.has(x.id) && (unknown(s) || unknown(x))).map((x) => {
    const [a, b] = [of(latest, s.id), of(mine, x.id)];
    return { s, x, n: a.filter((t) => b.some((y) => sameTp(t, y))).length, least: Math.min(a.length, b.length) };
  })).filter((o) => o.n >= 3 && o.n >= o.least / 2).sort((a, b) => b.n - a.n);
  for (const o of options) if (!m.has(o.s.id) && !used.has(o.x.id)) { m.set(o.s.id, o.x.id); used.add(o.x.id); }
  return m;
}

/** يُبقي ما لا يتكرر مفتاحه، فلا تُحسم قناة برقم مشترك بين قناتين */
function onlyOnce<T extends { c: Channel; sat: string }>(list: T[], key: (c: Channel) => string) {
  const m = new Map<string, T | null>();
  for (const x of list) { const k = key(x.c); if (k) { const id = `${x.sat}|${x.c.kind}|${k}`; m.set(id, m.has(id) ? null : x); } }
  return m;
}

/** ملفات لا تذكر الترددات (بعض شاشات Android): المقارنة بالاسم، ثم ببيانات البث. */
function diffByName(mine: ChannelDb, latest: ChannelDb): Diff {
  const key = (c: Channel) => `${c.kind}|${bareName(c.name) || c.name.trim()}`;
  const a = new Map(mine.channels.map((c) => [key(c), c]));
  const names = new Set(latest.channels.map(key));
  const twin = new Map(latest.channels.flatMap((c) => { const m = a.get(key(c)); return m ? [[c.id, m] as const] : []; }));
  const how = { tp: 0, name: twin.size, service: 0 };
  const rest = (list: Channel[]) => list.map((c) => ({ c, sat: '' }));
  const taken = new Set<string>();
  for (const k of SERVICE_KEYS) {
    const own = onlyOnce(rest(mine.channels.filter((c) => !names.has(key(c)) && !taken.has(c.id))), k);
    for (const [id, l] of onlyOnce(rest(latest.channels.filter((c) => !twin.has(c.id))), k)) { const m = own.get(id); if (l && m) { twin.set(l.c.id, m.c); taken.add(m.c.id); how.service++; } }
  }
  return { how, newTransponders: [], newChannels: latest.channels.filter((c) => !twin.has(c.id)), moved: [], missing: mine.channels.filter((c) => !names.has(key(c)) && !taken.has(c.id)), goneTransponders: [], pairs: latest.channels.flatMap((c) => { const m = twin.get(c.id); return m ? [{ mine: m, latest: c }] : []; }), same: twin.size, tpPairs: [], elsewhere: [] };
}
export const comparableByFreq = (db: ChannelDb) => db.channels.some((c) => c.tpId);

export function diffDbs(mine: ChannelDb, latest: ChannelDb, only?: Set<string> | null): Diff {
  if (!comparableByFreq(mine) || !comparableByFreq(latest)) return diffByName(mine, latest);
  const satOf = matchSatellites(mine, latest);
  const mi = indexDb(mine);
  const li = indexDb(latest);
  const inScope = (satId: string) => !only || only.has(satId);

  const mineTps = new Map<string, Transponder[]>();
  for (const t of mine.transponders) mineTps.set(t.satId, [...(mineTps.get(t.satId) ?? []), t]);
  const twin = new Map<string, Transponder>();
  const newTransponders: Transponder[] = [];
  for (const t of latest.transponders) {
    if (!inScope(t.satId)) continue;
    const hit = closest(mineTps.get(satOf.get(t.satId) ?? '') ?? [], t);
    if (hit) twin.set(t.id, hit); else newTransponders.push(t);
  }

  const byTpSid = new Map<string, Channel[]>();
  const byName = new Map<string, Channel[]>();
  const nameKey = (sat: string, c: Channel) => `${sat}|${c.kind}|${bareName(c.name)}`;
  for (const c of mine.channels) {
    const t = c.tpId ? mi.tp.get(c.tpId) : undefined;
    if (!t) continue;
    const sk = `${t.id}|${c.kind}|${c.sid}`;
    if (c.sid) byTpSid.set(sk, [...(byTpSid.get(sk) ?? []), c]);
    const k = nameKey(t.satId, c);
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }

  // المرحلة 1: التطابق التام أولًا، حتى لا تُحسب قناة ثابتة على أنها «انتقلت»
  const matched = new Set<string>();
  const left: { c: Channel; t: Transponder }[] = [];
  const pairs: Diff['pairs'] = [];
  let same = 0;
  for (const c of latest.channels) {
    const t = c.tpId ? li.tp.get(c.tpId) : undefined;
    if (!t || !inScope(t.satId)) continue;
    const tw = twin.get(t.id);
    // التردد مكرر أحيانًا في الملف نفسه بفارق 1MHz، وقناتي قد تكون على أي نسخة منه
    const near = !tw ? [] : [tw, ...(mineTps.get(tw.satId) ?? []).filter((x) => x !== tw && sameTp(x, t))];
    const hits = near.map((n) => byTpSid.get(`${n.id}|${c.kind}|${c.sid}`)).find(Boolean)
      ?? (tw ? byName.get(nameKey(tw.satId, c)) ?? [] : []).filter((x) => near.some((n) => n.id === x.tpId) && (!x.sid || !c.sid));
    if (hits.length) { hits.forEach((h) => matched.add(h.id)); pairs.push({ mine: hits[0], latest: c }); same++; } else left.push({ c, t });
  }

  // المرحلة 2: نفس القمر والاسم على تردد مختلف
  const unnamed: typeof left = [];
  const moved: Diff['moved'] = [];
  for (const { c, t } of left) {
    const sat = satOf.get(t.satId);
    const hit = sat && bareName(c.name) ? (byName.get(nameKey(sat, c)) ?? []).find((x) => !matched.has(x.id)) : undefined;
    const from = hit?.tpId ? mi.tp.get(hit.tpId) : undefined;
    if (hit && from) { matched.add(hit.id); moved.push({ mine: hit, latest: c, from, to: t }); pairs.push({ mine: hit, latest: c }); } else unnamed.push({ c, t });
  }

  const byNameCount = moved.length;
  // المرحلة 3: الاسم بلغة أخرى والتردد تغيّر. بيانات القناة تحسم بشرط ألا تتكرر في أي من الملفين
  const mineLeft = mine.channels.flatMap((c) => { const t = c.tpId ? mi.tp.get(c.tpId) : undefined; return t && !matched.has(c.id) ? [{ c, t, sat: t.satId }] : []; });
  const theirs = unnamed.flatMap((x) => { const sat = satOf.get(x.t.satId); return sat ? [{ ...x, sat }] : []; });
  const found = new Set<string>();
  for (const key of SERVICE_KEYS) {
    const a = onlyOnce(mineLeft, key);
    for (const [k, l] of onlyOnce(theirs, key)) {
      const m = a.get(k);
      if (!l || !m || matched.has(m.c.id) || found.has(l.c.id)) continue;
      matched.add(m.c.id); found.add(l.c.id);
      moved.push({ mine: m.c, latest: l.c, from: m.t, to: l.t }); pairs.push({ mine: m.c, latest: l.c });
    }
  }
  const newChannels = unnamed.filter((x) => !found.has(x.c.id)).map((x) => x.c);

  const covered = new Set([...satOf].filter(([l]) => inScope(l)).map(([, m]) => m));
  const missing = mine.channels.filter((c) => {
    const t = c.tpId ? mi.tp.get(c.tpId) : undefined;
    return t && covered.has(t.satId) && !matched.has(c.id);
  });
  const elsewhere = mine.channels.filter((c) => { const t = c.tpId ? mi.tp.get(c.tpId) : undefined; return t && !covered.has(t.satId); });
  const tpPairs = latest.transponders.flatMap((t) => { const m = twin.get(t.id); return m ? [{ mine: m, latest: t }] : []; });
  const twins = new Set([...twin.values()].map((t) => t.id));
  const goneTransponders = mine.transponders.filter((t) => covered.has(t.satId) && !twins.has(t.id) && !latest.transponders.some((x) => satOf.get(x.satId) === t.satId && sameTp(x, t)));
  return { how: { tp: same, name: byNameCount, service: moved.length - byNameCount }, newTransponders, newChannels, moved, missing, goneTransponders, pairs, same, tpPairs, elsewhere };
}

export interface MergeSelection {
  channelIds: Set<string>;
  transponderIds: Set<string>;
  /** معرّفات قنواتي التي أوافق على نقلها للتردد الجديد */
  movedIds: Set<string>;
  /** حذف من قائمتي. لا يُحذف شيء إلا ما اختاره المستخدم صراحة. */
  removeChannelIds?: Set<string>;
  /** حذف التردد يحذف قنواته التي لم تُنقل */
  removeTpIds?: Set<string>;
  place?: 'end' | 'category';
  /** تعديل اسم القناة المضافة، لوضع علامة تمييز */
  rename?: (name: string) => string;
}

/**
 * النقل أولًا، ثم الحذف، ثم الإضافة في المكان المطلوب. لا يغيّر ترتيب القنوات الحالية ولا مفضلاتها ولا أسماءها.
 */
export function applyMerge(mine: ChannelDb, latest: ChannelDb, diff: Diff, sel: MergeSelection): { db: ChannelDb; addedIds: Set<string> } {
  const satOf = matchSatellites(mine, latest);
  const li = indexDb(latest);
  const satellites: Satellite[] = [...mine.satellites];
  const transponders: Transponder[] = [...mine.transponders];
  const tpMap = new Map<string, string>();

  const ensureSat = (id: string) => {
    let m = satOf.get(id);
    if (!m) {
      const s = li.sat.get(id);
      if (!s) throw new Error('تردد في الملف الأحدث غير مرتبط بقمر.');
      m = newId('s');
      satellites.push({ ...s, id: m });
      satOf.set(id, m);
    }
    return m;
  };
  const ensureTp = (t: Transponder) => {
    let m = tpMap.get(t.id);
    if (!m) {
      const satId = ensureSat(t.satId);
      m = closest(transponders.filter((x) => x.satId === satId), t)?.id;
      if (!m) { m = newId('t'); transponders.push({ ...t, id: m, satId }); }
      tpMap.set(t.id, m);
    }
    return m;
  };

  diff.newTransponders.filter((t) => sel.transponderIds.has(t.id)).forEach(ensureTp);
  const moves = new Map(diff.moved.filter((m) => sel.movedIds.has(m.mine.id)).map((m) => [m.mine.id, m]));
  const channels = mine.channels.map((c) => {
    const m = moves.get(c.id);
    if (!m) return c;
    const l = m.latest;
    // السجل الخام يحمل ما لا يعرفه المخطط (الصوت الثاني ونوع الصوت)، فيتبع القناة إلى ترددها الجديد
    return { ...c, raw: followRaw(c.raw, l.raw), tpId: ensureTp(m.to), sid: l.sid || c.sid, tsid: l.tsid, onid: l.onid, vpid: l.vpid, apid: l.apid, pcr: l.pcr, pmt: l.pmt, codec: l.codec, scrambled: l.scrambled };
  });
  const goneTps = sel.removeTpIds ?? new Set<string>();
  const kept = channels.filter((c) => !sel.removeChannelIds?.has(c.id) && !(c.tpId && goneTps.has(c.tpId)));
  const added = diff.newChannels.filter((c) => sel.channelIds.has(c.id)).map((c) => ({
    ...c, name: sel.rename ? sel.rename(c.name) : c.name, id: newId('c'), favs: 0, lock: false, skip: false, ref: undefined, tpId: c.tpId ? ensureTp(li.tp.get(c.tpId)!) : null,
  }));
  const pos = new Map(satellites.map((s) => [s.id, s.position]));
  const tpSat = new Map(transponders.map((t) => [t.id, t.satId]));
  const catOf = (c: Channel) => { const p = c.tpId ? pos.get(tpSat.get(c.tpId) ?? '') : undefined; return classify(c, isForeign(p)); };
  const join = (kind: Channel['kind']) => {
    const a = kept.filter((c) => c.kind === kind), b = added.filter((c) => c.kind === kind);
    return sel.place === 'category' ? placeByCategory(a, b, catOf) : [...a, ...b];
  };
  const out = [...join('tv'), ...join('radio')];
  const used = new Set(out.map((c) => c.tpId));
  return { db: { ...mine, satellites, transponders: transponders.filter((t) => !goneTps.has(t.id) || used.has(t.id)), channels: out }, addedIds: new Set(added.map((c) => c.id)) };
}
