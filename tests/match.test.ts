import { expect, it } from 'vitest';
import { allDevices, matchesDevice } from '../src/store/app';

const dev = (id: string) => allDevices([]).find((d) => d.id === id)!;
it('سوفت موديل آخر من نفس الماركة لا يُنسب إلى الجهاز', () => {
  expect(matchesDevice(dev('truman-tm-iwatch'), 'TRUMAN_TM_1K_1506HV_512M_4M.bin Truman TM-1K')).toBe('near');
  expect(matchesDevice(dev('truman-tm-iwatch'), 'فلاشة رسيفر TRUMAN TM iWatch')).toBe('exact');
  expect(matchesDevice(dev('fortec-777-plus'), 'سوفت محدث رسيفر FORTEC 777 PLUS MINI HD')).toBe('exact');
  expect(matchesDevice(dev('fortec-777-plus'), 'فيجا 777 بلص vega v-777 plus')).toBeNull();
  expect(matchesDevice(dev('scope-s-turbo'), 'SCOPE_S_MINI_2507L.bin')).toBe('near');
  expect(matchesDevice(dev('sunplus-2507l'), 'صن بلص مالتي ستريم Multistream DK_V3 معالج 2517D')).toBe('near');
});
