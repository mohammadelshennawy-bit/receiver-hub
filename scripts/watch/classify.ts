import { RECEIVER_BRANDS } from '../../src/core/brands';
import { canonical } from '../../src/core/names';
import type { Compat, UpdateKind } from '../../src/core/updates';

export interface Classification { brand?: string; model?: string; chipset?: string; version?: string; flashMB?: number; kind: UpdateKind; confidence: number; notes?: string }

const BRANDS: [string, RegExp][] = [
  ...RECEIVER_BRANDS.map((b): [string, RegExp] => [b.name, b.re]),
  ['LG', /\blg\b|ال ?جي/i], ['Samsung', /samsung|سامسونج|سامسونغ/i], ['Sony', /\bsony\b|سوني/i], ['Toshiba', /toshiba|توشيبا|تورنيدو|tornado/i],
];
const MODELS: [string, string, RegExp][] = [
  ['Truman', 'TM-8K', /\btm[\s-]*8k\b/i], ['Truman', 'TM-1K', /\btm[\s-]*1k\b/i], ['Scope', 'S-Mini', /\bs[\s-]mini\b/i], ['Scope', 'S-EVO', /\bs[\s-]evo\b/i],
  ['Scope', 'G-King', /\bg-king\b/i], ['Scope', 'G-Candy', /\bg-candy\b/i], ['Scope', 'G-Infinity', /\bg-infinity\b/i],
  ['Truman', 'TM-iWatch', /i[\s-]?watch|[اآ]ي[\s-]?وات?ش/i],
  // «تيربو» وحدها موديل عند Starnet أيضًا، فلا تكفي دون سكوب
  ['Scope', 'S-Turbo Plus', /(?:(?<![a-z0-9])s[\s-]?turbo|(?:scope|سكوب).{0,12}(?:turbo|ت[يو]?ربو))[\s-]*(?:plus|\+|بل[سص])/i],
  ['Scope', 'S-Turbo', /(?<![a-z0-9])s[\s-]?turbo|(?:scope|سكوب).{0,12}(?:turbo|ت[يو]?ربو)/i],
  ['Fortec', '777 PLUS', /777\s*(plus|بلس)|hsp06tv1s4/i], ['', 'Sunplus HSP V2', /hsp[\s._-]*v2/i],
];
// بعض الملفات مرقّمة برقم ملتصق بالمعالج، مثل 51506HV
const CHIPSET = /(?<![0-9])[1-9]?(1506[\s_-]?(?:TV|HV|FV)|1506[TFGCA]?|1507[GL]?|1512|2507L?|2517(?:DA|D|L)?|2569D)(?![0-9a-z])/gi;
const HWID = /\bHSP0?6(TV|HV|FV|G)/i;
const ASK = /ممكن|محتاج|عايز|عاوز|مشكل[ةه]|ارجو|أرجو|برجاء|رجاء|مطلوب|مساعد[ةه]|سؤال|استفسار|طلب |حد عنده|فين |[؟?]/;
const NOT_FILE = /^\s*(سر|شرح|طريقة|كيفية|كيف|خطوات)\s|\.(docx?|txt|pdf|jpe?g|png|url)$/i;
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  يناير: 1, جانفي: 1, فبراير: 2, مارس: 3, ابريل: 4, أبريل: 4, افريل: 4, مايو: 5, ماي: 5, يونيو: 6, جوان: 6, يوليو: 7, جويلية: 7, اغسطس: 8, أغسطس: 8, اوت: 8, سبتمبر: 9, اكتوبر: 10, أكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};
const pad = (n: number) => String(n).padStart(2, '0');
const date = (y: number, m: number, d?: number) => (y >= 2015 && y <= 2099 && m >= 1 && m <= 12 && (d === undefined || (d >= 1 && d <= 31)) ? `${y}-${pad(m)}${d ? `-${pad(d)}` : ''}` : undefined);

/** يستخرج رقم الإصدار، أو التاريخ المكتوب في العنوان إن كان الملف يُصدر بالتاريخ. */
export function findVersion(raw: string): string | undefined {
  const t = raw.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660));
  const v = /\bv(?:er(?:sion)?)?[\s._]*(\d+(?:\.\d+)+|\d{2,4}(?!\d))/i.exec(t) ?? /(?:اصدار|إصدار|الاصدار|الإصدار)\s*(\d+(?:[.\s]\d+)*)/.exec(t);
  // تواريخ أسماء الملفات: 20260825 أو 22092026
  const solidY = /(?<!\d)(20[12]\d)(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/.exec(t);
  const solidD = /(?<!\d)([0-2]\d|3[01])(0[1-9]|1[0-2])(20[12]\d)(?!\d)/.exec(t);
  const ymd = /(?<!\d)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(t);
  // التواريخ العربية: يوم/شهر/سنة
  const dmy = /(?<!\d)(\d{1,2})[-/._ ](\d{1,2})[-/._ ](20\d\d)(?!\d)/.exec(t);
  const word = new RegExp(`(?:(?<!\\d)(\\d{1,2})[\\s_-]*)?(${Object.keys(MONTHS).join('|')})[a-z]*[\\s_-]*(20\\d\\d)`, 'i').exec(t);
  const d = (ymd && date(+ymd[1], +ymd[2], +ymd[3])) ?? (dmy && date(+dmy[3], +dmy[2], +dmy[1])) ?? (word && date(+word[3], MONTHS[word[2].toLowerCase()], word[1] ? +word[1] : undefined))
    ?? (solidY && date(+solidY[1], +solidY[2], +solidY[3])) ?? (solidD && date(+solidD[3], +solidD[2], +solidD[1]));
  return d || v?.[1].trim() || undefined;
}

/** hint: ما نعرفه من القسم أو المجلد الذي جاء منه العنوان. النص نفسه له الأولوية. */
export function classifyTitle(raw: string, hint: { context?: string; kind?: UpdateKind; brand?: string } = {}): Classification {
  const title = raw.replace(/_/g, ' ');
  const chipsIn = (s: string) => [...new Set([...s.matchAll(CHIPSET)].map((m) => m[1].toUpperCase().replace(/[\s-]/g, '')))];
  const context = (hint.context ?? '').replace(/_/g, ' ');
  const hw = HWID.exec(`${title} ${context}`);
  let chips = chipsIn(title);
  if (!chips.length) chips = chipsIn(context).slice(0, 1);
  if (!chips.length && hw) chips = [`1506${hw[1].toUpperCase()}`];
  const said = ` ${canonical(title)} `;
  const named = (BRANDS.find(([, re]) => re.test(title)) ?? BRANDS.find(([b]) => said.includes(` ${canonical(b)} `)))?.[0];
  // موديل ماركة أخرى لا يُنسب إلى الماركة المذكورة في العنوان
  const model = MODELS.find(([b, , re]) => (!b || !named || b === named) && re.test(title));
  const brand = named ?? (model?.[0] || hint.brand || BRANDS.find(([, re]) => re.test(context))?.[0]);
  const tv = /شاش[ةه]|شاشات|\bTLL\b|\bscm\b/i.test(title);
  const channels = /ملفات? ?(ال)?قنوات|قنوات|channel|settings/i.test(title);
  const dump = /فلاش[ةه]|full ?flash|\bdump\b|rom_/i.test(title);
  const firmware = /سوفت|سوفتوير|firmware|software|تحديث (جهاز|رسيفر|ريسيفر)|تحويل/i.test(title);
  const kind: UpdateKind = dump && hint.kind !== 'channels' ? 'flash-dump' : tv && channels ? 'tv' : channels ? 'channels' : firmware ? 'firmware' : hint.kind ?? 'unknown';
  // رقم البوردة ينتهي بنسختها، وهي ليست إصدار السوفت
  const version = findVersion(title.replace(/بوردة.*$/, ''));
  const flash = /(?<![\d.])(4|8|16)M(?:B)?(?![a-z0-9])/i.exec(title);
  const confidence = Math.min(1, (kind !== 'unknown' ? 0.35 : 0) + (chips.length ? 0.2 : 0) + (brand ? 0.15 : 0) + (model ? 0.2 : 0) + (version ? 0.1 : 0));
  return {
    brand, model: model?.[1], chipset: chips[0], version, flashMB: flash ? Number(flash[1]) : undefined, kind, confidence: Math.round(confidence * 100) / 100,
    notes: chips.length > 1 ? `يذكر العنوان معالجات متعددة: ${chips.join('، ')}.` : undefined,
  };
}

/** هل العنوان يخص الريسيفرات أصلًا؟ */
export const isRelevant = (title: string, c: Classification, trustedSection = false) =>
  !ASK.test(title) && !NOT_FILE.test(title) && !!(trustedSection || c.chipset || c.model || /sun ?plus|صن ?بل[اا]?ص|رسيفر|ريسيفر|receiver/i.test(title) || (c.brand && c.kind !== 'unknown')) && c.kind !== 'unknown';

/**
 * حالة التوافق قرار بالقواعد فقط ولا تُترك للنموذج اللغوي.
 * «موثق» تعني أن المصدر هو الشركة المصنعة والجهاز محدد؛ أي سوفت أو فلاشة من مصدر عام تحمل تحذيرًا.
 */
export function compatOf(c: Pick<Classification, 'kind' | 'brand' | 'model' | 'confidence'>, trust: 'official' | 'community'): Compat {
  if (c.kind === 'flash-dump') return 'flash-warning';
  if (trust === 'official' && c.brand && c.model && c.confidence >= 0.7) return 'verified';
  return c.kind === 'firmware' ? 'flash-warning' : 'review';
}
