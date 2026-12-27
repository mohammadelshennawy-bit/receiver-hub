import { describe, expect, it, vi } from 'vitest';
import { classifyTitle } from '../scripts/watch/classify';
import { focusFromEnv, loadDevices, pickFocused } from '../scripts/watch/focus';
import { followMatch, followUpdate, matchesDevice, matchesTv, NO_WATCH, resolveFollowed } from '../src/core/follow';
import type { UpdateItem } from '../src/core/updates';
import { TV_BRANDS } from '../src/data/tv';
import { allDevices, sanitizeLocal } from '../src/store/app';

const devices = allDevices([]);
const dev = (id: string) => devices.find((d) => d.id === id)!;
const tv = (name: string) => TV_BRANDS.find((b) => b.name === name)!;
const item = (title: string, o: Partial<UpdateItem> = {}): UpdateItem => ({ id: title, title, kind: 'firmware', status: 'review', confidence: 1, detectedAt: '2026-12-26', url: 'https://x.com', sourceId: 's', sourceName: 'S', classifiedBy: 'rules', ...o });
const rec = (text: string) => ({ text, tv: false });

describe('S-Turbo وPlus وStarNet Turbo', () => {
  it('كل موديل لنفسه', () => {
    for (const t of ['سوفت سكوب تيربو', 'SCOPE_S-TURBO_2507L.bin', 'فلاشة Scope S Turbo']) expect([t, matchesDevice(dev('scope-s-turbo'), t)]).toEqual([t, 'exact']);
    for (const t of ['سكوب تيربو بلس', 'Scope S-Turbo Plus 2507L']) {
      expect(matchesDevice(dev('scope-s-turbo-plus'), t)).toBe('exact');
      expect(matchesDevice(dev('scope-s-turbo'), t)).toBe('near');
    }
    for (const t of ['ستارنت تربو', 'StarNet Turbo', 'channels turbo']) expect(matchesDevice(dev('scope-s-turbo'), t)).toBeNull();
  });
  it('ملف القنوات باسم المعالج يخص الجهاز، والسوفت لا', () => {
    const t = ['ملفات قنوات صن بلص داكى(2507-1507-1506) DK-TV-HV-T-F-G)(ثابـت ^متحـرك)', 'أحدث ملفات قنوات معالج صن بلص(DK-t-f-g-tv-07g-07a-1506hv)'];
    for (const id of ['scope-s-turbo', 'scope-s-turbo-plus', 'truman-tm-iwatch']) for (const x of t) {
      expect([id, matchesDevice(dev(id), x, true)]).toEqual([id, 'exact']);
      expect(matchesDevice(dev(id), x)).not.toBe('exact');
    }
    expect(matchesDevice(dev('scope-s-turbo'), 'صن بلص داكي كومبو 4 ميجا', true)).toBe('near');
    expect(matchesDevice(dev('foetec-hsp-v2'), t[0], true)).toBeNull();
  });
  it('كتابات مختلفة للموديل نفسه، دون خلطه بموديل قريب', () => {
    for (const t of ['سكوب اس تيربو', 'scope_s_turbo', 'اسكوب اس تربو']) expect([t, matchesDevice(dev('scope-s-turbo'), t)]).toEqual([t, 'exact']);
    expect(matchesDevice(dev('fortec-777-plus'), 'فورتيك 777 بلص')).toBe('exact');
    for (const t of ['فورتيك ستار 777', 'مونتاج hsp133 fortec 777']) expect([t, matchesDevice(dev('fortec-777-plus'), t, true)]).toEqual([t, 'near']);
  });
  it('تصنيف الفحص', () => {
    expect(classifyTitle('سوفت سكوب تربو 2507L')).toMatchObject({ brand: 'Scope', model: 'S-Turbo', chipset: '2507L' });
    expect(classifyTitle('سوفت Scope S-Turbo Plus')).toMatchObject({ brand: 'Scope', model: 'S-Turbo Plus' });
    const s = classifyTitle('ملف قنوات ستارنت تيربو');
    expect(s.brand).toBe('Starnet');
    expect(s.model).toBeUndefined();
  });
});

describe('المتابعة', () => {
  it('قبل الاختيار: الأجهزة الأساسية وما أضافه المستخدم وكل الشاشات', () => {
    const f = resolveFollowed(NO_WATCH, [...devices, { ...dev('sunplus-2507l'), id: 'mine', priority: 60 }], ['mine']);
    expect(f.devices.map((d) => d.id)).toEqual(['sunplus-dk', 'truman-tm-iwatch', 'scope-s-turbo', 'scope-s-turbo-plus', 'fortec-777-plus', 'foetec-hsp-v2', 'sunplus-2507l', 'mine']);
    expect(followMatch(f, rec('سوفت سيناتور جودزيلا'))).toBeNull();
    expect(followMatch(f, { text: 'شاشات أي ماركة', tv: true })).toBe('exact');
  });
  it('بعد الاختيار: المحدد فقط', () => {
    const f = resolveFollowed({ ...NO_WATCH, chosen: true, devices: ['truman-tm-iwatch'], brands: ['Senator'], tvs: ['Tornado'] }, devices);
    expect(followMatch(f, rec('سوفت سيناتور جودزيلا'))).toBe('exact');
    expect(followMatch(f, rec('Truman TM-1K'))).toBe('near');
    expect(followMatch(f, rec('SCOPE S-Turbo'))).toBeNull();
    expect(followMatch(f, { text: 'شاشات توشيبا وتورنيدو', tv: true })).toBe('exact');
    expect(followMatch(f, { text: 'شاشات سامسونج', tv: true })).toBeNull();
    // ملف شاشة لا يُنسب إلى ريسيفر
    expect(followUpdate(f, item('Truman TM-iWatch', { kind: 'tv' }))).toBeNull();
  });
  it('سوفت ماركة أخرى بنفس المعالج لا يظهر، وملف قنواتها يظهر كقريب', () => {
    const f = resolveFollowed(NO_WATCH, devices);
    const other = { brand: 'Senator', chipset: '2507L' };
    expect(followUpdate(f, item('Senator_9900_2507L.bin', other))).toBeNull();
    expect(followUpdate(f, item('Senator_9900_2507L.bin', { ...other, kind: 'channels' }))).toBe('near');
    expect(followUpdate(f, item('SCOPE_S_MINI_2507L.bin', { brand: 'Scope' }))).toBe('near');
    expect(followUpdate(f, item('FORTEC 666', { brand: 'Fortec' }))).toBe('near');
  });
  it('أسماء الشاشات كلمات كاملة', () => {
    expect(matchesTv(tv('LG'), 'شاشات LG')).toBe(true);
    expect(matchesTv(tv('ATA'), 'data channel')).toBe(false);
  });
  it('إعدادات قديمة أو تالفة تُقرأ بلا خطأ', () => {
    expect(sanitizeLocal({ watch: { chipsets: ['1506T'], brands: ['Truman'] } }).watch).toEqual({ chipsets: ['1506T'], brands: ['Truman'], devices: [], tvs: [], chosen: false });
    expect(sanitizeLocal({ watch: { devices: [1, 'a'], chosen: 'yes' } }).watch).toMatchObject({ devices: ['a'], chosen: false });
  });
});

describe('إشعارات الفحص اليومي', () => {
  const list = [item('سوفت سيناتور'), item('SCOPE_S_MINI_2507X.bin'), item('Truman TM-iWatch'), item('شاشات سامسونج', { kind: 'tv' })];
  const run = (env: Record<string, string>) => pickFocused(list, focusFromEnv(env, loadDevices())).map((x) => x.item.title);
  it('الأساسي افتراضيًا، والموديل نفسه قبل القريب', () => expect(run({})).toEqual(['Truman TM-iWatch', 'شاشات سامسونج', 'SCOPE_S_MINI_2507X.bin']));
  it('حصر بالاسم أو كل شيء', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(run({ WATCH_DEVICES: 'senator, typo' })).toEqual(['سوفت سيناتور']);
    expect(warn).toHaveBeenCalledOnce();
    expect(run({ WATCH_DEVICES: 'all' })).toHaveLength(4);
  });
});
