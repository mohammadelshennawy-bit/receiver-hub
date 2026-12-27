/**
 * سجلات قنوات Sunplus (داكي وHSP) تحمل الصوت بالشكل نفسه: PID الأول ونوعه، ثم PID الثاني ونوعه، في البايتات 64 إلى 79.
 * تأكد بمقارنة أكثر من 630 قناة مشتركة بين ملف HSP V2 وملفات Normal DK-OTP.
 */
const FORMATS = new Set(['sunplus-db15', 'sunplus-hsp']);
const START = 64, END = 80;
interface Raw { format: string; bytes: Uint8Array }

/** بايتات الصوت إن كان السجل من صيغة تشترك مع format، وإلا null. */
export function sharedAudio(raw: Raw | undefined, format: string): { at: number; bytes: Uint8Array } | null {
  return raw && FORMATS.has(raw.format) && FORMATS.has(format) && raw.bytes.length >= END ? { at: START, bytes: raw.bytes.slice(START, END) } : null;
}

/** السجل الخام لقناة تغيّر ترددها: الصوت من الجديد، والباقي بصيغة ملف المستخدم. */
export function followRaw(mine: Raw | undefined, latest: Raw | undefined): Raw | undefined {
  if (!mine || !latest) return mine;
  if (mine.format === latest.format && mine.bytes.length === latest.bytes.length) return latest;
  const audio = sharedAudio(latest, mine.format);
  if (!audio || mine.bytes.length < END) return mine;
  const bytes = mine.bytes.slice();
  bytes.set(audio.bytes, audio.at);
  return { ...mine, bytes };
}
