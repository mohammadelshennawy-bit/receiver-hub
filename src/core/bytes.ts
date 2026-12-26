export type Endian = 'little' | 'big';
export type IntType = 'u8' | 'u16' | 'u32';
export const intSize: Record<IntType, number> = { u8: 1, u16: 2, u32: 4 };

export function readInt(b: Uint8Array, at: number, type: IntType, endian: Endian): number {
  const n = intSize[type];
  if (at < 0 || at + n > b.length) throw new RangeError(`قراءة خارج حدود الملف عند ${at}`);
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + b[at + (endian === 'little' ? n - 1 - i : i)];
  return v;
}

export function writeInt(b: Uint8Array, at: number, type: IntType, endian: Endian, value: number): void {
  const n = intSize[type];
  if (at < 0 || at + n > b.length) throw new RangeError(`كتابة خارج حدود الملف عند ${at}`);
  if (!Number.isInteger(value) || value < 0 || value >= 256 ** n) throw new RangeError(`القيمة ${value} لا تتسع في ${type}`);
  let v = value;
  for (let i = 0; i < n; i++) {
    b[at + (endian === 'little' ? i : n - 1 - i)] = v % 256;
    v = Math.floor(v / 256);
  }
}

export const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export async function sha256Hex(b: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}
