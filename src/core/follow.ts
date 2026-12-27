import { TV_BRANDS, type TvBrand } from '../data/tv';
import type { DeviceProfile } from '../profiles/device';
import { RECEIVER_BRANDS, type ReceiverBrand } from './brands';
import { normName } from './ops/classify';
import type { UpdateItem } from './updates';

/** ما يتابعه المستخدم. chosen = اختار بنفسه؛ وقبلها تُعرض الأجهزة الأساسية وكل الشاشات. */
export interface WatchRule { chipsets: string[]; brands: string[]; devices: string[]; tvs: string[]; chosen: boolean }
export const NO_WATCH: WatchRule = { chipsets: [], brands: [], devices: [], tvs: [], chosen: false };

/** exact: النص يذكر الموديل نفسه. near: نفس الماركة أو العائلة، وقد يخص موديلًا آخر. */
export type Match = 'exact' | 'near';
type Matchable = Pick<DeviceProfile, 'manufacturer' | 'model' | 'matchTerms' | 'relatedTerms'> & Partial<Pick<DeviceProfile, 'excludeTerms' | 'channelTerms'>>;

/** «s turbo» كلمة مستقلة: لا تُطابق «channels turbo». */
const hasTerm = (text: string, term: string) => {
  const w = term.toLowerCase();
  if (!/^[a-z][\s-]/.test(w)) return text.includes(w);
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) if (!/[a-z0-9]/.test(text[i - 1] ?? '')) return true;
  return false;
};
/** ملفات داكي بسجل مختلف عن العادي، فلا تُعد مشتركة. */
const OTHER_LAYOUT = /combo|كومبو|multi ?stream|مالتي ?ستريم|ملتي ?ستريم|dk[ -]?v\d/;

/** channels: النص عنوان ملف قنوات، فيُقبل أيضًا اسم المعالج المشترك. السوفت يلزمه اسم الموديل. */
export function matchesDevice(d: Matchable, text: string, channels = false): Match | null {
  const t = text.toLowerCase().replace(/_/g, ' ');
  const has = (terms: string[]) => terms.some((w) => hasTerm(t, w));
  if (has([...d.matchTerms, `${d.manufacturer} ${d.model}`])) {
    // ملف التعريف العام للمعالج لا يعني موديل ماركة أخرى بنفس المعالج
    const other = d.manufacturer === 'Sunplus' && RECEIVER_BRANDS.some((b) => b.re.test(t));
    return other || has(d.excludeTerms ?? []) ? 'near' : 'exact';
  }
  if (channels && has(d.channelTerms ?? [])) return OTHER_LAYOUT.test(t) ? 'near' : 'exact';
  return has(d.relatedTerms) ? 'near' : null;
}

export const itemText = (i: Pick<UpdateItem, 'title' | 'brand' | 'model' | 'chipset' | 'folder'>) => [i.title, i.brand, i.model, i.chipset, i.folder].filter(Boolean).join(' ');

/** الأجهزة الأساسية: أولويتها أقل من 50 في ملف التعريف. */
export const isMain = (d: DeviceProfile) => d.priority < 50;

export function matchesTv(b: Pick<TvBrand, 'name' | 'ar'>, text: string): boolean {
  const t = ` ${normName(text)} `;
  // الواو ملتصقة بالاسم العربي: «توشيبا وتورنيدو»
  return [b.name, b.ar].map(normName).some((w) => t.includes(` ${w} `) || t.includes(` و${w} `));
}

export interface Followed { devices: DeviceProfile[]; brands: ReceiverBrand[]; chipsets: string[]; tvs: TvBrand[]; chosen: boolean }

/** devices: كل الأجهزة، المدمجة والمخصصة. custom: معرّفات ما أضافه المستخدم، فهو يهمه حتى قبل أن يختار. */
export function resolveFollowed(w: WatchRule, devices: DeviceProfile[], custom: string[] = []): Followed {
  return {
    chosen: w.chosen,
    devices: devices.filter((d) => (w.chosen ? w.devices.includes(d.id) : isMain(d) || custom.includes(d.id))),
    brands: RECEIVER_BRANDS.filter((b) => w.brands.includes(b.name)),
    chipsets: w.chipsets,
    tvs: w.chosen ? TV_BRANDS.filter((b) => w.tvs.includes(b.name)) : TV_BRANDS,
  };
}

/** صلة ملف أو سوفت بما يتابعه المستخدم. متابعة ماركة أو معالج تعني كل موديلاتها، فهي exact. */
export function followMatch(f: Followed, e: { text: string; tv: boolean; chipset?: string; channels?: boolean }): Match | null {
  if (e.tv) return f.chosen ? (f.tvs.some((b) => matchesTv(b, e.text)) ? 'exact' : null) : 'exact';
  if (f.brands.some((b) => b.re.test(e.text)) || (e.chipset && f.chipsets.includes(e.chipset))) return 'exact';
  let best: Match | null = null;
  for (const d of f.devices) { const m = matchesDevice(d, e.text, e.channels); if (m === 'exact') return m; best ??= m; }
  return best;
}
export function followUpdate(f: Followed, i: UpdateItem): Match | null {
  const m = followMatch(f, { text: itemText(i), tv: i.kind === 'tv', chipset: i.chipset, channels: i.kind === 'channels' });
  // ملفات القنوات تصلح بين ماركات بنفس الصيغة، أما السوفت فلا: القريب منه نفس الماركة فقط
  if (m !== 'near' || i.kind === 'channels') return m;
  const brand = RECEIVER_BRANDS.find((b) => b.name === i.brand) ?? RECEIVER_BRANDS.find((b) => b.re.test(i.title));
  return !brand || f.devices.some((d) => brand.re.test(d.manufacturer)) ? m : null;
}
