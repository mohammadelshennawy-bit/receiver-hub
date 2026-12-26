/**
 * ترميز أسماء القنوات.
 *
 * أجهزة DVB تتبع ETSI EN 300 468 Annex A: أول بايت أقل من 0x20 يحدد جدول الحروف
 * (0x02 = ISO-8859-6 عربي، 0x15 = UTF-8، 0x11 = UTF-16BE). بدونه يكون النص لاتينيًا.
 */
export type TextEncodingName = 'iso-8859-6' | 'windows-1256' | 'latin1' | 'utf-8' | 'utf-16le' | 'utf-16be';

const cache = new Map<string, Map<string, number>>();
function reverseTable(label: string): Map<string, number> {
  let m = cache.get(label);
  if (!m) {
    m = new Map();
    const td = new TextDecoder(label);
    for (let b = 0x20; b < 256; b++) {
      const ch = td.decode(new Uint8Array([b]));
      if (ch && ch !== '\ufffd' && !m.has(ch)) m.set(ch, b);
    }
    cache.set(label, m);
  }
  return m;
}

export function decodeBytes(b: Uint8Array, enc: TextEncodingName): string {
  // TextDecoder('latin1') يعني windows-1252 في المتصفح، لذلك نفك Latin-1 يدويًا.
  if (enc === 'latin1') return Array.from(b, (x) => String.fromCharCode(x)).join('');
  return new TextDecoder(enc).decode(b);
}

const isMark = (ch: string) => /\p{M}/u.test(ch);

/**
 * توحيد الحروف التي لا وجود لها في ISO-8859-6: الأرقام العربية/الفارسية، الياء والكاف الفارسيتان،
 * وأشكال العرض (Presentation Forms) الناتجة عن برامج قديمة.
 */
export function normalizeArabic(s: string): string {
  return s.normalize('NFKC')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[یې]/g, 'ي').replace(/[کڪ]/g, 'ك').replace(/[ۀە]/g, 'ه')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
}

export interface Encoded { bytes: Uint8Array; unmapped: string[] }

export function encodeText(s: string, enc: TextEncodingName): Encoded {
  if (enc === 'utf-8') return { bytes: new TextEncoder().encode(s), unmapped: [] };
  if (enc === 'utf-16le' || enc === 'utf-16be') {
    const out = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      out[i * 2 + (enc === 'utf-16le' ? 0 : 1)] = c & 255;
      out[i * 2 + (enc === 'utf-16le' ? 1 : 0)] = c >> 8;
    }
    return { bytes: out, unmapped: [] };
  }
  const table = enc === 'latin1' ? null : reverseTable(enc);
  const bytes: number[] = [];
  const unmapped: string[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const b = c >= 0x20 && c < 0x7f ? c : table ? table.get(ch) : c >= 0xa0 && c <= 0xff ? c : undefined;
    if (b === undefined) unmapped.push(ch); else bytes.push(b);
  }
  return { bytes: Uint8Array.from(bytes), unmapped };
}

/** يقص النص ليتسع في maxBytes دون قطع حرف متعدد البايتات أو فصل التشكيل عن حرفه. */
export function truncateToBytes(s: string, maxBytes: number, enc: TextEncodingName): string {
  if (encodeText(s, enc).bytes.length <= maxBytes) return s;
  const clusters: string[] = [];
  for (const ch of s) {
    if (clusters.length && isMark(ch)) clusters[clusters.length - 1] += ch; else clusters.push(ch);
  }
  let used = 0;
  let out = '';
  for (const cl of clusters) {
    const n = encodeText(cl, enc).bytes.length;
    if (used + n > maxBytes) break;
    used += n;
    out += cl;
  }
  return out.trimEnd();
}

const DVB_TABLES: Record<number, string> = {
  0x01: 'iso-8859-5', 0x03: 'iso-8859-7', 0x04: 'iso-8859-8', 0x05: 'windows-1254',
};
const hasArabic = (s: string) => /[\u0600-\u06ff]/.test(s);
const zeroEnd = (f: Uint8Array) => { const i = f.indexOf(0); return i < 0 ? f.length : i; };

/** فك حقل نصي ثابت الطول منتهٍ بصفر. */
export function decodeDvbField(field: Uint8Array, fallback: TextEncodingName = 'latin1'): string {
  const sel = field[0];
  if (sel === 0x11) {
    let end = 1;
    while (end + 1 < field.length && (field[end] || field[end + 1])) end += 2;
    return decodeBytes(field.subarray(1, end), 'utf-16be');
  }
  const body = field.subarray(0, zeroEnd(field));
  if (!body.length) return '';
  if (sel >= 0x20) return decodeBytes(body, fallback);
  if (sel === 0x02) return decodeBytes(body.subarray(1), 'iso-8859-6');
  if (sel === 0x15) return decodeBytes(body.subarray(1), 'utf-8');
  if (DVB_TABLES[sel]) return new TextDecoder(DVB_TABLES[sel]).decode(body.subarray(1));
  return decodeBytes(body.subarray(1), fallback);
}

export interface EncodedField { field: Uint8Array; written: string; truncated: boolean; unmapped: string[] }

/**
 * ترميز اسم داخل حقل ثابت الطول مع ضمان صفر النهاية.
 * يحافظ على محدد الجدول UTF-8/UTF-16 إن كان الحقل الأصلي يستخدمه، وإلا يختار ISO-8859-6 للعربية.
 */
export function encodeDvbField(text: string, size: number, current?: Uint8Array, fallback: TextEncodingName = 'latin1'): EncodedField {
  const sel = current && current[0] > 0 && current[0] < 0x20 ? current[0] : 0;
  let enc: TextEncodingName;
  let prefix: number;
  let clean = text.trim();
  if (sel === 0x15) { enc = 'utf-8'; prefix = sel; }
  else if (sel === 0x11) { enc = 'utf-16be'; prefix = sel; }
  else if (!hasArabic(clean) && !/[\ufb50-\ufeff]/.test(clean)) { enc = fallback; prefix = 0; }
  else if (fallback === 'windows-1256') { enc = fallback; prefix = 0; clean = normalizeArabic(clean); }
  else { enc = 'iso-8859-6'; prefix = 0x02; clean = normalizeArabic(clean); }

  const { unmapped } = encodeText(clean, enc);
  if (unmapped.length) clean = [...clean].filter((c) => !unmapped.includes(c)).join('').trim();
  const terminator = enc === 'utf-16be' ? 2 : 1;
  const fit = truncateToBytes(clean, size - terminator - (prefix ? 1 : 0), enc);
  const { bytes } = encodeText(fit, enc);
  const field = new Uint8Array(size);
  if (prefix) field[0] = prefix;
  field.set(bytes, prefix ? 1 : 0);
  return { field, written: fit, truncated: fit !== clean, unmapped };
}

/** قراءة ملف نصي (csv/xml/json) مع كشف الترميز: BOM، ثم UTF-8 صارم، ثم Windows-1256. */
export function decodeTextFile(b: Uint8Array, forced?: TextEncodingName): { text: string; encoding: TextEncodingName } {
  const go = (encoding: TextEncodingName, skip = 0) => ({ text: decodeBytes(b.subarray(skip), encoding), encoding });
  if (forced) {
    const r = go(forced);
    return { ...r, text: r.text.replace(/^\ufeff/, '') };
  }
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return go('utf-8', 3);
  if (b[0] === 0xff && b[1] === 0xfe) return go('utf-16le', 2);
  if (b[0] === 0xfe && b[1] === 0xff) return go('utf-16be', 2);
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' };
  } catch {
    return go('windows-1256');
  }
}
