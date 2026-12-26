import type { Channel } from '../schema';

export const CATEGORIES = {
  religious: 'القرآن الكريم والدينية', egyptian: 'المصرية والعامة', drama: 'الدراما', series: 'المسلسلات', movies: 'الأفلام',
  sports: 'الرياضة', kids: 'الأطفال', news: 'الأخبار', documentary: 'الوثائقية', gulf: 'الخليجية',
  music: 'الموسيقى', general: 'عامة أخرى', foreign: 'الأجنبية',
} as const;
export type Category = keyof typeof CATEGORIES;

/** توحيد الاسم للمقارنة: تشكيل، همزات، تاء مربوطة، لاحقات الجودة. */
export function normName(s: string): string {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
}
export const bareName = (s: string) => normName(s).replace(/\b(hd|sd|fhd|uhd|4k|hevc|tv)\b/g, '').replace(/\s+/g, '');

/** تُفحص القواعد بالترتيب وأول تطابق يفوز. الكلمات بصيغة normName، و* في النهاية تعني أي تكملة. */
const RULES: [Category, string[]][] = [
  ['kids', ['kids', 'kid', 'cartoon', 'toon', 'toons', 'spacetoon', 'space toon', 'toyor', 'baby', 'junior', 'majid', 'nick*', 'disney', 'baraem', 'jeem', 'mbc 3', 'karameesh', 'cn arabia', 'براعم', 'اطفال', 'كرتون', 'طيور', 'سبيستون', 'سبيس تون', 'ماجد', 'جيم', 'كراميش', 'ام بي سي 3']],
  ['sports', ['sport', 'sports', 'bein', 'ontime', 'on time', 'ahly', 'zamalek', 'kass', 'ssc', 'koora', 'eurosport', 'رياض*', 'الرياض*', 'سبورت', 'الاهلي', 'الزمالك', 'الكاس', 'تايم سبورت']],
  ['religious', ['quran', 'koran', 'qoran', 'sunna*', 'islam*', 'iqra*', 'azhar*', 'rahma', 'huda', 'makkah', 'mecca', 'madina*', 'resala', 'nas', 'al nas', 'majd', 'fath', 'nada', 'aghapy', 'ctv', 'sat 7', 'sat7', 'me sat', 'mesat', 'koogi', 'قران', 'القران', 'السنه', 'اسلام*', 'الاسلام*', 'مكه', 'المدينه', 'المجد', 'الرحمه', 'اقرا', 'الازهر', 'ازهري', 'الرساله', 'الناس', 'الفتح', 'الندي', 'اغابي', 'صفا', 'الحرمين']],
  ['documentary', ['documentary', 'discovery', 'nat geo', 'natgeo', 'national geographic', 'history', 'wathaeqya', 'animal', 'dmax', 'وثائقي*', 'الوثائقي*', 'ناشيونال']],
  ['news', ['news', 'akhbar', 'jazeera', 'arabiya', 'hadath', 'sky', 'bbc', 'cnn', 'france 24', 'dw', 'rt', 'asharq', 'alhurra', 'ghad', 'extra', 'qahera', 'euronews', 'trt', 'cgtn', 'mayadeen', 'اخبار', 'الاخبار*', 'الجزيره', 'العربيه', 'الحدث', 'الغد', 'الحره', 'اكسترا', 'القاهره الاخباريه', 'الشرق', 'الميادين']],
  ['series', ['series', 'mosalsal*', 'moslslat', 'hekayat', 'hikayat', 'مسلسل*', 'المسلسلات', 'حكايات']],
  ['drama', ['drama', 'zaman', 'classic', 'دراما', 'الدراما', 'زمان', 'كلاسيك']],
  ['movies', ['cinema', 'movie', 'movies', 'film', 'films', 'aflam', 'cima', 'action', 'bollywood', 'mbc 2', 'mbc max', 'max', 'fox', 'سينما', 'افلام', 'الافلام', 'سيما', 'اكشن', 'بوليوود', 'ام بي سي 2']],
  ['egyptian', ['masr', 'misr', 'masriya*', 'nile', 'cbc', 'dmc', 'on', 'on e', 'nahar', 'al nahar', 'hayah', 'hayat', 'al hayah', 'sada', 'sada elbalad', 'ten', 'mehwar', 'alexandria', 'aloula', 'cairo', 'egypt', 'مصر', 'المصريه', 'النيل', 'نايل', 'النهار', 'الحياه', 'صدي البلد', 'المحور', 'القاهره', 'الاولي', 'الثانيه', 'سي بي سي', 'دي ام سي', 'اون']],
  ['music', ['music', 'mazzika', 'melody', 'tarab', 'clip', 'aghani', 'nogoum', 'mtv', 'موسيقي', 'مزيكا', 'اغاني', 'طرب', 'كليب', 'نجوم']],
  ['gulf', ['dubai', 'abu dhabi', 'abudhabi', 'sharjah', 'saudi', 'ksa', 'sbc', 'kuwait', 'qatar', 'oman', 'bahrain', 'emarat', 'sama', 'rotana', 'khalijiya', 'دبي', 'ابوظبي', 'ابو ظبي', 'الشارقه', 'السعوديه', 'الكويت', 'قطر', 'عمان', 'البحرين', 'الامارات', 'روتانا', 'خليجيه']],
  ['foreign', ['tv5', 'rai', 'zdf', 'ard', 'tve', 'arte', 'das erste', 'sat 1', 'pro7', 'polsat', 'mediaset', 'skydance', 'cctv', 'nhk', 'tv2', 'canal']],
];
const COMPILED = RULES.map(([c, words]) => [c, new RegExp(`(^| )(${words.map((w) => (w.endsWith('*') ? w.slice(0, -1) + '[^ ]*' : w)).join('|')})( \\d+)?(?= |$)`)] as const);

const memo = new Map<string, Category>();
/** قمر خارج نايل سات وعرب سات: قنواته تُصنف أجنبية. */
export const isForeign = (p?: number) => p !== undefined && !((p <= -5 && p >= -9) || (p >= 25 && p <= 26.5));

export function classify(c: Pick<Channel, 'name' | 'nameAr' | 'nameEn'>, foreignSat = false): Category {
  const key = `${foreignSat ? 1 : 0}${c.name}\u0000${c.nameEn ?? ''}\u0000${c.nameAr ?? ''}`;
  let r = memo.get(key);
  if (!r) {
    const n = [c.name, c.nameEn, c.nameAr].filter(Boolean).map((x) => normName(x!));
    const hit = COMPILED.find(([, re]) => n.some((x) => re.test(x)))?.[0];
    r = hit ?? (foreignSat ? 'foreign' : 'general');
    if (memo.size > 20_000) memo.clear();
    memo.set(key, r);
  }
  return r;
}
