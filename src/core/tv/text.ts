/**
 * التعديل النصي في المكان. الملف يُقرأ كسلسلة بايتات (حرف لكل بايت) حتى تبقى
 * كل البايتات غير المعدّلة كما هي، مهما كان ترميزها.
 */
export const toBin = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return s; };
export const fromBin = (s: string): Uint8Array => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const utf8 = new TextDecoder();
export const readText = (s: string) => utf8.decode(fromBin(s));
export const writeText = (s: string) => toBin(new TextEncoder().encode(s));

export interface Span { start: number; end: number }
export interface Edit extends Span { text: string }
export function applyEdits(src: string, edits: Edit[]): string {
  let out = '';
  let at = 0;
  for (const e of [...edits].sort((a, b) => a.start - b.start)) {
    if (e.start < at) throw new Error('تعديلان متداخلان في الملف.');
    out += src.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + src.slice(at);
}

/** محتوى أول عنصر XML بهذا الاسم داخل المدى. */
export function element(s: string, tag: string, from = 0, to = s.length): (Span & { open: number; after: number }) | null {
  for (let i = s.indexOf(`<${tag}`, from); i >= 0 && i < to; i = s.indexOf(`<${tag}`, i + 1)) {
    if (!/[\s>/]/.test(s[i + tag.length + 1])) continue;
    const start = s.indexOf('>', i) + 1;
    if (s[start - 2] === '/') return { open: i, start, end: start, after: start };
    const end = s.indexOf(`</${tag}>`, start);
    return end < 0 || end > to ? null : { open: i, start, end, after: end + tag.length + 3 };
  }
  return null;
}
export function* elements(s: string, tag: string, from = 0, to = s.length) {
  for (let e = element(s, tag, from, to); e; e = element(s, tag, e.after, to)) yield e;
}
export const unescapeXml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] !== '#' ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]! : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** نص DVB: البايت الأول يحدد جدول المحارف. */
export function decodeDvb(b: Uint8Array): string {
  let enc = 'latin1';
  let at = 0;
  if (b[0] === 0x15) { enc = 'utf-8'; at = 1; } else if (b[0] === 0x11) { enc = 'utf-16be'; at = 1; } else if (b[0] === 0x10) { enc = `iso-8859-${b[2]}`; at = 3; } else if (b[0] >= 1 && b[0] <= 0x0b) { enc = `iso-8859-${b[0] + 4}`; at = 1; }
  const body = b.subarray(at).filter((x) => x !== 0 || enc === 'utf-16be');
  const text = enc === 'utf-8' || enc === 'utf-16be' ? body : body.filter((x) => x >= 0x20 && !(x >= 0x80 && x < 0xa0));
  try { return new TextDecoder(enc).decode(text).trim(); } catch { return new TextDecoder('latin1').decode(text).trim(); }
}

/** يقرأ JSON ويعيد مواضع القيم بدل القيم، لتعديل قيمة واحدة دون إعادة كتابة الملف. */
export type JsonNode = Span & ({ kind: 'value' } | { kind: 'object'; props: Map<string, JsonNode> } | { kind: 'array'; items: JsonNode[] });
export function scanJson(s: string): JsonNode {
  let i = 0;
  const fail = () => { throw new Error(`JSON غير صالح عند الموضع ${i}`); };
  const ws = () => { while (' \t\r\n'.includes(s[i]) && i < s.length) i++; };
  const str = () => { const a = i++; while (s[i] !== '"') { if (i >= s.length) fail(); i += s[i] === '\\' ? 2 : 1; } i++; return s.slice(a, i); };
  const value = (): JsonNode => {
    ws();
    const start = i;
    if (s[i] === '{') {
      const props = new Map<string, JsonNode>();
      i++; ws();
      while (s[i] !== '}') { if (s[i] !== '"') fail(); const k = JSON.parse(str()) as string; ws(); if (s[i++] !== ':') fail(); props.set(k, value()); ws(); if (s[i] === ',') { i++; ws(); } else if (s[i] !== '}') fail(); }
      i++;
      return { kind: 'object', start, end: i, props };
    }
    if (s[i] === '[') {
      const items: JsonNode[] = [];
      i++; ws();
      while (s[i] !== ']') { items.push(value()); ws(); if (s[i] === ',') { i++; ws(); } else if (s[i] !== ']') fail(); }
      i++;
      return { kind: 'array', start, end: i, items };
    }
    if (s[i] === '"') str(); else { while (i < s.length && !',]} \t\r\n'.includes(s[i])) i++; if (i === start) fail(); }
    return { kind: 'value', start, end: i };
  };
  return value();
}
