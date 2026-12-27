import { describe, expect, it } from 'vitest';
import type { UpdateItem } from '../src/core/updates';
import { classifyTitle, compatOf, findVersion, isRelevant } from '../scripts/watch/classify';
import { canonicalUrl, detectNew, type Candidate } from '../scripts/watch/diff';
import { crawlDelay, decodeBody, parseFeed, parseFolder, parseReceiver, parseTemplates, robotsAllows } from '../scripts/watch/fetchers';

describe('تصنيف العناوين', () => {
  it('عناوين حقيقية من السوق', () => {
    expect(classifyTitle('ملف قنوات لأجهزة الناشير Sunplus 1506 الأشباه - ديسمبر 2026')).toMatchObject({ chipset: '1506', kind: 'channels', version: '2026-12' });
    expect(classifyTitle('Foetec_sunplus HSP V2_7May2026 ملف قنوات')).toMatchObject({ brand: 'Fortec', model: 'Sunplus HSP V2', version: '2026-05-07' });
    expect(classifyTitle('سوفت تحويل FORTEC 777 PLUS')).toMatchObject({ brand: 'Fortec', model: '777 PLUS', kind: 'firmware' });
    expect(classifyTitle('فلاشه رسيفر TRUMAN.TM iwatch الجديد 1506HV')).toMatchObject({ brand: 'Truman', model: 'TM-iWatch', chipset: '1506HV', kind: 'flash-dump' });
    expect(classifyTitle('ملف قنوات 1506T-1506F-2507L').notes).toMatch(/1506F/);
  });
  it('استخراج الإصدار', () => {
    expect(findVersion('صن بلاص 8/10/2026')).toBe('2026-10-08');
    expect(findVersion('soft v2.10.3')).toBe('2.10.3');
    expect(findVersion('٢٠٢٦/١٢/١٠')).toBe('2026-12-10');
    expect(findVersion('HSP V2')).toBeUndefined();
    expect(findVersion('45/45/2026')).toBeUndefined();
  });
  it('يستبعد ما لا يخص الريسيفرات', () => {
    const rel = (t: string) => isRelevant(t, classifyTitle(t));
    expect(rel('أفضل قنوات يوتيوب للأطفال')).toBe(false);
    expect(rel('ملف قنوات صن بلص 2026')).toBe(true);
  });
  it('«موثق» للمصدر الرسمي فقط، والفلاشة تحذير دائمًا', () => {
    const c = { kind: 'channels', brand: 'Truman', model: 'TM-iWatch', confidence: 0.9 } as const;
    expect(compatOf(c, 'official')).toBe('verified');
    expect(compatOf(c, 'community')).toBe('review');
    expect(compatOf({ ...c, kind: 'flash-dump' }, 'official')).toBe('flash-warning');
    expect(compatOf({ ...c, kind: 'firmware' }, 'community')).toBe('flash-warning');
  });
});

describe('أسماء ملفات السوفت', () => {
  it('الموديل والمعالج والفلاش والتاريخ من اسم الملف', () => {
    expect(classifyTitle('TRUMAN_TM_8K_1506TV_512M_4M_SVT12_60934_rls6_20250711_091252.bin', { kind: 'firmware' })).toMatchObject({ brand: 'Truman', model: 'TM-8K', chipset: '1506TV', flashMB: 4, version: '2025-07-11', kind: 'firmware' });
    expect(classifyTitle('SA_GS_S_EVO_pro_2517DA_SDS7_2G_16M_20260604.bin', { kind: 'firmware', brand: 'Scope' })).toMatchObject({ brand: 'Scope', model: 'S-EVO', chipset: '2517DA', flashMB: 16, version: '2026-06-04' });
    expect(classifyTitle('G-king_V120_22092026.bin', { kind: 'firmware' })).toMatchObject({ brand: 'Scope', model: 'G-King', version: '2026-09-22' });
    expect(classifyTitle('faergpashe_1506_HV_Local_KU.bin', { kind: 'firmware' }).chipset).toBe('1506HV');
    expect(classifyTitle('db.bin', { kind: 'channels', context: 'ستار تراك SRT-5600 معالج HSP06FV1S4' }).chipset).toBe('1506FV');
  });
  it('رقم ملتصق بالمعالج، وتاريخ بفواصل سفلية، وملفات ليست سوفت', () => {
    expect(classifyTitle('51506HV_512M_4M_F452FF000000.bin', { kind: 'firmware', context: '1506TV_HV' }).chipset).toBe('1506HV');
    expect(classifyTitle('LKU-Senator_9900_Magic_2517L_1G_16M.bin', { kind: 'firmware', context: '2507' }).chipset).toBe('2517L');
    expect(classifyTitle('Starnet_Falcon_2517D_2G_16M_SES5_Internal_24_09_2026.bin', { kind: 'firmware' }).version).toBe('2026-09-24');
    for (const t of ['New Document.doc', 'سر نجاح شحن الفلاشة وتوافق السوفت وير']) expect(isRelevant(t, classifyTitle(t, { kind: 'firmware' }), true)).toBe(false);
  });
  it('أسئلة الأعضاء ليست تحديثات', () => {
    expect(isRelevant('ممكن سوفت ترومان 1506TV', classifyTitle('ممكن سوفت ترومان 1506TV'), true)).toBe(false);
    expect(isRelevant('احدث ملف قنوات ترومان', classifyTitle('احدث ملف قنوات ترومان'), true)).toBe(true);
  });
});

describe('كشف الجديد', () => {
  const c = (o: Partial<Candidate> = {}): Candidate => ({ title: 'ملف قنوات 1506T يناير', url: 'https://x.com/a', kind: 'channels', status: 'review', confidence: 0.6, sourceId: 's', sourceName: 'S', classifiedBy: 'rules', chipset: '1506T', version: '2026-01', ...o });
  const T = '2026-01-02T00:00:00Z';
  it('لا يكرر الصفحة نفسها ولو اختلف شكل الرابط', () => {
    const [a] = detectNew([], [c()], T);
    expect(detectNew([a], [c({ url: 'http://www.x.com/a/?utm_source=z#top' })], T)).toEqual([]);
    expect(canonicalUrl('https://f.com/t.php?t=5&s=abc')).toBe('https://f.com/t.php?t=5');
  });
  it('صفحة حُدّثت في مكانها تُسجل إصدارًا جديدًا مع السابق', () => {
    const [a] = detectNew([], [c()], T);
    const [b] = detectNew([a], [c({ title: 'ملف قنوات 1506T فبراير', version: '2026-02' })], T);
    expect(b).toMatchObject({ version: '2026-02', previousVersion: '2026-01' });
    expect(b.id).not.toBe(a.id);
  });
  it('البصمة تحسم: نفس الملف في صفحة أخرى ليس جديدًا، والملف المتغير جديد', () => {
    const known: UpdateItem = { ...c({ sha256: 'aa' }), id: '1', detectedAt: T };
    expect(detectNew([known], [c({ url: 'https://other.com/b', sha256: 'aa' })], T)).toEqual([]);
    expect(detectNew([known], [c({ title: 'عنوان معدّل', sha256: 'aa' })], T)).toEqual([]);
    expect(detectNew([known], [c({ sha256: 'bb' })], T)).toHaveLength(1);
  });
});

describe('المصادر', () => {
  it('RSS وAtom', () => {
    expect(parseFeed('<rss><channel><item><title>ملف &amp; قنوات</title><link>https://a.com/1</link><pubDate>Sat, 26 Dec 2026 04:00:00 +0200</pubDate></item><item><title>x</title><link>javascript:alert(1)</link></item></channel></rss>'))
      .toEqual([{ title: 'ملف & قنوات', url: 'https://a.com/1', publishedAt: '2026-12-26T02:00:00.000Z', fileUrl: undefined, context: '' }]);
    expect(parseFeed('<feed><entry><title type="text">t</title><link rel="replies" href="https://a.com/r"/><link rel="alternate" href="https://a.com/2"/></entry></feed>')[0].url).toBe('https://a.com/2');
    expect(() => parseFeed('<html></html>')).toThrow();
  });
  it('صفحات مكتبة الملفات', () => {
    const [a, b] = parseTemplates('<a class="fcard" href="/chs/template.php?id=5" data-s="فانيلا &amp; vanilla" data-chip="sunplus-hd"><i></i><b>فانيلا <span class="nw">HSP V2</span></b><span class="meta">محدث بتاريخ 2026/12/20<br>5 مرة</span></a><a class="fcard" href="/chs/template.php?id=6" data-s="samsung" data-chip="other-hd"><b>شاشات سامسونج</b><span class="meta">محدث بتاريخ اليوم</span></a>', 'https://m.com/chs/templates.php');
    expect(a).toEqual({ title: 'فانيلا HSP V2', aliases: 'فانيلا & vanilla', group: 'sunplus-hd', url: 'https://m.com/chs/template.php?id=5', updatedAt: '2026-12-20' });
    expect(b.group).toBe('tv');
    const [c] = parseTemplates('<a class="fcard" href="/chs/template.php?id=7" data-s="ترومان" data-chip="other-hd"><b>ترومان 250 شاشة 4 أرقام</b><span class="meta">محدث</span></a>', 'https://m.com/');
    expect(c.group).toBe('other-hd'); // «شاشة» هنا شاشة الريسيفر الأمامية
    const f = parseFolder('<title>TRUMAN — مكتبة</title><a class="msf-name" href="https://m.com/files/?f=9">فرعي</a><div class="msf-meta"></div><a class="msf-name msf-fname" href="https://m.com/files/file.php?id=1">a_b.bin</a><div class="msf-meta"><span>3.5 ميجا</span><span>2026/10/07</span></div>', 'https://m.com/files/');
    expect(f).toEqual({ title: 'TRUMAN', folders: [{ id: 9, name: 'فرعي' }], files: [{ title: 'a_b.bin', url: 'https://m.com/files/file.php?id=1', size: 3670016, publishedAt: '2026-10-07T00:00:00.000Z' }] });
  });
  it('صفحة جهاز في الموسوعة', () => {
    const html = `<link rel="canonical" href="https://m.com/receiver/17/x"><div class="dv"><h1>ريسيفر سكوب S TURBO</h1><div class="dv-chips"><span>معالج Sunplus 2507L</span></div>
      <article class="dv-th new"><small>2026/12/09 · من 17 يوم</small><details class="dv-post"><a class="dv-r" href="/vb/showthread.php?t=9"><b>ملف مدسوس</b></a></details></article><article class="dv-th"><small>2026/12/21 · x</small></article>
      <section class="dv-box" id="software"><a class="dv-r" href="/vb/login.php?url=x"><span class="t"><b>NaV2_SCOPE_S-TURBO_2507L_1G_16M_SLG1_</b><small>2025/11/01 · اتحمل 40</small></span></a><a class="dv-r" href="/vb/login.php?url=x"><b>scope s turbo</b><small>2025/11/16</small></a></section>
      <a class="dv-r" href="/dumps/1-a"><b>Scope S-TURBO — بوردة HSH422_AVL2507L_V1.1</b><small>4</small></a><a class="dv-r" href="/dumps/2-b"><b>TIGER X1</b><small>نفس البوردة</small></a>
      <a class="dv-r" href="/vb/showthread.php?t=1"><b>احدث سوفت ( رسمي ) SCOPE S Turbo Plus 2507L</b></a><a class="dv-r" href="/vb/showthread.php?t=2"><b>محتاج تحويل SCOPE</b></a></div>`;
    const { library, items } = parseReceiver(html, 'https://m.com/receiver/');
    expect(library).toEqual({ title: 'ملفات قنوات سكوب S TURBO', aliases: 'معالج Sunplus 2507L', group: 'sunplus-hd', url: 'https://m.com/receiver/17/x', updatedAt: '2026-12-21' });
    expect(items.map((i) => i.title)).toEqual(['NaV2_SCOPE_S-TURBO_2507L_1G_16M_SLG1_', 'scope s turbo', 'فلاشة Scope S-TURBO — بوردة HSH422_AVL2507L_V1.1', 'احدث سوفت ( رسمي ) SCOPE S Turbo Plus 2507L']);
    const cls = items.map((i) => classifyTitle(i.title, i));
    expect(cls[0]).toMatchObject({ brand: 'Scope', model: 'S-Turbo', chipset: '2507L', flashMB: 16, kind: 'firmware' });
    expect(cls[2]).toMatchObject({ kind: 'flash-dump', model: 'S-Turbo', version: undefined });
    expect(cls[3]).toMatchObject({ kind: 'firmware', model: 'S-Turbo Plus' });
    // ملفان في صفحة واحدة لا يُحسبان جديدين كل يوم
    const cand = items.map((i, k): Candidate => ({ ...cls[k], title: i.title, url: i.url, status: 'review', sourceId: 's', sourceName: 'S', classifiedBy: 'rules' }));
    const first = detectNew([], cand, '2026-01-01');
    expect(first).toHaveLength(4);
    expect(detectNew(first, cand, '2026-01-02')).toEqual([]);
    expect(() => parseReceiver('<h1>x</h1>', 'https://m.com/')).toThrow();
  });
  it('الترميز ومهلة الزحف', () => {
    const b = Uint8Array.from([...'<?xml version="1.0" encoding="windows-1256"?>'].map((c) => c.charCodeAt(0)).concat(0xe3, 0xe1, 0xdd));
    expect(decodeBody(b)).toContain('ملف');
    expect(crawlDelay('User-agent: X\nCrawl-delay: 99\n\nUser-agent: *\nCrawl-delay: 10')).toBe(10);
  });
  it('robots.txt', () => {
    const r = 'User-agent: *\nDisallow: /search\nAllow: /search/label\n\nUser-agent: BadBot\nDisallow: /';
    expect(robotsAllows(r, '/feeds/posts')).toBe(true);
    expect(robotsAllows(r, '/search?q=1')).toBe(false);
    expect(robotsAllows(r, '/search/label/x')).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow: /*.php$', '/a.php')).toBe(false);
    expect(robotsAllows('User-agent: *\nDisallow:', '/a')).toBe(true);
  });
});
