import { beforeEach, describe, expect, it } from 'vitest';
import { injectBinary, parseBinary } from '../src/core/binary/engine';
import { handmadeDb15 } from './helpers';
import { importFile } from '../src/core/formats/import';
import { parseJson, toJson } from '../src/core/formats/generic';
import { runSafetyGate } from '../src/core/export/safety';
import { fileNamesOf } from '../src/profiles/pick';
import { fileStamp } from '../src/ui/util';
import { cleanFileName, describeFile, restamp } from '../src/core/ops/filename';
import { comparePair, mergePair, presetFor, toggleRows, type MergeMode, type RowState } from '../src/core/ops/pair';
import { emptyDb, newChannel, type ChannelDb } from '../src/core/schema';
import { demoFile, demoNewerFile } from '../src/data/demo';
import { BUILTIN_BINARY, BUILTIN_DEVICES } from '../src/profiles/registry';
import { toSource, useStudio } from '../src/store/studio';

const make = (tps: [string, number, number?][], chans: [string, string, number, number?][]): ChannelDb => ({
  ...emptyDb(), satellites: [{ id: 's', name: 'Nilesat', position: -7 }],
  transponders: tps.map(([id, freq, sr = 27500]) => ({ id, satId: 's', freq, sr, pol: 'V' as const })),
  channels: chans.map(([name, tpId, sid, favs = 0]) => newChannel({ id: `${tpId}-${sid}`, name, tpId, sid, favs })),
});
// كل حالة مرة واحدة
const mine = make([['a', 11000], ['b', 11100], ['c', 11200], ['d', 11300]], [['Same', 'a', 1, 1], ['Old Name', 'a', 2], ['Mover', 'b', 3], ['Gone', 'c', 4], ['Stay', 'd', 7]]);
const latest = make([['x', 11001], ['y', 11500], ['z', 11300, 30000]], [['Fresh', 'y', 5], ['New Name', 'x', 2], ['Same', 'x', 1], ['Mover', 'y', 6], ['Stay', 'z', 7]]);
const pair = comparePair(mine, latest, null);
const run = (mode: MergeMode, take = presetFor(pair, mode)) => mergePair(mine, latest, pair, take, { base: mode === 'base' ? 'latest' : 'mine', place: 'end' });
const view = (db: ChannelDb) => db.channels.map((c) => `${c.name}@${db.transponders.find((t) => t.id === c.tpId)!.freq}`);
const states = (rows: { state: RowState }[]) => rows.map((r) => r.state);

describe('مقارنة الأصلي والجديد', () => {
  it('حالة كل قناة وتردد', () => {
    expect(states(pair.channels)).toEqual(['new', 'gone', 'moved', 'changed', 'same', 'same']);
    expect(pair.tps.map((r) => [r.state, (r.mine ?? r.latest)!.freq])).toEqual([['new', 11500], ['gone', 11100], ['gone', 11200], ['changed', 11300], ['same', 11000]]);
  });
  it('المعرّفات لا تتكرر حتى مع ترددات متلاصقة', () => {
    const twin = make([['p', 11000], ['q', 11001]], [['A', 'p', 1], ['A', 'q', 1]]);
    for (const p of [comparePair(mine, twin, null), comparePair(twin, mine, null)]) for (const rows of [p.channels, p.tps]) expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });
});

it('قناة على نسخة مكررة من التردد ليست جديدة', () => {
  const dup = make([['p', 11000], ['q', 11001]], [['A', 'q', 1], ['B', 'q', 2]]);
  const one = make([['r', 11000]], [['A', 'r', 1], ['B', 'r', 2]]);
  expect(states(comparePair(dup, one, null).channels)).toEqual(['same', 'same']);
  expect(states(comparePair(one, dup, null).channels)).toEqual(['same', 'same']);
});

describe('طرق الدمج', () => {
  it('إضافة: لا يُحذف شيء، والترتيب والأسماء والمفضلة من الأصلي', () => {
    const r = run('add');
    expect(view(r.db)).toEqual(['Same@11000', 'Old Name@11000', 'Mover@11500', 'Gone@11200', 'Stay@11300', 'Fresh@11500']);
    expect(r.db.channels[0].favs).toBe(1);
    expect(r.db.transponders.find((t) => t.freq === 11300)!.sr).toBe(30000);
    expect(r.counts).toEqual({ added: 1, removed: 0, retuned: 1, renamed: 0 });
  });
  it('تحديث كامل: يُحذف الناقص وتردده', () => {
    const r = run('sync');
    expect(view(r.db)).toEqual(['Same@11000', 'Old Name@11000', 'Mover@11500', 'Stay@11300', 'Fresh@11500']);
    expect(r.db.transponders.map((t) => t.freq).sort()).toEqual([11000, 11300, 11500]);
  });
  it('الترددات فقط: نفس القنوات', () => {
    expect(view(run('retune').db)).toEqual(['Same@11000', 'Old Name@11000', 'Mover@11500', 'Gone@11200', 'Stay@11300']);
  });
  it('الجديد أساسًا: ترتيبه وأسماؤه، ثم الناقص', () => {
    const r = run('base');
    expect(view(r.db)).toEqual(['Fresh@11500', 'New Name@11001', 'Same@11001', 'Mover@11500', 'Stay@11300', 'Gone@11200']);
    expect(r.counts).toMatchObject({ added: 1, removed: 0 });
  });
  it('الجديد أساسًا مع إلغاء كل الاختيارات يأخذ قيم الأصلي', () => {
    const r = run('base', new Set());
    expect(view(r.db)).toEqual(['Old Name@11001', 'Same@11001', 'Mover@11100', 'Stay@11300']);
    expect(r.db.transponders.find((t) => t.freq === 11300)!.sr).toBe(27500);
  });
  it('الجديد بترتيب الأصلي: قنوات الجديد فقط، وغير المعروفة في النهاية', () => {
    const go = (flags: boolean) => mergePair(mine, latest, pair, presetFor(pair, 'order'), { base: 'latest', likeMine: true, flags, place: 'end' }).db;
    expect(view(go(true))).toEqual(['Same@11001', 'New Name@11001', 'Mover@11500', 'Stay@11300', 'Fresh@11500']);
    expect([go(true).channels[0].favs, go(false).channels[0].favs]).toEqual([1, 0]);
  });
  it('قناة مكررة في الجديد لا تزحزح الترقيم', () => {
    const a = make([['p', 11000]], [['One', 'p', 1], ['Two', 'p', 2]]);
    const b = make([['q', 11000], ['r', 11001]], [['واحد', 'q', 1], ['Two', 'q', 2], ['One', 'r', 1]]);
    const p = comparePair(a, b, null);
    expect(view(mergePair(a, b, p, presetFor(p, 'order'), { base: 'latest', likeMine: true, place: 'end' }).db)).toEqual(['One@11001', 'Two@11000', 'واحد@11000']);
  });
  it('قناة ناقصة اختيرت يدويًا تأخذ مكانها في الأصلي', () => {
    const take = presetFor(pair, 'order').add(pair.channels.find((r) => r.state === 'gone')!.id);
    expect(view(mergePair(mine, latest, pair, take, { base: 'latest', likeMine: true, place: 'end' }).db)).toEqual(['Same@11001', 'New Name@11001', 'Mover@11500', 'Gone@11200', 'Stay@11300', 'Fresh@11500']);
  });
  it('اختلاف اللغة مع تغيّر التردد: تُعرف القناة ببياناتها، ولا يُخمَّن عند التكرار', () => {
    const net = { tsid: 13, onid: 2048, vpid: 100, apid: 101 };
    const with_ = (db: ChannelDb): ChannelDb => ({ ...db, channels: db.channels.map((c) => ({ ...c, ...net })) });
    const en = with_(make([['p', 12563]], [['ALFA DRAMA', 'p', 9], ['Dahab', 'p', 8]]));
    const ar = with_(make([['q', 12580]], [['دهب دراما', 'q', 8], ['جديدة', 'q', 7], ['ألفا دراما', 'q', 9]]));
    const p = comparePair(en, ar, null);
    expect(states(p.channels)).toEqual(['new', 'moved', 'moved']);
    expect(view(mergePair(en, ar, p, presetFor(p, 'order'), { base: 'latest', likeMine: true, place: 'end' }).db)).toEqual(['ألفا دراما@12580', 'دهب دراما@12580', 'جديدة@12580']);
    const twice = with_(make([['q', 12580]], [['أولى', 'q', 9], ['ثانية', 'q', 9]]));
    expect(states(comparePair(en, twice, null).channels)).toEqual(['new', 'new', 'gone', 'gone']);
  });
  it('إلغاء تردد يلغي قنواته', () => {
    const tp = pair.tps.find((r) => r.state === 'gone' && r.mine!.freq === 11200)!;
    const r = run('add', toggleRows(pair, presetFor(pair, 'add'), [tp.id], false));
    expect(view(r.db)).not.toContain('Gone@11200');
    expect(r.db.transponders.some((t) => t.freq === 11200)).toBe(false);
  });
  it('الملفان الأصليان لا يتغيران', () => {
    const before = JSON.stringify([mine, latest]);
    (['add', 'sync', 'retune', 'base'] as const).forEach((m) => run(m));
    expect(JSON.stringify([mine, latest])).toBe(before);
  });
  it('قنوات الأقمار الأخرى تُضاف مع أساس الجديد عند طلبها فقط', () => {
    const two: ChannelDb = { ...mine, satellites: [...mine.satellites, { id: 'h', name: 'Hotbird', position: 13 }], transponders: [...mine.transponders, { id: 'e', satId: 'h', freq: 12000, sr: 27500, pol: 'H' }], channels: [...mine.channels, newChannel({ name: 'Rai', tpId: 'e', sid: 9 })] };
    const p = comparePair(two, latest, new Set(['s']));
    expect(p.elsewhere.map((c) => c.name)).toEqual(['Rai']);
    const go = (elsewhere: boolean) => mergePair(two, latest, p, presetFor(p, 'base'), { base: 'latest', place: 'end', elsewhere }).db;
    expect(view(go(true))).toContain('Rai@12000');
    expect(view(go(false))).not.toContain('Rai@12000');
  });
  it('كل طريقة تمر من بوابة الأمان', () => {
    const [a, b] = [importFile('a.bin', demoFile(), BUILTIN_BINARY), importFile('b.bin', demoNewerFile(), BUILTIN_BINARY)];
    const p = comparePair(a.db, b.db, null);
    const id = { chipset: '2507L', flashMB: 16, hardwareId: 'X' };
    for (const mode of ['add', 'sync', 'retune', 'base', 'order'] as const) {
      const flip = mode === 'base' || mode === 'order', base = flip ? b : a;
      const { db } = mergePair(a.db, b.db, p, presetFor(p, mode), { base: flip ? 'latest' : 'mine', likeMine: mode === 'order', flags: true, place: 'category' });
      const g = runSafetyGate({ db, device: BUILTIN_DEVICES.find((d) => d.id === 'scope-s-turbo')!, target: id, origin: id, reference: { name: 'r', bytes: base.binary!.template, profile: base.binary!.profile } });
      expect(g.checks.filter((c) => c.severity === 'block')).toEqual([]);
      expect(importFile('out.bin', g.result!.bytes, BUILTIN_BINARY).db.channels).toHaveLength(db.channels.length);
    }
  });
});

describe('اسم الملف', () => {
  it('الجهاز ثم القمر ثم التاريخ والوقت، بالإنجليزية', () => {
    const stamp = '2026-12-27_15.06.33';
    expect(describeFile(mine, { device: 'Foetec_sunplus HSP V2', stamp })).toBe('Foetec_sunplus HSP V2_Nilesat_2026-12-27_15.06.33');
    expect(describeFile(mine, { device: 'جهاز', stamp })).toBe('Nilesat_2026-12-27_15.06.33');
    const other = { ...mine, satellites: [{ ...mine.satellites[0], name: 'قمر', position: 62 }] };
    expect(describeFile(other, { device: 'X', stamp })).toBe('X_62E_2026-12-27_15.06.33');
    for (const d of BUILTIN_DEVICES) for (const n of fileNamesOf(d)) expect(n).toMatch(/^[\x20-\x7e]+$/);
    expect(fileStamp(new Date('2026-12-27T13:06:33Z'))).toBe(stamp);
  });
  it('الحفظ مرة أخرى يبدّل الوقت ولا يكرره', () => {
    expect(restamp('A_Nilesat_2026-12-27_15.06.33_work (2)', '2026-12-28_01.02.03')).toBe('A_Nilesat_2026-12-28_01.02.03');
    expect(restamp('نايل 3 سبتمبر 2026', '2026-12-28_01.02.03')).toBe('نايل 3 سبتمبر 2026_2026-12-28_01.02.03');
  });
  it('بلا حروف يرفضها نظام الفلاشة', () => expect(cleanFileName(' a/b:c*?"<>|. ')).toBe('abc'));
});

describe('جلسة الملفين', () => {
  const a = { source: toSource('a.bin', importFile('a.bin', demoFile(), BUILTIN_BINARY)), db: mine };
  const b = { source: { ...a.source, name: 'b.bin' }, db: latest };
  beforeEach(() => useStudio.getState().openPair(a, b));
  it('التراجع عن الدمج يعيد الأصلي واسمه، والإعادة تعيد المدمج', () => {
    const s = useStudio.getState;
    s().commit('دمج', run('base').db, { source: { ...b.source, name: 'مدمج.bin', merged: { original: a, latest: 'b.bin' } }, baseline: latest });
    expect([s().source!.name, s().baseline]).toEqual(['مدمج.bin', latest]);
    s().undo();
    expect([s().source!.name, s().baseline, s().db]).toEqual(['a.bin', mine, mine]);
    s().redo();
    expect(s().source!.name).toBe('مدمج.bin');
    expect(s().latest).toBe(b);
  });
  it('ملف شاشة إلى ريسيفر: يُكتب بصيغة الريسيفر ويجتاز الفحص', () => {
    const box = importFile('box.bin', demoFile(), BUILTIN_BINARY);
    const t = box.db.transponders.find((x) => box.db.channels.some((c) => c.tpId === x.id && c.kind === 'tv'))!;
    const tv: ChannelDb = { ...emptyDb(), satellites: [{ ...box.db.satellites.find((s) => s.id === t.satId)!, id: 'tv' }], transponders: [{ ...t, id: 'x', satId: 'tv', raw: undefined }],
      channels: [...box.db.channels.filter((c) => c.tpId === t.id && c.kind === 'tv').reverse().map((c, i) => newChannel({ id: `v${i}`, name: c.name, tpId: 'x', sid: c.sid })), newChannel({ id: 'v', name: 'From TV', tpId: 'x', sid: 60000 })] };
    const p = comparePair(tv, box.db, null);
    const { db } = mergePair(tv, box.db, p, presetFor(p, 'orderadd'), { base: 'latest', likeMine: true, place: 'end' });
    expect(db.channels.slice(0, tv.channels.length).map((c) => c.sid)).toEqual(tv.channels.map((c) => c.sid));
    const id = { chipset: '1506T', flashMB: 4, hardwareId: 'x' };
    const g = runSafetyGate({ db, device: BUILTIN_DEVICES.find((d) => d.id === 'scope-s-turbo')!, target: id, origin: id, reference: { name: 'r', bytes: box.binary!.template, profile: box.binary!.profile } });
    expect(g.checks.filter((c) => c.severity === 'block')).toEqual([]);
    expect(g.checks.some((c) => c.id === 'pids')).toBe(true);
  });
  it('المدمج يحمل حالة كل قناة، وتبقى بعد حفظ نسخة العمل وفتحها', () => {
    const marks = (db: ChannelDb) => Object.fromEntries(db.channels.map((c) => [c.name, c.diff?.state]));
    const want = { Same: undefined, Stay: undefined, Mover: 'moved', Gone: 'gone', Fresh: 'new' };
    expect(marks(run('add').db)).toEqual({ ...want, 'Old Name': 'changed' });
    const based = run('base').db;
    expect(marks(based)).toEqual({ ...want, 'New Name': 'changed' });
    expect(based.channels.find((c) => c.name === 'Mover')!.diff!.note).toBe('الأصلي 11100 V، الجديد 11500 V');
    expect(marks(parseJson(toJson(based)))).toEqual(marks(based));
    // الدمج من جديد فوق ملف سبق دمجه لا يورّث حالات قديمة
    const again = comparePair(based, based, null);
    expect(Object.values(marks(mergePair(based, based, again, presetFor(again, 'add'), { base: 'mine', place: 'end' }).db)).filter(Boolean)).toEqual([]);
  });
  it('القناة التي تغيّر ترددها تأخذ الصوت الثاني من الجديد، وتحتفظ باسمها ومفضلتها', () => {
    const open = (b: Uint8Array) => importFile('db.bin', b, BUILTIN_BINARY);
    const a = open(demoFile()), b = open(demoNewerFile());
    const second = (db: ChannelDb, pid: number): ChannelDb => ({ ...db, channels: db.channels.map((c) => { const bytes = c.raw!.bytes.slice(); new DataView(bytes.buffer).setUint16(72, pid, true); return { ...c, favs: pid === 111 ? 4 : 0, raw: { ...c.raw!, bytes } }; }) });
    const x = second(a.db, 111), y = second(b.db, 222);
    const p = comparePair(x, y, null);
    const out = mergePair(x, y, p, presetFor(p, 'add'), { base: 'mine', place: 'end' }).db;
    const written = open(injectBinary(a.binary!.profile, a.binary!.template, out).bytes).db;
    const at = out.channels.findIndex((c) => c.diff?.state === 'moved');
    const got = written.channels[at];
    expect(at).toBeGreaterThanOrEqual(0);
    expect(new DataView(got.raw!.bytes.slice().buffer).getUint16(72, true)).toBe(222);
    expect([got.name, got.favs]).toEqual([out.channels[at].name, 4]);
    expect(new DataView(written.channels.find((_, i) => !out.channels[i].diff)!.raw!.bytes.slice().buffer).getUint16(72, true)).toBe(111);
  });
  it('داكي داخل HSP: الصوت الثاني ونوع الصوت ينتقلان للجديد وللمتغيّر تردده', () => {
    const open = (b: Uint8Array) => importFile('db.bin', b, BUILTIN_BINARY);
    const audio = (db: ChannelDb, pid: number): ChannelDb => ({ ...db, channels: db.channels.map((c) => { const bytes = c.raw!.bytes.slice(); const v = new DataView(bytes.buffer); v.setUint32(68, 0x81, true); v.setUint16(72, pid, true); v.setUint32(76, 3, true); return { ...c, raw: { ...c.raw!, bytes } }; }) });
    const HSP = BUILTIN_BINARY.find((x) => x.id === 'sunplus-hsp')!;
    const seed = handmadeDb15(92, 32);
    const strip = (db: ChannelDb): ChannelDb => ({ ...db, satellites: db.satellites.map((s) => ({ ...s, raw: undefined })), transponders: db.transponders.map((t) => ({ ...t, raw: undefined })), channels: db.channels.map((c) => ({ ...c, raw: undefined })) });
    const hspBytes = injectBinary(HSP, seed, strip(open(demoFile()).db)).bytes;
    const x = audio(open(hspBytes).db, 111), y = audio(open(demoNewerFile()).db, 222);
    const p = comparePair(x, y, null);
    const out = mergePair(x, y, p, presetFor(p, 'add'), { base: 'mine', place: 'end' }).db;
    const written = parseBinary(HSP, injectBinary(HSP, hspBytes, out).bytes).db;
    const read = (state?: string) => out.channels.flatMap((c, i) => { if (c.diff?.state !== state) return []; const v = new DataView(written.channels[i].raw!.bytes.slice().buffer); return [[v.getUint32(68, true), v.getUint16(72, true), v.getUint32(76, true)].join()]; });
    for (const s of ['new', 'moved']) expect([...new Set(read(s))]).toEqual(['129,222,3']);
    expect([...new Set(read())]).toEqual(['129,111,3']);
  });
  it('قائمة داكي تُكتب داخل ملف HSP: إعدادات القمر من ملف الجهاز، وبيانات التردد من القائمة', () => {
    const HSP = BUILTIN_BINARY.find((x) => x.id === 'sunplus-hsp')!;
    const db = importFile('db.bin', demoFile(), BUILTIN_BINARY).db;
    const seed = parseBinary(HSP, handmadeDb15(92, 32)).db;
    const nile = db.satellites.find((s) => s.position === -7)!;
    const device = injectBinary(HSP, handmadeDb15(92, 32), { ...seed, satellites: seed.satellites.map((s, i) => { const bytes = s.raw!.bytes.slice(); bytes[2] = 0x5a; return i ? s : { ...s, position: -7, lnbLow: 5150, raw: { ...s.raw!, bytes } }; }) }).bytes;
    const list = { ...db, transponders: db.transponders.map((t) => { const bytes = t.raw!.bytes.slice(); bytes.set([1, 2, 3, 4], 28); return { ...t, raw: { ...t.raw!, bytes } }; }) };
    const out = parseBinary(HSP, injectBinary(HSP, device, list).bytes).db;
    const sat = out.satellites.find((s) => s.position === -7)!;
    expect([sat.name, sat.lnbLow, sat.raw!.bytes[2]]).toEqual([nile.name, 5150, 0x5a]);
    expect(out.transponders.every((t, i) => t.freq === db.transponders[i].freq && [...t.raw!.bytes.slice(28)].join() === '1,2,3,4')).toBe(true);
    expect(out.channels.map((c) => c.name)).toEqual(db.channels.map((c) => c.name));
  });
});
