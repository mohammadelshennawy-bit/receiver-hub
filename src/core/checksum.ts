/** خوارزميات الـ Checksum المتاحة لملفات التعريف الثنائية. */
export type ChecksumAlgo = 'none' | 'crc32' | 'crc32-mpeg2' | 'crc16-ccitt' | 'sum8' | 'sum16' | 'sum32' | 'xor8';

const CRC32 = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const CRC32_MPEG = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function checksum(algo: Exclude<ChecksumAlgo, 'none'>, data: Uint8Array): number {
  switch (algo) {
    case 'crc32': {
      let c = 0xffffffff;
      for (const b of data) c = CRC32[(c ^ b) & 255] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    }
    case 'crc32-mpeg2': {
      let c = 0xffffffff;
      for (const b of data) c = CRC32_MPEG[((c >>> 24) ^ b) & 255] ^ (c << 8);
      return c >>> 0;
    }
    case 'crc16-ccitt': {
      let c = 0xffff;
      for (const b of data) {
        c ^= b << 8;
        for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
      }
      return c;
    }
    case 'xor8': return data.reduce((a, b) => a ^ b, 0);
    case 'sum8': return data.reduce((a, b) => (a + b) & 0xff, 0);
    case 'sum16': return data.reduce((a, b) => (a + b) & 0xffff, 0);
    case 'sum32': return data.reduce((a, b) => (a + b) >>> 0, 0);
  }
}
