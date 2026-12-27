import { binaryProfileSchema } from '../src/core/binary/profile';
import { BUILTIN_BINARY } from '../src/profiles/registry';

export const DB15 = BUILTIN_BINARY.find((p) => p.id === 'sunplus-db15')!;
export const HSP = BUILTIN_BINARY.find((p) => p.id === 'sunplus-hsp')!;

/** عينة db15 مكتوبة يدويًا بايتًا بايتًا، مستقلة عن محرك الكتابة، مع قيم غريبة في الحقول غير المعروفة. */
export function handmadeDb15(recordSize = 92, tpSize = 36): Uint8Array {
  const [sats, tps, tv, radio] = [2, 3, 4, 1];
  const b = new Uint8Array(24 + sats * 36 + tps * tpSize + (tv + radio) * recordSize);
  const v = new DataView(b.buffer);
  const txt = (at: number, s: string) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  txt(0, 'db15');
  [0x153, tps, tv, radio, sats].forEach((n, i) => v.setUint32(4 + i * 4, n, true));
  let at = 24;
  for (const [name, pos, west] of [['Nilesat', 70, 1], ['Badr', 260, 0]] as const) {
    b[at] = west ? 0x1e : 0x0e; b[at + 1] = 0x06; b[at + 2] = 0xaa; txt(at + 4, name);
    v.setUint32(at + 24, pos, true); v.setUint16(at + 28, 9750, true); v.setUint16(at + 30, 10600, true); b[at + 32] = 0x11; b[at + 35] = 0x5c;
    at += 36;
  }
  for (const [f, sat, pol] of [[11766, 0, 1], [11747, 0, 0], [12284, 1, 0]] as const) {
    txt(at, `TP${f}`); v.setUint16(at + 16, f, true); v.setUint16(at + 18, 27500, true); v.setUint16(at + 20, sat, true); v.setUint16(at + 22, 7, true);
    b[at + 24] = pol; for (let i = 25; i < tpSize; i++) b[at + i] = 0xc0 + i;
    at += tpSize;
  }
  const chan = (kind: number, name: number[] | string, tp: number, sid: number, codec: number, scr = 0) => {
    b[at] = 0x81; b[at + 1] = kind;
    if (typeof name === 'string') txt(at + 2, name); else b.set(name, at + 2);
    b[at + 43] = 0; b[at + 40] = 0xee; // بقايا بعد صفر النهاية
    v.setUint16(at + 44, tp, true); v.setUint16(at + 46, sid, true); v.setUint16(at + 48, 3, true); v.setUint16(at + 50, 2048, true);
    b[at + 52] = 0x04; b[at + 53] = 0x43 | scr; v.setUint16(at + 54, 0xa0 | (codec === 27 ? 1 : 0), true);
    v.setUint16(at + 56, 0x4000 | 1302, true); v.setUint32(at + 60, codec, true); v.setUint16(at + 64, 0x2000 | 1303, true);
    v.setUint32(at + 68, 4, true); v.setUint16(at + 80, 1302, true); v.setUint16(at + 82, 0x6000 | 1300, true);
    for (let i = 84; i < recordSize; i++) b[at + i] = i;
    at += recordSize;
  };
  chan(1, 'One', 0, 10, 2);
  chan(1, [0x02, 0xe5, 0xd5, 0xd1], 1, 20, 27); // مصر بترميز ISO-8859-6
  chan(1, 'Pay HD', 1, 30, 27, 0x10);
  chan(1, 'Beyond', 2, 40, 36);
  chan(2, 'Radio', 0, 50, 0);
  return b;
}

/** صيغة افتراضية بترويسة CRC32 وتذييل وحجم ثابت: تختبر المحرك على أجهزة ذات Checksum وPadding. */
export const CRC_PROFILE = binaryProfileSchema.parse({
  id: 'test-crc', name: 'Test CRC', evidence: ['اصطناعية للاختبار'], extensions: ['.bin'], endian: 'big',
  magic: { offset: 0, hex: 'cafe0001' }, headerSize: 32, versionField: { offset: 4, type: 'u16' },
  counts: { satellites: { offset: 8, type: 'u16' }, transponders: { offset: 10, type: 'u16' }, tv: { offset: 12, type: 'u16' }, radio: { offset: 14, type: 'u16' } },
  tableOrder: ['satellites', 'transponders', 'tv', 'radio'], footerSize: 8,
  padding: { mode: 'template', fill: 255 }, checksum: { algo: 'crc32', offset: -4, type: 'u32', start: 0, end: -8 },
  satellite: { size: 20, fields: { name: { offset: 0, size: 16 }, position: { offset: 16, type: 'u16', scale: 10 }, west: { offset: 18, type: 'u8', mask: 1 } } },
  transponder: { size: 8, fields: { freq: { offset: 0, type: 'u16' }, sr: { offset: 2, type: 'u16' }, satIndex: { offset: 4, type: 'u16' }, pol: { offset: 6, type: 'u8', map: { 0: 'H', 1: 'V' } } } },
  channel: { sizes: [{ size: 32, label: 'v1' }], sharedPrefix: 32, fields: {
    name: { offset: 0, size: 20 }, tpIndex: { offset: 20, type: 'u16' }, sid: { offset: 22, type: 'u16' }, favs: { offset: 24, type: 'u16' },
    lock: { offset: 26, type: 'u8', mask: 1 }, skip: { offset: 26, type: 'u8', mask: 2 }, vpid: { offset: 28, type: 'u16' }, apid: { offset: 30, type: 'u16' } } },
  favorites: { count: 16 }, limits: { satellites: 10, transponders: 100, channels: 100 },
});
