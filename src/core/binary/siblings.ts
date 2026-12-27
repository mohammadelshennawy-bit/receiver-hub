/**
 * ملفات Sunplus الشقيقة (داكي وHSP) تكتب ما لا يعرفه المخطط في المواضع نفسها، فيُنقل كما هو بين الصيغتين.
 * تأكد بمقارنة أكثر من 630 قناة وأكثر من 70 ترددًا مشتركًا بين ملف HSP V2 وملفات Normal DK-OTP.
 */
const FORMATS = new Set(['sunplus-db15', 'sunplus-hsp']);
/** القناة: نوع الخدمة (54)، ثم PID الصوت الأول ونوعه وPID الثاني ونوعه (64 إلى 79). */
const CHANNEL: [number, number][] = [[54, 56], [64, 80]];
/** التردد: من بعد القمر إلى نهاية سجل HSP، وهو الجزء المشترك. */
const TRANSPONDER: [number, number][] = [[21, 24], [25, 32]];
const RANGES = { channel: CHANNEL, transponder: TRANSPONDER, satellite: [[0, 36]] as [number, number][] };
interface Raw { format: string; bytes: Uint8Array }

/** ينقل البايتات المشتركة من سجل بصيغة شقيقة. لا يفعل شيئًا إن لم تكن الصيغتان شقيقتين. */
export function copyShared(kind: keyof typeof RANGES, raw: Raw | undefined, format: string, to: Uint8Array): boolean {
  const ranges = RANGES[kind];
  const end = ranges[ranges.length - 1][1];
  if (!raw || !FORMATS.has(raw.format) || !FORMATS.has(format) || raw.bytes.length < end || to.length < end) return false;
  for (const [a, b] of ranges) to.set(raw.bytes.subarray(a, b), a);
  return true;
}

/** السجل الخام لقناة تغيّر ترددها: الصوت من الجديد، والباقي بصيغة ملف المستخدم. */
export function followRaw(mine: Raw | undefined, latest: Raw | undefined): Raw | undefined {
  if (!mine || !latest) return mine;
  if (mine.format === latest.format && mine.bytes.length === latest.bytes.length) return latest;
  const bytes = mine.bytes.slice();
  return copyShared('channel', latest, mine.format, bytes) ? { ...mine, bytes } : mine;
}
