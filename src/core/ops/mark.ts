import { encodeDvbField, encodeText, type TextEncodingName } from '../encoding';

/** علامة تمييز (حرف أو رمز أو إيموجي) تُضاف إلى اسم القناة نفسه. */
export interface Mark { text: string; at: 'start' | 'end' }
/** كيف يُكتب الاسم في الملف المفتوح: حقل ثابت الطول في الريسيفر، أو نص حر في الشاشات. */
export interface NameField { encoding: TextEncodingName; size?: number }

/** رموز تكتبها كل الأجهزة، بالعربي والإنجليزي */
export const SAFE_MARKS = ['*', '#', '+', '!', '=', '~', '>', '@'];
export const EMOJI_MARKS = ['⭐', '🆕', '🔥', '❤️', '⚽', '🎬', '🕌', '👶', '📰', '🎵', '✅', '🔒'];

export const cleanMark = (s: string) => [...s.replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, 6).join('');
const join = (name: string, m: Mark) => (m.at === 'start' ? `${m.text} ${name}` : `${name} ${m.text}`).trim();

export function hasMark(name: string, m: Mark): boolean {
  if (!m.text) return false;
  return m.at === 'start' ? name === m.text || name.startsWith(`${m.text} `) : name === m.text || name.endsWith(` ${m.text}`);
}
/** لا تتكرر العلامة، ويُختصر الاسم لا العلامة إذا ضاق حقل الجهاز. */
export function addMark(name: string, m: Mark, f?: NameField): string {
  if (!m.text || hasMark(name, m)) return name;
  const full = join(name, m);
  if (!f?.size || !encodeDvbField(full, f.size, undefined, f.encoding).truncated) return full;
  const letters = [...name];
  while (letters.length && encodeDvbField(join(letters.join('').trimEnd(), m), f.size, undefined, f.encoding).truncated) letters.pop();
  return join(letters.join('').trimEnd(), m);
}
export function removeMark(name: string, m: Mark): string {
  if (!hasMark(name, m) || name === m.text) return name;
  return (m.at === 'start' ? name.slice(m.text.length) : name.slice(0, -m.text.length)).trim();
}
/** أسماء لا يستطيع هذا الملف كتابة العلامة معها. الحرف اللاتيني الخاص قد يصلح مع الإنجليزي ولا يصلح مع العربي. */
export function unwritable(names: string[], mark: string, f: NameField): number {
  if (!mark) return 0;
  if (!f.size) return encodeText(mark, f.encoding).unmapped.length ? names.length : 0;
  return names.filter((n) => encodeDvbField(`${n} ${mark}`, 255, undefined, f.encoding).unmapped.some((c) => mark.includes(c))).length;
}
