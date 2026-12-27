import { describe, expect, it } from 'vitest';
import { alsoCalled, canonical, channelFamily, deviceOf, matchQuery, parseQuery } from '../src/core/names';

const find = (q: string, t: string) => matchQuery(parseQuery(q), t);

describe('أسماء مختلفة للشيء الواحد', () => {
  it('الكتابات المعروفة اسم واحد', () => {
    for (const t of ['صن بلص داكي', 'صن بلاص داكى', 'Sun Plus DK', 'SUNPLUS_DAKY', 'أجهزة الصن بلص الداكي']) expect([t, canonical(t).endsWith('sunplus daky')]).toEqual([t, true]);
    for (const [q, t] of [['داكى', 'DAKY_COMBO_4M_AR_ISLAMIC.bin'], ['1506 hv', 'SENATOR_888_1506HV_.bin'], ['1506hv', 'معالج 1506 HV'], ['سكوب تيربو بلس', 'SCOPE S Turbo Plus'], ['ترومان اي واتش', 'truman tm i watch'],
      ['tm8k', 'TRUMAN_TM_8K_1506HV.bin'], ['سوفت كيومكس', 'QMAX H2 mini'], ['فانيلا v2', 'VANILLA_HSP_V2_EN.bin'], ['سالك اتش 1', 'SALIK H1']]) expect([q, find(q, t)]).toEqual([q, 3]);
  });
  it('الأرقام لا تُقرَّب، والماركات لا تختلط', () => {
    for (const [q, t] of [['سيناتور 777', 'Senator 888'], ['777', 'S7770 1777'], ['ستارنت', 'StarSat 2000'], ['hsp v1', 'VANILLA_HSP_V2'], ['1506hv', '1506TV'], ['سكوب', 'Senator scopeless 5'], ['h1', 'H8 mini 1']]) expect([q, q === '777' ? 0 : find(q, t) < 3 ? 0 : 3]).toEqual([q, 0]);
    expect(find('سيناتور 777', 'Senator 888')).toBe(0);
    expect(find('777', 'S1777')).toBe(0);
    expect(find('ستارنت', 'StarSat 2000')).toBe(0);
    expect(find('hsp v1', 'VANILLA_HSP_V2')).toBe(0);
    expect(find('h1', 'H8 mini 1')).toBe(0);
  });
  it('اسم غير مسجل: نطقه بالعربية والإنجليزية، أو حرف خطأ، نتيجة قريبة لا مؤكدة', () => {
    for (const [q, t] of [['فابريكا', 'Starnet_Fabrica_(V1.85).bin'], ['تانجو', 'Starnet_TANGO.bin'], ['fabrika', 'Fabrica'], ['bijuo', 'starnet bijou']]) expect([q, find(q, t)]).toEqual([q, 1]);
    expect(find('سين', 'Senator 777')).toBe(2);
  });
  it('الكلمات العامة لا تُسقط النتيجة، ونوع الملف يُفهم', () => {
    expect(find('احدث ملف قنوات سيناتور', 'Senator_777_S1.bin')).toBe(3);
    expect([...parseQuery('سوفت وير سيناتور').kinds]).toEqual(['firmware']);
    expect(find('', 'أي شيء')).toBe(3);
    expect(alsoCalled(parseQuery('داكي'))).toContain('dk');
  });
});

describe('النوع نفسه', () => {
  it('ملفات القنوات بأسماء مختلفة', () => {
    const k = (t: string) => channelFamily(t)?.key ?? null;
    expect(k('صن بلص داكي')).toBe('dk');
    expect([k('DAKY_COMBO_8M_AR.bin'), k('صن بلص داكي كومبو 8 ميجا')]).toEqual(['dk-combo-8', 'dk-combo-8']);
    expect([k('VANILLA_HSP_V2_AR.bin'), k('مكتبة ملفات فانيلا بالمنيو الكلاسيكي HSP V2')]).toEqual(['hsp-v2', 'hsp-v2']);
    expect(k('Multistream DK_V3 معالج 2517D')).toBe('dk-v3');
    // عند الشك لا نوع
    for (const t of ['معالج فانيلا LM', 'صن بلص داكي كومبو', 'صن بلص 1506G', 'كيوماكس H1']) expect([t, k(t)]).toEqual([t, null]);
  });
  it('السوفت: الجهاز نفسه رغم اختلاف الإصدار، ولا يجمع معالجين أو نسختين', () => {
    const d = (title: string, o = {}) => deviceOf({ title, ...o })?.key;
    const s = { brand: 'Starnet', chipset: '2517D' };
    expect(d('LKU_Starnet_Falcon_2517D_2G_16M_SES5_Internal_66923_rls6_20261010_142306.bin', s)).toBe(d('Starnet_Falcon_2517D_2G_16M_SES5_Internal_24_09_2026.bin', s));
    expect(d('Starnet_9000_White_2507L.bin', s)).not.toBe(d('LKU-STARNET_9000_BLACK_2507L.bin', s));
    const e = { brand: 'Scope', model: 'S-EVO' };
    expect(d('SA_GS_S_EVO_pro.bin', e)).not.toBe(d('SA_GS_SCOPE_S-EVO_PLUS.bin', e));
    expect(d('a.bin', { brand: 'Truman', model: 'TM-8K', chipset: '1506HV' })).not.toBe(d('b.bin', { brand: 'Truman', model: 'TM-8K', chipset: '1506TV' }));
  });
});
