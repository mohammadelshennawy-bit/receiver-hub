import { describe, expect, it } from 'vitest';
import { parseBinary } from '../src/core/binary/engine';
import { canDownload, runSafetyGate } from '../src/core/export/safety';
import type { ExportContext } from '../src/core/export/types';
import { BUILTIN_DEVICES, parseProfileJson } from '../src/profiles/registry';
import { deviceLabel, pickDevice } from '../src/profiles/pick';
import { ADAPTER_IDS } from '../src/core/export/adapters';
import { CRC_PROFILE, DB15, HSP, handmadeDb15 } from './helpers';

const dev = (id: string) => BUILTIN_DEVICES.find((d) => d.id === id)!;
const ID = { chipset: '1506T', flashMB: 4, hardwareId: 'HW-1' };
const ctx = (over: Partial<ExportContext> = {}): ExportContext => {
  const bytes = handmadeDb15();
  return { db: parseBinary(DB15, bytes).db, device: dev('truman-tm-iwatch'), target: ID, origin: ID, reference: { name: 'db.bin', bytes, profile: DB15 }, ...over };
};
const sev = (c: ExportContext, id: string) => runSafetyGate(c).checks.find((x) => x.id === id)?.severity;

describe('بوابة الأمان', () => {
  it('جهاز مطابق: تحذيرات فقط، ولا تنزيل دون إقرار', () => {
    const g = runSafetyGate(ctx());
    expect(g.level).toBe('warn'); // HEVC + لم يُختبر على جهاز
    expect(sev(ctx(), 'roundtrip')).toBe('pass');
    expect(canDownload(g, false, '', 'TM-iWatch')).toBe(false);
    expect(canDownload(g, true, '', 'TM-iWatch')).toBe(true);
  });
  it.each([
    ['chipset', { chipset: '1506F' }], ['flash', { flashMB: 8 }], ['hwid', { hardwareId: 'HW-2' }],
  ])('اختلاف %s يتطلب كتابة اسم الموديل', (id, diff) => {
    const c = ctx({ origin: { ...ID, ...diff } });
    expect(sev(c, id)).toBe('confirm');
    const g = runSafetyGate(c);
    expect(canDownload(g, true, '', 'TM-iWatch')).toBe(false);
    expect(canDownload(g, true, 'tm-iwatch', 'TM-iWatch')).toBe(true);
  });
  it('يمنع نهائيًا بلا مرجع، وبصيغة غير مقبولة، وبمعالج غير محدد', () => {
    for (const c of [ctx({ reference: null }), ctx({ target: { ...ID, chipset: '' } }), ctx({ reference: { name: 'x', bytes: new Uint8Array(64), profile: CRC_PROFILE } }), ctx({ reference: { name: 'x', bytes: new Uint8Array(64), profile: DB15 } })]) {
      const g = runSafetyGate(c);
      expect(g.level).toBe('block');
      expect(g.result).toBeNull();
      expect(canDownload(g, true, 'TM-iWatch', 'TM-iWatch')).toBe(false);
    }
  });
  it('يمنع تجاوز سعة الجهاز', () => {
    const c = ctx();
    c.db = { ...c.db, channels: Array.from({ length: 6000 }, () => c.db.channels[0]) };
    expect(sev(c, 'limit')).toBe('block');
  });
  it('2507L يقبل HEVC بلا تحذير و1506 يحذّر', () => {
    expect(sev(ctx(), 'hevc')).toBe('warn');
    const id = { chipset: '2507L', flashMB: 8, hardwareId: 'A' };
    expect(sev(ctx({ device: dev('sunplus-2507l'), target: id, origin: id }), 'hevc')).toBeUndefined();
  });
  it('ملف HSP V3 لجهاز HSP V2 يتطلب تأكيدًا', () => {
    const bytes = handmadeDb15(92, 32);
    const c = ctx({ device: dev('foetec-hsp-v2'), db: parseBinary(HSP, bytes).db, reference: { name: 'db.bin', bytes, profile: HSP } });
    expect(sev(c, 'hsp')).toBe('pass');
    c.reference!.name = 'Vanilla_HSP_V3.bin';
    expect(sev(c, 'hsp')).toBe('confirm');
    const v1 = handmadeDb15(88, 32);
    expect(sev({ ...c, db: parseBinary(HSP, v1).db, reference: { name: 'db.bin', bytes: v1, profile: HSP } }, 'group')).toBe('block');
  });
  it('S-Turbo وPlus: داكي 2507L مقبول وفانيلا مرفوض', () => {
    const id = { chipset: '2507L', flashMB: 16, hardwareId: 'A' };
    for (const d of ['scope-s-turbo', 'scope-s-turbo-plus']) {
      const c = ctx({ device: dev(d), target: id, origin: id });
      expect(runSafetyGate(c).level).toBe(d === 'scope-s-turbo' ? 'pass' : 'warn'); // S-Turbo وحده جُرّب على جهاز
      const hsp = handmadeDb15(92, 32);
      expect(sev({ ...c, reference: { name: 'x', bytes: hsp, profile: HSP } }, 'format')).toBe('block');
      const ms = handmadeDb15(96);
      expect(sev({ ...c, db: parseBinary(DB15, ms).db, reference: { name: 'x', bytes: ms, profile: DB15 } }, 'dk')).toBe('confirm');
    }
  });
  it('يصرّح بما لن يُكتب وبالأسماء المختصرة', () => {
    const c = ctx();
    c.db.channels[0] = { ...c.db.channels[0], lock: true, name: 'م'.repeat(50) };
    expect(sev(c, 'fields')).toBe('warn');
    expect(sev(c, 'names')).toBe('warn');
    expect(sev(c, 'verify')).toBe('pass');
  });
});

describe('ملفات التعريف', () => {
  it('كل الأجهزة المدمجة تشير إلى محولات وصيغ مسجلة', () => {
    expect(BUILTIN_DEVICES.length).toBeGreaterThanOrEqual(5);
    for (const d of BUILTIN_DEVICES) expect(ADAPTER_IDS).toContain(d.adapter.id);
  });
  it('تعيد أخطاء واضحة لملف تعريف ناقص', () => {
    const r = parseProfileJson('{"id":"Bad Id","manufacturer":"Nova"}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/model/);
  });
});

describe('إعداد جاهز لمجموعة أجهزة', () => {
  const NONE = { chipset: '', flashMB: null, hardwareId: '' };
  const dk = dev('sunplus-dk');
  it('اختيار واحد يكفي، ويبقى الإقرار مطلوبًا', () => {
    const c = ctx({ device: dk, target: NONE, origin: NONE });
    const g = runSafetyGate(c);
    expect(g.checks.filter((x) => x.severity === 'block' || x.severity === 'confirm')).toEqual([]);
    expect(sev(c, 'group')).toBe('pass');
    expect(canDownload(g, false, '', dk.model)).toBe(false);
    expect(canDownload(g, true, '', dk.model)).toBe(true);
    // بقية الأجهزة كما هي: بلا معالج يتوقف التصدير
    expect(runSafetyGate(ctx({ target: NONE, origin: NONE })).level).toBe('block');
  });
  it('يرفض تركيبًا آخر: مالتي ستريم وفانيلا', () => {
    const ms = handmadeDb15(96);
    expect(sev(ctx({ device: dk, target: NONE, origin: NONE, db: parseBinary(DB15, ms).db, reference: { name: 'x', bytes: ms, profile: DB15 } }), 'group')).toBe('block');
    expect(runSafetyGate(ctx({ device: dk, target: NONE, origin: NONE, reference: { name: 'x', bytes: handmadeDb15(), profile: HSP } })).result).toBeNull();
  });
  it('HSP V2: اختيار واحد بأي من الاسمين، ويرفض HSP V1 وداكي', () => {
    const v2 = handmadeDb15(92, 32), v1 = handmadeDb15(88, 32), db = parseBinary(HSP, v2).db;
    for (const id of ['fortec-777-plus', 'foetec-hsp-v2']) {
      const c = ctx({ device: dev(id), target: NONE, origin: NONE, db, reference: { name: 'db.bin', bytes: v2, profile: HSP } });
      const g = runSafetyGate(c);
      expect(g.level).toBe('warn');
      expect(g.result).not.toBeNull();
      expect(sev({ ...c, db: parseBinary(HSP, v1).db, reference: { name: 'db.bin', bytes: v1, profile: HSP } }, 'group')).toBe('block');
      expect(runSafetyGate(ctx({ device: dev(id), target: NONE, origin: NONE })).result).toBeNull();
      expect([...dev(id).group!.fileNames].sort()).toEqual(['Foetec_sunplus HSP V2', 'Fortec 777 plus HSP06TV1S4']);
    }
    // جهاز أسبق في القائمة يقبل الصيغة لا يسبق الإعداد الجاهز
    expect(pickDevice([dev('sunplus-2507l'), dev('fortec-777-plus')], null, { template: v2, profile: HSP }).id).toBe('fortec-777-plus');
  });
  it('يُقترح للملف المناسب، واختيار المستخدم أولًا', () => {
    const list = [dk, dev('truman-tm-iwatch'), dev('foetec-hsp-v2')];
    const file = { template: handmadeDb15(), profile: DB15 };
    expect(pickDevice(list, null, file).id).toBe('sunplus-dk');
    expect(pickDevice(list, null, { ...file, profile: HSP }).id).not.toBe('sunplus-dk');
    expect(pickDevice(list, 'truman-tm-iwatch', file).id).toBe('truman-tm-iwatch');
    expect(deviceLabel(dk)).toBe('صن بلص داكى (2507-1507-1506) (DK-TV-HV-T-F-G) SunPlus');
  });
});
