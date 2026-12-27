import { describe, expect, it } from 'vitest';
import { FormatError, injectBinary, parseBinary, verifyChecksum } from '../src/core/binary/engine';
import { equalBytes, writeInt } from '../src/core/bytes';
import { checksum } from '../src/core/checksum';
import { importFile } from '../src/core/formats/import';
import { removeTransponders } from '../src/core/ops/cleanup';
import { CRC_PROFILE, DB15, HSP, handmadeDb15 } from './helpers';

const ascii = (s: string) => new TextEncoder().encode(s);

describe('checksum', () => {
  it('يطابق القيم المعيارية لـ "123456789"', () => {
    const d = ascii('123456789');
    expect(checksum('crc32', d)).toBe(0xcbf43926);
    expect(checksum('crc32-mpeg2', d)).toBe(0x0376e6e7);
    expect(checksum('crc16-ccitt', d)).toBe(0x29b1);
    expect(checksum('sum8', d)).toBe(0xdd);
    expect(checksum('xor8', d)).toBe(0x31);
  });
});

describe('Sunplus db15', () => {
  it.each([92, 96, 100, 104])('دوران كامل بايتًا ببايت لسجل %i', (size) => {
    const src = handmadeDb15(size);
    const { db, info } = parseBinary(DB15, src);
    expect(info.recordSize).toBe(size);
    expect(info.recordKnown).toBe(size <= 100);
    expect(equalBytes(injectBinary(DB15, src, db).bytes, src)).toBe(true);
  });

  it.each([[88, 32, 'HSP V1'], [92, 32, 'HSP V2'], [92, 36, 'Normal DK-OTP']])('يميز النسخة من الحجم: %i/%i هي %s', (size, tp, label) => {
    const src = handmadeDb15(size, tp);
    for (const profiles of [[DB15, HSP], [HSP, DB15]]) {
      const r = importFile('db.bin', src, profiles);
      expect(r.binary!.info.recordLabel).toBe(label);
      expect(equalBytes(injectBinary(r.binary!.profile, src, r.db).bytes, src)).toBe(true);
    }
  });

  it('يقرأ الحقول ويعزل بتات PID', () => {
    const { db } = parseBinary(DB15, handmadeDb15());
    expect(db.satellites.map((s) => s.position)).toEqual([-7, 26]);
    expect(db.transponders.map((t) => `${t.freq}${t.pol}`)).toEqual(['11766H', '11747V', '12284V']);
    expect(db.channels.map((c) => c.name)).toEqual(['One', 'مصر', 'Pay HD', 'Beyond', 'Radio']);
    expect(db.channels.map((c) => c.scrambled)).toEqual([false, false, true, false, false]);
    expect(db.channels.map((c) => c.codec)).toEqual(['mpeg2', 'h264', 'h264', 'hevc', 'unknown']);
    expect([db.channels[0].vpid, db.channels[0].apid, db.channels[0].pmt]).toEqual([1302, 1303, 1300]);
    expect(db.channels[4].kind).toBe('radio');
  });

  it('إعادة التسمية تلمس حقل الاسم فقط', () => {
    const src = handmadeDb15();
    const { db } = parseBinary(DB15, src);
    db.channels[0] = { ...db.channels[0], name: 'قناة مصر' };
    const { bytes, report } = injectBinary(DB15, src, db);
    const start = 24 + 2 * 36 + 3 * 36;
    const diff = [...bytes].flatMap((v, i) => (v === src[i] ? [] : [i]));
    expect(diff.length).toBeGreaterThan(0);
    expect(diff.every((i) => i >= start + 2 && i < start + 44)).toBe(true);
    expect(bytes[start + 2]).toBe(0x02);
    expect(parseBinary(DB15, bytes).db.channels[0].name).toBe('قناة مصر');
    expect(report).toMatchObject({ edited: 1, untouched: 9, created: 0, removed: 0 });
  });

  it('تغيير القيمة يحفظ البتات العليا المجاورة', () => {
    const src = handmadeDb15();
    const { db } = parseBinary(DB15, src);
    db.channels[0] = { ...db.channels[0], vpid: 999, scrambled: true };
    const { bytes } = injectBinary(DB15, src, db);
    const at = 24 + 5 * 36;
    expect(bytes[at + 56] | (bytes[at + 57] << 8)).toBe(0x4000 | 999);
    expect(bytes[at + 53]).toBe(0x43 | 0x10);
  });

  it('إعادة الترتيب تنقل السجلات كاملة', () => {
    const src = handmadeDb15();
    const { db } = parseBinary(DB15, src);
    db.channels = [db.channels[3], db.channels[0], db.channels[1], db.channels[2], db.channels[4]];
    const { bytes } = injectBinary(DB15, src, db);
    const at = 24 + 5 * 36;
    expect(equalBytes(bytes.slice(at, at + 92), src.slice(at + 3 * 92, at + 4 * 92))).toBe(true);
    expect(bytes.length).toBe(src.length);
  });

  it('حذف تردد يعيد ترقيم فهارس القنوات', () => {
    const src = handmadeDb15();
    const parsed = parseBinary(DB15, src).db;
    const db = removeTransponders(parsed, new Set([parsed.transponders[0].id]));
    const back = parseBinary(DB15, injectBinary(DB15, src, db).bytes).db;
    const tp = new Map(back.transponders.map((t) => [t.id, t.freq]));
    expect(back.channels.map((c) => [c.name, tp.get(c.tpId!)])).toEqual([['مصر', 11747], ['Pay HD', 11747], ['Beyond', 12284]]);
  });

  it('يرفض الملفات التالفة ونسخ الفلاش', () => {
    const src = handmadeDb15();
    const code = (d: Uint8Array) => { try { parseBinary(DB15, d); return 'ok'; } catch (e) { return (e as FormatError).code; } };
    expect(code(src.slice(0, -3))).toBe('size-mismatch');
    expect(code(src.slice(0, 100))).toBe('truncated');
    expect(code(ascii('nothing to see here, not a db'))).toBe('magic');
    const huge = src.slice(); writeInt(huge, 12, 'u32', 'little', 0xffffffff);
    expect(code(huge)).toBe('counts');
    const flash = new Uint8Array(4 * 1024 * 1024); flash.set(src);
    expect(code(flash)).toBe('flash-dump');
  });

  it('يرفض .abs و.fdu و.udf بلا ملف تعريف بدل التخمين', () => {
    const junk = Uint8Array.from({ length: 500 }, (_, i) => (i * 37) & 255);
    for (const n of ['a.abs', 'b.fdu', 'c.udf']) expect(() => importFile(n, junk, [DB15])).toThrow(/Binary Profile/);
  });

  it('ترميز الاستيراد المختار لا يغيّر أي بايت عند الحقن', () => {
    const src = handmadeDb15();
    src.set([0xe3, 0xd5, 0xd1, 0], 24 + 5 * 36 + 2); // «مصر» بترميز Windows-1256 بلا محدد
    const r = importFile('db.bin', src, [DB15], 'windows-1256');
    expect(r.db.channels[0].name).toBe('مصر');
    expect(equalBytes(injectBinary(r.binary!.profile, src, r.db).bytes, src)).toBe(true);
  });
});

describe('صيغة بـ CRC32 وFooter وPadding', () => {
  const template = () => {
    const b = new Uint8Array(512).fill(0xff);
    b.fill(0, 0, 32); b.set([0xca, 0xfe, 0, 1, 0, 9]);
    b.set([1, 2, 3, 4], 504); // تذييل
    b[20] = 0x77; // بايت محمي في الترويسة
    const put = (at: number, s: string, n: number) => { b.fill(0, at, at + n); b.set(ascii(s), at); };
    writeInt(b, 8, 'u16', 'big', 1); writeInt(b, 10, 'u16', 'big', 1); writeInt(b, 12, 'u16', 'big', 2);
    put(32, 'Nilesat', 20); writeInt(b, 48, 'u16', 'big', 70); b[50] = 1;
    b.fill(0, 52, 60); writeInt(b, 52, 'u16', 'big', 11766); writeInt(b, 54, 'u16', 'big', 27500);
    for (const [i, n] of ['Alpha', 'Beta'].entries()) { put(60 + i * 32, n, 32); writeInt(b, 82 + i * 32, 'u16', 'big', i + 1); b[86 + i * 32] = 0x80; }
    writeInt(b, 508, 'u32', 'big', checksum('crc32', b.subarray(0, 504)));
    return b;
  };

  it('يعيد حساب CRC32 ويحفظ الحجم والتذييل', () => {
    const src = template();
    const { db } = parseBinary(CRC_PROFILE, src);
    expect(equalBytes(injectBinary(CRC_PROFILE, src, db).bytes, src)).toBe(true);
    db.channels = [{ ...db.channels[1], name: 'Gamma', lock: true, favs: 0x8001 }];
    const { bytes, report } = injectBinary(CRC_PROFILE, src, db);
    expect(bytes.length).toBe(512);
    expect(verifyChecksum(CRC_PROFILE, bytes)).toBe(true);
    expect([...bytes.slice(504, 508)]).toEqual([1, 2, 3, 4]);
    expect(bytes[20]).toBe(0x77);
    expect(bytes.slice(92, 124).every((x) => x === 0xff)).toBe(true);
    expect(bytes[86]).toBe(0x81);
    expect(report.checksum.value).not.toBe(undefined);
    expect(parseBinary(CRC_PROFILE, bytes).db.channels[0]).toMatchObject({ name: 'Gamma', lock: true, skip: false, favs: 0x8001 });
  });

  it('يرفض المرجع إن لم يطابق الـ Checksum', () => {
    const bad = template(); bad[60] ^= 1;
    expect(() => parseBinary(CRC_PROFILE, bad)).toThrow(/Checksum/);
  });

  it('يرفض تجاوز مساحة المرجع', () => {
    const src = template();
    const { db } = parseBinary(CRC_PROFILE, src);
    db.channels = Array.from({ length: 20 }, () => db.channels[0]);
    expect(() => injectBinary(CRC_PROFILE, src, db)).toThrow(/أكبر من المساحة/);
  });
});
