import { describe, expect, it } from 'vitest';
import { decodeDvbField, decodeTextFile, encodeDvbField, encodeText, truncateToBytes } from '../src/core/encoding';

describe('ترميز الأسماء', () => {
  it('ISO-8859-6 مع محدد 0x02 وصفر نهاية', () => {
    const e = encodeDvbField('القرآن الكريم', 42);
    expect(e.field[0]).toBe(0x02);
    expect(e.field[41]).toBe(0);
    expect(decodeDvbField(e.field)).toBe('القرآن الكريم');
    expect(e.truncated).toBe(false);
  });
  it('يقص العربية على حد البايتات ويترك مكانًا للمحدد والصفر', () => {
    const e = encodeDvbField('م'.repeat(60), 42);
    expect(e.truncated).toBe(true);
    expect(e.written.length).toBe(40);
    expect(e.field[41]).toBe(0);
  });
  it('اللاتيني يتسع لـ 41 حرفًا بلا محدد', () => {
    expect(encodeDvbField('A'.repeat(41), 42).truncated).toBe(false);
    expect(encodeDvbField('A'.repeat(42), 42).written.length).toBe(41);
  });
  it('لا يفصل التشكيل عن حرفه عند القص', () => {
    // 3 حروف مشكّلة = 6 بايت؛ 3 بايت تتسع لحرف واحد بتشكيله، ولا يبقى حرف مبتور
    expect(truncateToBytes('مَصَرَ', 3, 'iso-8859-6')).toBe('مَ');
  });
  it('لا يقطع حرف UTF-8 متعدد البايتات', () => {
    const t = truncateToBytes('مصر HD', 5, 'utf-8');
    expect(t).toBe('مص');
    expect(encodeText(t, 'utf-8').bytes.length).toBe(4);
  });
  it('يحافظ على محدد UTF-8 الموجود في الحقل', () => {
    const cur = new Uint8Array(42); cur[0] = 0x15; cur[1] = 65;
    const e = encodeDvbField('ناشيونال', 42, cur);
    expect(e.field[0]).toBe(0x15);
    expect(decodeDvbField(e.field)).toBe('ناشيونال');
  });
  it('يوحّد الأرقام العربية والحروف الفارسية', () => {
    const e = encodeDvbField('کیدز ٢', 42);
    expect(e.unmapped).toEqual([]);
    expect(e.written).toBe('كيدز 2');
  });
  it('يبلّغ عن الحروف غير المدعومة بدل كتابتها خطأً', () => {
    const e = encodeDvbField('مصر 📺', 42);
    expect(e.unmapped).toEqual(['📺']);
    expect(e.written).toBe('مصر');
  });
  it('يكشف ترميز الملفات النصية', () => {
    expect(decodeTextFile(encodeText('قناة', 'windows-1256').bytes)).toEqual({ text: 'قناة', encoding: 'windows-1256' });
    expect(decodeTextFile(encodeText('قناة', 'utf-8').bytes).encoding).toBe('utf-8');
    expect(decodeTextFile(Uint8Array.from([0xff, 0xfe, ...encodeText('قناة', 'utf-16le').bytes]))).toEqual({ text: 'قناة', encoding: 'utf-16le' });
  });
});
