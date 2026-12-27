export function download(content: Uint8Array | string, name: string, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const readFile = async (f: File) => new Uint8Array(await f.arrayBuffer());
export const num = (n: number) => n.toLocaleString('en');
export const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);

const dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeZone: 'Africa/Cairo' });
const dateTimeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
export const fmtDate = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? dateFmt.format(new Date(iso)).replace(/[\u200e\u200f]/g, '') : '—');
export const fmtDateTime = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? dateTimeFmt.format(new Date(iso)) : '—');
export const cairoDay = (d: Date | string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(d));

/** تاريخ ووقت القاهرة لأسماء الملفات. النقطة بدل النقطتين لأن ويندوز يرفضهما. */
export const fileStamp = (d = new Date()) => `${cairoDay(d)}_${new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d).replace(/:/g, '.')}`;

/** جمع عربي: ‎plural(3, 'قناة', 'قناتان', 'قنوات')‎ */
export function plural(n: number, one: string, two: string, few: string): string {
  if (n === 1) return `${one} واحدة`;
  if (n === 2) return two;
  const m = n % 100;
  return `${num(n)} ${m >= 3 && m <= 10 ? few : one}`;
}
export const channelsText = (n: number) => plural(n, 'قناة', 'قناتان', 'قنوات');
