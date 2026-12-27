import type { Channel, ChannelDb } from '../schema';
import { qualityOf } from '../schema';
import { classify, normName, type Category } from './classify';

export interface OrderTemplate { id: string; label: string; description: string; order: Category[] }

const tail: Category[] = ['documentary', 'gulf', 'music', 'general', 'foreign'];
export const ORDER_TEMPLATES: OrderTemplate[] = [
  { id: 'egypt-home', label: 'البيت المصري', description: 'الدينية ثم المصرية ثم الدراما والأفلام', order: ['religious', 'egyptian', 'drama', 'series', 'movies', 'sports', 'kids', 'news', ...tail] },
  { id: 'sports-first', label: 'الرياضة أولًا', description: 'للمقاهي ومتابعي المباريات', order: ['sports', 'egyptian', 'news', 'movies', 'drama', 'series', 'religious', 'kids', ...tail] },
  { id: 'kids-first', label: 'الأطفال أولًا', description: 'لجهاز غرفة الأطفال', order: ['kids', 'religious', 'egyptian', 'series', 'drama', 'movies', 'sports', 'news', ...tail] },
  { id: 'news-first', label: 'الأخبار أولًا', description: 'للمكاتب وأماكن الانتظار', order: ['news', 'egyptian', 'religious', 'documentary', 'sports', 'drama', 'series', 'movies', 'kids', 'gulf', 'music', 'general', 'foreign'] },
];

/** أشهر القنوات تتصدر فئتها بهذا الترتيب، والباقي يحتفظ بترتيبه الأصلي. */
const LEADERS = ['قران', 'quran', 'السنه', 'sunna', 'cbc', 'on', 'dmc', 'al nahar', 'nahar', 'النهار', 'al hayah', 'الحياه', 'mbc masr', 'sada elbalad', 'صدي البلد', 'ontime', 'on time', 'mbc drama', 'mbc 2', 'al jazeera', 'الجزيره'];
const leaderRank = (n: string) => { const i = LEADERS.findIndex((l) => ` ${n} `.includes(` ${l} `)); return i < 0 ? LEADERS.length : i; };

/** ترتيب ثابت (stable): لا يغيّر ترتيب القنوات داخل الفئة إلا للقنوات المتصدرة وHD قبل SD لنفس الاسم. */
export function smartOrder(db: ChannelDb, template: OrderTemplate, opts: { scope?: Set<string>; hdFirst?: boolean } = {}): Channel[] {
  const tp = new Map(db.transponders.map((t) => [t.id, t.satId]));
  const arabSat = new Map(db.satellites.map((s) => [s.id, (s.position <= -5 && s.position >= -9) || (s.position >= 25 && s.position <= 26.5)]));
  const rank = new Map(template.order.map((c, i) => [c, i]));
  const keyed = db.channels.map((c, i) => {
    const sat = c.tpId ? tp.get(c.tpId) : undefined;
    const n = normName(`${c.name} ${c.nameEn ?? ''}`);
    return {
      c, i, cat: rank.get(classify(c, sat !== undefined && arabSat.get(sat) === false)) ?? 99, lead: leaderRank(n),
      q: opts.hdFirst === false || qualityOf(c) !== 'SD' ? 0 : 1,
    };
  });
  const cmp = (a: (typeof keyed)[0], b: (typeof keyed)[0]) => a.cat - b.cat || a.lead - b.lead || (a.lead < LEADERS.length ? a.q - b.q : 0) || a.i - b.i;
  if (!opts.scope) {
    const pick = (k: Channel['kind']) => keyed.filter((x) => x.c.kind === k).sort(cmp).map((x) => x.c);
    return [...pick('tv'), ...pick('radio')];
  }
  // نطاق محدد: تُرتَّب القنوات المختارة داخل مواضعها الحالية فقط
  const out = [...db.channels];
  for (const kind of ['tv', 'radio'] as const) {
    const chosen = keyed.filter((x) => x.c.kind === kind && opts.scope!.has(x.c.id));
    const slots = chosen.map((x) => x.i);
    chosen.slice().sort(cmp).forEach((x, k) => { out[slots[k]] = x.c; });
  }
  return out;
}

/** نقل مجموعة قنوات لتبدأ من الرقم المطلوب داخل قائمتها (تلفزيون أو راديو). number يبدأ من 1. */
export function moveToNumber(channels: Channel[], ids: Set<string>, number: number): Channel[] {
  const kinds = new Set(channels.filter((c) => ids.has(c.id)).map((c) => c.kind));
  const lists = { tv: channels.filter((c) => c.kind === 'tv'), radio: channels.filter((c) => c.kind === 'radio') };
  for (const k of kinds) {
    const moving = lists[k].filter((c) => ids.has(c.id));
    const rest = lists[k].filter((c) => !ids.has(c.id));
    const at = Math.max(0, Math.min(rest.length, Math.trunc(number) - 1));
    lists[k] = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  }
  return [...lists.tv, ...lists.radio];
}

/**
 * خطوة واحدة لأعلى أو لأسفل للقنوات المحددة، مع بقاء المتجاورة معًا.
 * ‎`shown`‎: القنوات المعروضة بترتيبها؛ مع فلتر مفعّل تتخطى القناة جارتها الظاهرة. يعيد المصفوفة نفسها إن بلغت الطرف.
 */
export function moveStep(channels: Channel[], ids: Set<string>, up: boolean, shown: Channel[] = channels): Channel[] {
  let out = channels;
  for (const kind of ['tv', 'radio'] as const) {
    const list = shown.filter((c) => c.kind === kind);
    if (!up) list.reverse();
    for (let i = 1; i < list.length; i++) {
      if (!ids.has(list[i].id) || ids.has(list[i - 1].id)) continue;
      const [c, near] = [list[i], list[i - 1]];
      if (out === channels) out = [...channels];
      out.splice(out.indexOf(c), 1);
      out.splice(out.indexOf(near) + (up ? 0 : 1), 0, c);
      list[i] = near; list[i - 1] = c;
    }
  }
  return out;
}

/** إسقاط بالسحب: يضع المجموعة قبل القناة beforeId (أو في النهاية عند null). */
export function moveBefore(channels: Channel[], ids: Set<string>, beforeId: string | null): Channel[] {
  if (beforeId && ids.has(beforeId)) {
    // الإسقاط داخل المجموعة نفسها: نأخذ أول قناة بعدها خارج المجموعة
    const start = channels.findIndex((c) => c.id === beforeId);
    beforeId = channels.slice(start).find((c) => !ids.has(c.id))?.id ?? null;
  }
  const moving = channels.filter((c) => ids.has(c.id));
  const rest = channels.filter((c) => !ids.has(c.id));
  const at = beforeId ? rest.findIndex((c) => c.id === beforeId) : rest.length;
  const out = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  return [...out.filter((c) => c.kind === 'tv'), ...out.filter((c) => c.kind === 'radio')];
}
