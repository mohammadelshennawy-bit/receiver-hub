import { FormatError, looksLikeFlashDump, matchesMagic, parseBinary, type BinaryInfo } from '../binary/engine';
import type { BinaryProfile } from '../binary/profile';
import { decodeBytes, decodeTextFile, type TextEncodingName } from '../encoding';
import type { ChannelDb } from '../schema';
import { detectTv, isZip, parseTv, type TvParsed } from '../tv';
import { unzip } from '../tv/samsung';
import { parseCsv, parseJson, parseXml } from './generic';
import { isSatcoDx, parseSatcoDx } from './satcodx';

export type ImportFormat = 'binary' | 'satcodx' | 'csv' | 'xml' | 'json' | 'tv';
export interface ImportResult {
  db: ChannelDb;
  format: ImportFormat;
  formatLabel: string;
  encoding?: TextEncodingName;
  /** موجود للملفات الثنائية: الملف الأصلي صالح كمرجع للحقن */
  binary?: { info: BinaryInfo; template: Uint8Array; profile: BinaryProfile };
  /** موجود لملفات الشاشات */
  tv?: Omit<TvParsed, 'db'> & { template: Uint8Array };
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
export const ACCEPTED = '.bin,.sdx,.abs,.fdu,.udf,.xml,.csv,.json,.txt,.zip,.scm,.tll,.TLL,.db,.tar,.dat';

/** النوع يُحدَّد من المحتوى لا من الامتداد؛ الامتداد وحده لا يكفي لكتابة آمنة. */
export function importFile(name: string, data: Uint8Array, profiles: BinaryProfile[], encoding?: TextEncodingName): ImportResult {
  const ext = (/\.[a-z0-9]+$/i.exec(name)?.[0] ?? '').toLowerCase();
  if (!data.length) throw new FormatError('truncated', 'الملف فارغ.');

  const matching = profiles.filter((p) => matchesMagic(p, data));
  let last: unknown;
  for (const p of matching) {
    try {
      // الترميز الذي اختاره المستخدم يُحمل مع الملف حتى التصدير، وإلا أُعيدت كتابة كل الأسماء
      const profile = encoding && encoding !== 'utf-16le' && encoding !== 'utf-16be' ? { ...p, defaultEncoding: encoding } : p;
      const { db, info } = parseBinary(profile, data);
      return { db, format: 'binary', formatLabel: `${p.name} — ${info.recordLabel}`, binary: { info, template: data, profile } };
    } catch (e) { last = e; }
  }
  if (last) throw last;
  if (looksLikeFlashDump(data))
    throw new FormatError('flash-dump', 'هذا الملف بحجم شريحة فلاش كاملة (يحتوي على Bootloader والسوفت وير)، وليس ملف قنوات. لا يُعدَّل هنا حمايةً للجهاز. صدّر ملف القنوات من قائمة USB في الجهاز.');
  if (decodeBytes(data.subarray(0, 15), 'latin1') === 'SQLite format 3')
    throw new FormatError('magic', 'هذا الملف قاعدة SQLite (أجهزة GX أو Twin). لا يوجد محول له بعد، ولم يُعدَّل شيء.');
  if (isSatcoDx(data)) return { db: parseSatcoDx(data), format: 'satcodx', formatLabel: 'SatcoDX (.sdx نصي)' };

  const { text, encoding: used } = decodeTextFile(data, encoding);
  const t = text.trimStart();
  const binaryLike = data.subarray(0, 4096).some((b) => b === 0) && !used.startsWith('utf-16');
  if (!binaryLike) {
    if (t.startsWith('{') || t.startsWith('[')) return { db: parseJson(t), format: 'json', formatLabel: 'JSON', encoding: used };
    if (t.startsWith('<')) return { db: parseXml(t), format: 'xml', formatLabel: 'XML', encoding: used };
    if (['.csv', '.txt', ''].includes(ext)) return { db: parseCsv(t), format: 'csv', formatLabel: 'CSV', encoding: used };
  }
  const head = hex(data.subarray(0, 16));
  const why = ['.abs', '.fdu', '.udf', '.sdx'].includes(ext)
    ? `صيغة ${ext} خاصة بالمصنّع وبنيتها غير منشورة. لتفعيلها أضف ملف تعريف ثنائي (Binary Profile) يصف الجداول من صفحة «ملفات التعريف».`
    : 'لا يطابق الملف أي صيغة مسجلة.';
  throw new FormatError('magic', `${why} بداية الملف: ${head}`);
}

/** نقطة الدخول للواجهة: ملفات الشاشات، ثم ملف مضغوط بداخله ملف قنوات واحد، ثم ملفات الريسيفر. */
export async function openFile(name: string, data: Uint8Array, profiles: BinaryProfile[], encoding?: TextEncodingName): Promise<ImportResult & { name: string }> {
  const format = detectTv(data);
  if (format) {
    const { db, ...tv } = await parseTv(format, data);
    return { name, db, format: 'tv', formatLabel: tv.label, tv: { ...tv, template: data } };
  }
  if (data[0] === 0x52 && data[1] === 0x61 && data[2] === 0x72) throw new FormatError('magic', 'هذا ملف RAR. فك ضغطه على الكمبيوتر أو الموبايل أولًا، ثم افتح ملف القنوات الذي بداخله.');
  if (isZip(data)) {
    let files;
    try { files = unzip(data); } catch { throw new FormatError('magic', 'تعذّر فك الملف المضغوط. قد يكون تالفًا أو محميًا بكلمة مرور.'); }
    const errors: string[] = [];
    for (const [inner, bytes] of Object.entries(files)) {
      if (!bytes.length || inner.endsWith('/')) continue;
      const base = inner.split('/').pop()!;
      try { return await openFile(base, bytes, profiles, encoding); } catch (e) { if (!/\.(txt|url|jpe?g|png|htm)$/i.test(inner)) errors.push(`${base}: ${(e as Error).message}`); }
    }
    throw new FormatError('magic', `لا يوجد ملف قنوات مدعوم داخل المضغوط. ${errors.slice(0, 3).join(' ')}`);
  }
  if (/(cvt|trd)?_?database\.dat$/i.test(name)) throw new FormatError('magic', 'هذا ملف قاعدة لوحة الشاشة. افتح DVBS_Program.csv الذي تصدّره الشاشة معه على الفلاشة، وأبقِ ملف .dat بجواره دون تغيير.');
  if (/\.db$/i.test(name)) throw new FormatError('magic', 'قاعدة بيانات SQLite من نوع غير معروف. المدعوم: servicelist.db وchannel.db.');
  if (/\.tll$/i.test(name)) throw new FormatError('magic', 'ملف LG بالصيغة الثنائية القديمة (قبل 2012 تقريبًا). بنيته تختلف من موديل لآخر، ولا يوجد محول لها، ولم يُعدَّل شيء.');
  return { name, ...importFile(name, data, profiles, encoding) };
}
