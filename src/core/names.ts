/**
 * أسماء مختلفة للشيء الواحد: داكي = داكى = DAKY = DK، وصن بلاص = Sunplus، و1506 HV = 1506_HV.
 * كل نص يتحول إلى كلمات موحدة، فتتطابق العناوين مهما اختلفت كتابتها.
 * الأرقام لا تُقرَّب أبدًا: 777 ليست 888، لأن الخطأ فيها يعني ملفًا لجهاز آخر.
 */
import { normName } from './ops/classify';

/** أول اسم في كل سطر هو الاسم الموحد. العبارات من أكثر من كلمة مسموحة. */
const CONCEPTS = `
sunplus|sun plus|صن بلص|صن بلاص|صن بلس|صن بلوس|صنبلص|صنبلس|سن بلص|سان بلص|sunplas
daky|dk|daki|dakki|dakey|داكي|داكى|دكي|ضاكي
vanilla|vanila|vanella|فانيلا|فانيليا|فنيلا|فانلا
hsp|اتش اس بي
combo|كومبو|كمبو
multistream|multi stream|مالتي ستريم|ملتي ستريم|مالتيستريم|ملتيستريم|multi streem
montage|مونتاج|montaj
novatek|نوفاتك|نوفاتيك
gx|جي اكس|gxhd
ali|علي hd
truman|ترومان|تورمان|trueman|trumann
scope|سكوب|اسكوب|scoop
fortec|foetec|fortek|fortec star|foetec star|فورتك|فورتيك|فوتيك|فورتك ستار|فورتيك ستار
nova|نوفا
senator|سيناتور|سناتور|سينتور|سيناتر|sentor|senater
qmax|q max|كيوماكس|كيو ماكس|كيومكس|كوماكس|qumax
starnet|star net|ستارنت|ستار نت|استار نت|استارنت|ستارنيت
starsat|star sat|ستارسات|ستار سات|استار سات
mediastar|media star|ميدياستار|ميديا ستار
goldstar|gold star|جولدستار|جولد ستار
tiger|تايجر|تايقر|تيجر|taiger
spider|سبايدر|اسبايدر
redline|red line|ريدلاين|ريد لاين
hitech|hi tech|هاي تك|هايتك
astra|استرا
salik|سالك|saleek
prifix|prefix|بريفكس|برفيكس|بريفيكس
camex|كامكس|كاميكس
ifun|i fun|اي فن|ايفن
iwatch|i watch|ي واتش|اي واتش|اي وتش|ايواتش|ايوتش
turbo|تربو|تيربو|توربو|طربو
plus|بلس|بلص|بلاص|بلوس
mini|ميني|مينى
pro|برو
max|ماكس
gold|جولد|ذهبي|الذهبي|golden
classic|كلاسيك|كلاسيكو|classico
extreme|اكستريم|اكسترييم
magic|ماجيك|ماجك
king|كينج|كنج
candy|كاندي
infinity|انفينتي|انفينيتي|انفنتي
premier|بريمير|بريميير
falcon|فالكون|فالكن
platinum|بلاتينيوم|بلاتينم|بلاتنيوم
godzilla|جودزيلا|جودزيللا|غودزيلا
ultra|الترا
option|اوبشن
tm|تي ام
xr|اكس ار
samsung|سامسونج|سامسونغ|سمسونج
lg|ال جي|الجي|ال جى
sony|سوني
toshiba|توشيبا|طوشيبا
tornado|تورنيدو|تورنادو
hisense|هايسنس|هاي سنس
unionaire|يونيون اير|يونيونير|union aire
tcl|تي سي ال
sharp|شارب
firmware|software|soft|سوفت|سوفتوير|سوفت وير|سوفتات|السوفتات|سوفتوير|برنامج|اصدار سوفت
channels|channel|قنوات|القنوات|settings|setting|قناه|تشانل
file|files|ملف|ملفات|فايل
dump|flash|full flash|فلاشه|فلاشات|فلاش
receiver|receivers|رسيفر|ريسيفر|رسيفرات|ريسيفرات|ريسفر|رسيفير|ريسيفير
device|جهاز|اجهزه
tv set|شاشه|شاشات|تلفزيون
processor|cpu|معالج|بمعالج|معالجات|بروسيسور
latest|احدث|حديث|جديد|جديده|الحديث|new
conversion|تحويل|convert
islamic|اسلامي|مسلم|islam|muslim
christian|مسيحي|مسيحى
arabic|عربي|ar
english|انجليزي|انجليزى|اجنبي|en
fixed|ثابت
moving|متحرك|موتور|motor
wifi|wi fi|واي فاي|وايفاي|واى فاى
internal|داخلي|داخلى
external|خارجي|خارجى
bluetooth|blutooth|بلوتوث|بلوتوس
megabyte|ميجا|ميجابايت|mb|m
s|اس
h|اتش
x|اكس
`.trim().split('\n').map((l) => l.split('|'));

const AR = /[\u0600-\u06ff]/;
/** كلمات من نوع واحد: حروف أو أرقام. 1506HV وTM1K تُقسم حتى لا يفرق مكان المسافة. */
const split = (s: string) => normName(s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\+/g, ' plus ').replace(/&#?\w+;/g, ' ')).match(/[a-z]+|\d+|[\u0621-\u064a]+/g) ?? [];

const PHRASES = new Map<string, string>();
const SPELLINGS = new Map<string, string[]>();
let longest = 1;
for (const names of CONCEPTS) {
  const id = names[0].replace(/ /g, '');
  SPELLINGS.set(id, [...new Set(names.map((n) => split(n).join(' ')))]);
  for (const n of names) { const w = split(n); PHRASES.set(w.join(' '), id); longest = Math.max(longest, w.length); }
}

/** t: الاسم الموحد. raw: كما كُتب. */
interface Token { t: string; raw: string }
/** «الداكي» و«لكيوماكس» و«والصن بلص»: السوابق تُزال إذا كان الباقي اسمًا معروفًا. */
const PREFIX = ['وال', 'بال', 'لل', 'ال', 'و', 'ل', 'ب'];
const starts = (w: string) => (AR.test(w) ? [w, ...PREFIX.filter((p) => w.startsWith(p)).map((p) => w.slice(p.length))] : [w]);
const memo = new Map<string, Token[]>();
export function tokens(text: string): Token[] {
  const known = memo.get(text);
  if (known) return known;
  const w = split(text), out: Token[] = [];
  for (let i = 0; i < w.length;) {
    let n = Math.min(longest, w.length - i), id: string | undefined;
    for (; n > 0 && !id; n -= id ? 0 : 1) {
      const rest = w.slice(i + 1, i + n);
      for (const first of starts(w[i])) if ((id = PHRASES.get([first, ...rest].join(' ')))) break;
    }
    out.push(id ? { t: id, raw: w.slice(i, i + n).join(' ') } : { t: AR.test(w[i]) && w[i].length > 4 && w[i].startsWith('ال') ? w[i].slice(2) : w[i], raw: w[i] });
    i += id ? n : 1;
  }
  if (memo.size > 5000) memo.clear();
  memo.set(text, out);
  return out;
}
/** النص بكلماته الموحدة، للمطابقة بقواعد ثابتة. */
export const canonical = (text: string) => tokens(text).map((x) => x.t).join(' ');
export const hasName = (text: string, name: string) => { const n = canonical(name); return !!n && ` ${canonical(text)} `.includes(` ${n} `); };

/* ---------- أسماء غير مسجلة: نطق واحد بحروف عربية ولاتينية ---------- */
const SOUND: Record<string, string> = {
  ب: 'b', پ: 'b', p: 'b', ت: 't', ط: 't', ة: 't', ث: 's', ج: 'j', g: 'j', غ: 'j', ح: 'h', خ: 'k', د: 'd', ض: 'd', ذ: 'z', ر: 'r', ز: 'z', ظ: 'z', س: 's', ص: 's', ش: 's',
  ف: 'f', v: 'f', ڤ: 'f', ق: 'k', ك: 'k', c: 'k', q: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', x: 'ks',
};
const VOWEL = /[aeiouywاويىءئؤع]/;
export const skeleton = (w: string) => w.replace(/ph/g, 'f').replace(/sh|ch/g, 's').replace(/ck/g, 'k').split('').map((c) => (VOWEL.test(c) ? '' : SOUND[c] ?? c)).join('').replace(/(.)\1+/g, '$1');

/** حرف واحد زائد أو ناقص أو مبدّل، أو حرفان متجاوران انعكس ترتيبهما. */
function oneTypo(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return a === b;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** 3 الاسم نفسه أو مرادفه، 2 بداية الاسم، 1 نطق أو كتابة قريبة، 0 لا */
type Grade = 0 | 1 | 2 | 3;
const isNum = (s: string) => /^\d+$/.test(s);
function grade(q: Token, h: Token, typing: boolean): Grade {
  if (q.t === h.t) return 3;
  if (isNum(q.t) || isNum(h.t)) return typing && q.t.length >= 2 && isNum(h.t) && h.t.startsWith(q.t) ? 2 : 0;
  const forms = SPELLINGS.get(h.t) ?? [h.t, h.raw];
  if (q.raw.length >= 2 && forms.some((f) => f.startsWith(q.raw) || f.startsWith(q.t))) return 2;
  // كلمة معروفة لا تُقرَّب إلى كلمة معروفة أخرى: starnet ليست starsat
  if (SPELLINGS.has(q.t) && SPELLINGS.has(h.t)) return 0;
  const s = skeleton(q.raw);
  for (const f of forms) {
    if (s.length >= (AR.test(q.raw) !== AR.test(f) ? 3 : 4) && s === skeleton(f)) return 1;
    if (q.raw.length >= 5 && f.length >= 5 && AR.test(q.raw) === AR.test(f) && oneTypo(q.raw, f)) return 1;
  }
  return 0;
}

/** كلمات عامة لا تميّز ملفًا من آخر: تُهمل إذا كان في البحث غيرها. */
const COMMON = new Set(['firmware', 'channels', 'file', 'receiver', 'device', 'processor', 'latest', 'conversion', 'dump']);
export interface Query { terms: Token[][]; kinds: Set<'firmware' | 'channels'>; empty: boolean }
export function parseQuery(q: string): Query {
  const all = tokens(q);
  const kinds = new Set<'firmware' | 'channels'>();
  for (const x of all) { if (x.t === 'firmware' || x.t === 'dump') kinds.add('firmware'); if (x.t === 'channels') kinds.add('channels'); }
  const useful = all.filter((x) => !COMMON.has(x.t) && !/^(من|في|علي|عن|لـ|ل|و|the|for|of|bin)$/.test(x.t));
  const list = useful.length ? useful : all;
  // الحروف المفردة والأرقام تُربط بجارتها: «s turbo» و«h1» و«1506 HV» تسلسل واحد لا كلمات متفرقة
  const terms: Token[][] = [];
  const glue = (a: string, b: string) => a.length === 1 || (/^\d+$/.test(a) && /^[a-z]{1,2}$/.test(b)) || (/^[a-z]{1,2}$/.test(a) && /^\d+$/.test(b));
  for (const x of list) { const last = terms.at(-1); if (last && glue(last.at(-1)!.t, x.t)) last.push(x); else terms.push([x]); }
  return { terms, kinds, empty: !terms.length };
}

/** درجة مطابقة النص للبحث: أضعف كلمة هي الحكم. صفر إذا غابت كلمة. */
export function matchQuery(q: Query, text: string): Grade {
  if (q.empty) return 3;
  const h = tokens(text);
  let worst: Grade = 3;
  for (const [n, term] of q.terms.entries()) {
    let best: Grade = 0;
    for (let i = 0; i + term.length <= h.length && best < 3; i++) {
      let g: Grade = 3;
      for (let k = 0; k < term.length && g; k++) g = Math.min(g, grade(term[k], h[i + k], n === q.terms.length - 1 && k === term.length - 1)) as Grade;
      if (g > best) best = g;
    }
    if (!best) return 0;
    if (best < worst) worst = best;
  }
  return worst;
}
/** ما يبحث عنه التطبيق فعلًا، ليعرف المستخدم لماذا ظهرت النتيجة. */
export function alsoCalled(q: Query): string[] {
  return q.terms.flat().flatMap((x) => {
    const forms = (SPELLINGS.get(x.t) ?? []).filter((f) => f !== x.raw && f.length > 1);
    if (x.t.length < 2 || !forms.length) return [];
    const ar = forms.filter((f) => AR.test(f)), en = forms.filter((f) => !AR.test(f));
    return [...en.slice(0, 2), ...ar.slice(0, 2)];
  }).slice(0, 6);
}

/* ---------- الشيء نفسه بأسماء مختلفة ---------- */
export interface Same { key: string; label: string }
/**
 * نوع ملف القنوات من عنوانه. الملفات من نوع واحد لها التركيب نفسه وإن اختلفت أسماؤها.
 * لا نوع عند الشك: الفانيلا بلا رقم إصدار قد تكون V1 أو V2، ولا يصلح أحدهما مكان الآخر.
 */
export function channelFamily(text: string): Same | null {
  const c = ` ${canonical(text)} `;
  const v = (w: string) => /(?:^| )v (\d)(?= )/.exec(c.slice(Math.max(0, c.indexOf(` ${w} `))))?.[1];
  const has = (w: string) => c.includes(` ${w} `);
  if (has('hsp') || has('vanilla')) {
    if (has('combo')) return { key: 'hsp-combo', label: 'فانيلا كومبو HSP Combo' };
    const n = has('hsp') ? v('hsp') : undefined;
    return n ? { key: `hsp-v${n}`, label: `فانيلا HSP V${n}` } : null;
  }
  if (has('multistream') || / daky v \d /.test(c)) { const n = has('daky') ? v('daky') : undefined; return n ? { key: `dk-v${n}`, label: `مالتي ستريم Multistream DK V${n}` } : null; }
  if (!has('daky')) return null;
  if (has('combo')) return / 8 (?:او 16 )?megabyte /.test(c) || / combo 8 /.test(c) ? { key: 'dk-combo-8', label: 'داكي كومبو 8 ميجا' } : / 4 megabyte /.test(c) ? { key: 'dk-combo-4', label: 'داكي كومبو 4 ميجا' } : null;
  return { key: 'dk', label: 'صن بلص داكي (DK)' };
}

const NOISE = /^(?:v|bin|service|rls|lku|gsp|sa|gs|local|locku|ku|online|offline|internal|external|wifi|megabyte|g|goto|bigbox|sdk|ses|sls|sla|slg|svt|sds|sdn|sdc|scb|svc|sly|lsn|new|logo|senatorlogo|hd)$/;
/** الجهاز الذي يذكره عنوان السوفت: الماركة والموديل والمعالج، دون الإصدار والتاريخ ورموز البناء. */
export function deviceOf(i: { title: string; brand?: string; model?: string; chipset?: string }): Same | null {
  const brand = i.brand && canonical(i.brand);
  if (!brand) return null;
  const label = (name: string) => `${i.brand} ${name}`.trim();
  const chip = i.chipset ? canonical(i.chipset) : '';
  // الموديل نفسه بمعالجين أو بنسختي Plus وPro جهازان مختلفان
  if (i.model) {
    const more = ['plus', 'pro'].filter((w) => hasName(i.title, w) && !hasName(i.model!, w));
    return { key: [brand, canonical(i.model), ...more, chip].join('|'), label: `${label([i.model, ...more.map((w) => w[0].toUpperCase() + w.slice(1))].join(' '))}${i.chipset ? ` ${i.chipset}` : ''}` };
  }
  if (!/\.bin\b/i.test(i.title)) return null;
  const c = ` ${canonical(i.title.replace(/(?<![a-z])V(?:\d{3,}|\d+(?:\.\d+)+)|\d{1,2}[_-]\d{1,2}[_-]20\d\d|\b\d+[GM]\b|(?<=_)\d+[GM](?=_)|(?<=_)(?:S[A-Z]{2}|L[A-Z]{2})\d+(?=[_.])|rls\d+/gi, ' '))} `.replace(chip ? ` ${chip} ` : '\u0000', ' ');
  const words = c.trim().split(' ').filter((w) => w !== brand && !COMMON.has(w) && !NOISE.test(w) && !/^\d{5,}$/.test(w) && !AR.test(w));
  if (!words.length || words.length > 5) return null;
  return { key: `${brand}|${[...words].sort().join(' ')}|${chip}`, label: `${label(words.map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase())).join(' '))}${i.chipset ? ` ${i.chipset}` : ''}` };
}
