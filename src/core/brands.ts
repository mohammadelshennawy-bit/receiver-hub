/** ماركات الريسيفرات كما تُكتب في عناوين المصادر. يستخدمها الفحص اليومي وقائمة المتابعة. */
export interface ReceiverBrand { name: string; ar: string; re: RegExp }
export const RECEIVER_BRANDS: ReceiverBrand[] = [
  { name: 'Truman', ar: 'ترومان', re: /truman|ترومان|تورمان/i },
  { name: 'Scope', ar: 'سكوب', re: /\bscope\b|سكوب|\bg-?(candy|king|infinity)\b/i },
  { name: 'Fortec', ar: 'فورتك', re: /fort?ec|foetec|فورتك|فورتيك|فوتيك/i },
  { name: 'Nova', ar: 'نوفا', re: /\bnova\b|نوفا(?!تك)/i },
  { name: 'Senator', ar: 'سيناتور', re: /senator|سيناتور|سناتور|سينتور/i },
  { name: 'Qmax', ar: 'كيوماكس', re: /q-?max|كيو ?ماكس/i },
  { name: 'Starnet', ar: 'ستارنت', re: /star ?net|ستار ?نت/i },
  { name: 'Tiger', ar: 'تايجر', re: /\btiger\b|تايجر/i },
  { name: 'Spider', ar: 'سبايدر', re: /\bspider\b|سبايدر/i },
  { name: 'Redline', ar: 'ريد لاين', re: /red ?line|ريد ?لاين/i },
  { name: 'Hitech', ar: 'هاي تك', re: /hi-?tech|هاي ?تك/i },
  { name: 'Astra', ar: 'استرا', re: /\bastra\b(?! ?19)|استرا/i },
  { name: 'Goldstar', ar: 'جولدستار', re: /gold ?star|جولد ?ستار/i },
  { name: 'StarSat', ar: 'ستارسات', re: /star ?sat|ستار ?سات/i },
  { name: 'Salik', ar: 'سالك', re: /\bsalik\b|سالك/i },
];
