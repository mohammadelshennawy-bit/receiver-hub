import { describe, expect, it } from 'vitest';
import { demoFile, demoNewerFile } from '../src/data/demo';
import { parseBinary } from '../src/core/binary/engine';
import { classify } from '../src/core/ops/classify';
import { applyTpChanges, emptyTransponders, findIssues, parseTpChanges, removeDuplicates } from '../src/core/ops/cleanup';
import { applyMerge, diffDbs } from '../src/core/ops/merge';
import { moveBefore, moveStep, moveToNumber, ORDER_TEMPLATES, smartOrder } from '../src/core/ops/order';
import { importFile } from '../src/core/formats/import';
import { toCsv, toJson, toM3u, toXml, flatten } from '../src/core/formats/generic';
import { writeSatcoDx } from '../src/core/formats/satcodx';
import { emptyDb, newChannel } from '../src/core/schema';
import { useStudio } from '../src/store/studio';
import { DB15 } from './helpers';

const demo = () => parseBinary(DB15, demoFile()).db;
const enc = (s: string) => new TextEncoder().encode(s);

describe('التنظيف', () => {
  it('يحذف التكرار ويُبقي الأولى ويضم المفضلات', () => {
    const db = demo();
    const cbc = db.channels.filter((c) => c.name === 'CBC');
    expect(cbc).toHaveLength(2);
    db.channels = db.channels.map((c) => (c.id === cbc[1].id ? { ...c, favs: 4 } : c.id === cbc[0].id ? { ...c, favs: 1 } : c));
    const r = removeDuplicates(db);
    expect(r.removed).toBe(1);
    expect(r.db.channels.find((c) => c.name === 'CBC')).toMatchObject({ id: cbc[0].id, favs: 5 });
    expect(removeDuplicates(r.db).removed).toBe(0);
  });
  it('SID نفسه على تردد أو قمر آخر ليس تكرارًا', () => {
    const db = demo();
    const [a] = db.channels;
    const other = db.transponders.find((t) => t.id !== a.tpId)!;
    db.channels.push({ ...a, id: 'x', tpId: other.id });
    expect(removeDuplicates(db).db.channels.some((c) => c.id === 'x')).toBe(true);
  });
  it('يكشف الأسماء الوهمية والقنوات الصامتة والترددات الفارغة', () => {
    const db = demo();
    db.channels[0] = { ...db.channels[0], vpid: 0x1fff, apid: 0 };
    const issues = findIssues(db);
    const names = (k: string) => db.channels.filter((c) => issues.get(c.id)?.includes(k as never)).map((c) => c.name);
    expect(names('placeholder')).toEqual(['SID_4021', 'Test 1']);
    expect(names('no-streams')).toEqual([db.channels[0].name]);
    const t = db.channels[1].tpId;
    db.channels = db.channels.filter((c) => c.tpId !== t);
    expect(emptyTransponders(db).map((x) => x.id)).toEqual([t]);
  });
  it('تحديث الترددات الجماعي', () => {
    const { changes, errors } = parseTpChanges('11843 H -> 11861 V 27500\n11785V,11785H\nكلام');
    expect(errors).toHaveLength(1);
    const r = applyTpChanges(demo(), [...changes, { from: { freq: 9999, pol: 'H' }, to: { freq: 1, pol: 'H' } }]);
    expect(r.updated).toBe(2);
    expect(r.notFound).toHaveLength(1);
    expect(r.db.transponders.some((t) => t.freq === 11861 && t.pol === 'V')).toBe(true);
  });
});

describe('الترتيب', () => {
  it('يصنّف قنوات السوق المصري', () => {
    const c = (name: string) => classify({ name });
    expect(c('القرآن الكريم')).toBe('religious');
    expect(c('ON Time Sports HD')).toBe('sports');
    expect(c('CBC')).toBe('egyptian');
    expect(c('CBC Drama')).toBe('drama');
    expect(c('الحياة مسلسلات')).toBe('series');
    expect(c('MBC 2 HD')).toBe('movies');
    expect(c('سبيستون')).toBe('kids');
    expect(c('الجزيرة الوثائقية')).toBe('documentary');
    expect(c('Al Jazeera HD')).toBe('news');
    expect(c('دبي')).toBe('gulf');
    expect(classify({ name: 'Rai 1' }, true)).toBe('foreign');
  });
  it('الترتيب الذكي لا يفقد ولا يكرر قناة', () => {
    const db = demo();
    for (const t of ORDER_TEMPLATES) {
      expect(new Set(t.order).size).toBe(13);
      const out = smartOrder(db, t);
      expect(out.map((c) => c.id).sort()).toEqual(db.channels.map((c) => c.id).sort());
    }
    expect(classify(smartOrder(db, ORDER_TEMPLATES[0])[0])).toBe('religious');
  });
  it('النقل بالرقم والسحب', () => {
    const db = demo();
    const ids = [db.channels[5].id, db.channels[9].id];
    const m = moveToNumber(db.channels, new Set(ids), 2);
    expect([m[1].id, m[2].id]).toEqual(ids);
    expect(m[0].id).toBe(db.channels[0].id);
    const b = moveBefore(db.channels, new Set(ids), db.channels[0].id);
    expect([b[0].id, b[1].id]).toEqual(ids);
    expect(moveBefore(db.channels, new Set([db.channels[2].id]), db.channels[2].id).map((c) => c.id)).toEqual(db.channels.map((c) => c.id));
    expect(moveToNumber(db.channels, new Set(ids), 99999)).toHaveLength(db.channels.length);
  });
});

describe('المقارنة والدمج', () => {
  it('يضيف الجديد في النهاية دون المساس بالترتيب أو المفضلات', () => {
    const mine = demo();
    mine.channels = moveToNumber(mine.channels, new Set([mine.channels[20].id]), 1).map((c, i) => (i < 5 ? { ...c, favs: 1, name: `${c.name} *` } : c));
    const latest = parseBinary(DB15, demoNewerFile()).db;
    const d = diffDbs(mine, latest);
    expect(d.moved.map((m) => [m.mine.name, m.from.freq, m.to.freq])).toEqual([['TEN TV', 11843, 12399]]);
    expect(d.newChannels.map((c) => c.name)).toEqual(['Al Wathaeqya HD', 'Cairo Kids HD', 'Alexandria TV', 'Panorama Drama']);
    expect(d.newTransponders.map((t) => t.freq)).toEqual([12399, 11977]);
    expect(d.missing.map((c) => c.name)).toEqual(['Al Kass One HD', 'Al Kass Two HD']);

    const { db: out } = applyMerge(mine, latest, d, { channelIds: new Set(d.newChannels.map((c) => c.id)), transponderIds: new Set(d.newTransponders.map((t) => t.id)), movedIds: new Set(d.moved.map((m) => m.mine.id)) });
    const mineIds = mine.channels.map((c) => c.id);
    expect(out.channels.filter((c) => mineIds.includes(c.id)).map((c) => [c.id, c.name, c.favs])).toEqual(mine.channels.map((c) => [c.id, c.name, c.favs]));
    expect(out.channels).toHaveLength(mine.channels.length + 4);
    expect(out.satellites).toHaveLength(3);
    const again = diffDbs(out, latest);
    expect([again.newChannels.length, again.newTransponders.length, again.moved.length]).toEqual([0, 0, 0]);
  });
  it('ما اختفى يُقترح حذفه، ولا يُحذف إلا المختار', () => {
    const mine = demo();
    const latest = parseBinary(DB15, demoNewerFile()).db;
    const dropped = latest.transponders.find((t) => latest.channels.some((c) => c.tpId === t.id) && diffDbs(mine, latest).newTransponders.every((x) => x.id !== t.id))!;
    latest.transponders = latest.transponders.filter((t) => t !== dropped);
    latest.channels = latest.channels.filter((c) => c.tpId !== dropped.id);
    const d = diffDbs(mine, latest);
    const gone = d.goneTransponders.find((t) => t.freq === dropped.freq && t.pol === dropped.pol)!;
    expect(gone).toBeDefined();
    const none = { channelIds: new Set<string>(), transponderIds: new Set<string>(), movedIds: new Set<string>() };
    expect(applyMerge(mine, latest, d, none).db.channels).toHaveLength(mine.channels.length);
    const { db } = applyMerge(mine, latest, d, { ...none, removeTpIds: new Set([gone.id]) });
    expect(db.transponders.some((t) => t.id === gone.id)).toBe(false);
    expect(db.channels.some((c) => c.tpId === gone.id)).toBe(false);
    expect(db.channels).toHaveLength(mine.channels.filter((c) => c.tpId !== gone.id).length);
  });
  it('القناة المنقولة تنجو من حذف ترددها القديم، والجديد يوضع بجوار فئته', () => {
    const mine = demo();
    const latest = parseBinary(DB15, demoNewerFile()).db;
    const d = diffDbs(mine, latest);
    const m = d.moved[0];
    const { db, addedIds } = applyMerge(mine, latest, d, { channelIds: new Set(d.newChannels.map((c) => c.id)), transponderIds: new Set(), movedIds: new Set([m.mine.id]), removeTpIds: new Set([m.from.id]), place: 'category' });
    expect(db.channels.some((c) => c.id === m.mine.id)).toBe(true);
    expect(addedIds.size).toBe(4);
    const drama = db.channels.findIndex((c) => c.name === 'Panorama Drama');
    expect(classify(db.channels[drama - 1])).toBe('drama');
  });
  it('الدمج مع النفس لا ينتج فروقًا', () => {
    const d = diffDbs(demo(), demo());
    expect([d.newChannels.length, d.newTransponders.length, d.moved.length, d.missing.length]).toEqual([0, 0, 0, 0]);
  });
});

describe('الصيغ العامة', () => {
  const strip = (db: ReturnType<typeof demo>) => flatten(db).map(({ position: _p, ...r }) => r);
  it.each([['csv', toCsv], ['xml', toXml], ['json', toJson]] as const)('دوران كامل عبر %s', (ext, write) => {
    const db = demo();
    db.channels[0] = { ...db.channels[0], name: '=قناة "خاصة", & <تجربة>;', lock: true, favs: 0b101 };
    const back = importFile(`x.${ext}`, enc(write(db)), [DB15]).db;
    expect(strip(back)).toEqual(strip(db));
  });
  it('نسخة JSON تحفظ السجلات الخام', () => {
    const db = demo();
    expect(importFile('x.json', enc(toJson(db)), []).db.channels[3].raw!.bytes).toEqual(db.channels[3].raw!.bytes);
  });
  it('CSV بعناوين عربية وترميز Windows-1256', () => {
    const r = importFile('x.csv', enc('اسم القناة;التردد;الاستقطاب;معدل الترميز;القمر\nالنهار;11823;V;27500;Nilesat 7W\n'), []);
    expect(r.db.channels[0].name).toBe('النهار');
    expect(r.db.satellites[0].position).toBe(-7);
  });
  it('M3U لكل قناة سطر رابط', () => {
    const db = demo();
    expect(toM3u(db).split('\n').filter((l) => l.startsWith('rtsp://'))).toHaveLength(db.channels.length);
  });
  it('SatcoDX: قراءة وإعادة تسمية بلا تغيير طول السطر', () => {
    const line = ('SATCODX103' + 'Nilesat 7W'.padEnd(18) + 'T' + 'MPG2' + '011766000' + '1' + 'Al Oula ' + '3530' + 'EG'.padEnd(8) + '______' + '27500' + '4' + '____________' + '00010' + '00001' + '00002').padEnd(115, '_') + 'Masr'.padEnd(13) + '\n';
    const src = enc(line.repeat(2));
    const r = importFile('x.sdx', src, [DB15]);
    expect(r.format).toBe('satcodx');
    expect(r.db.transponders[0]).toMatchObject({ freq: 11766, pol: 'H', sr: 27500, fec: '5/6' });
    expect(r.db.satellites[0].position).toBe(-7);
    expect(r.db.channels[0]).toMatchObject({ name: 'Al Oula Masr', sid: 10 });
    expect(writeSatcoDx(r.db.channels).bytes).toEqual(src);
    r.db.channels[0] = { ...r.db.channels[0], name: 'New Name Long' };
    const out = writeSatcoDx(r.db.channels).bytes;
    expect(out.length).toBe(src.length);
    expect(importFile('x.sdx', out, []).db.channels[0].name).toBe('New Name Long');
  });
});

describe('التحريك بالأسهم', () => {
  const list = [...'abcde'].map((id) => newChannel({ id, name: id })).concat([...'xy'].map((id) => newChannel({ id, name: id, kind: 'radio' })));
  const go = (ids: string, up: boolean, shown?: string) => moveStep(list, new Set(ids), up, shown === undefined ? undefined : list.filter((c) => shown.includes(c.id))).map((c) => c.id).join('');
  it('خطوة لأعلى ولأسفل، والمجموعة تتحرك معًا', () => {
    expect(go('c', true)).toBe('acbdexy');
    expect(go('c', false)).toBe('abdcexy');
    expect(go('bc', true)).toBe('bcadexy');
    expect(go('bc', false)).toBe('adbcexy');
    expect(go('bd', false)).toBe('acbedxy');
  });
  it('تقف عند الطرف ولا تعبر بين التلفزيون والراديو', () => {
    expect(moveStep(list, new Set('ab'), true)).toBe(list);
    expect(moveStep(list, new Set('e'), false)).toBe(list);
    expect(moveStep(list, new Set('x'), true)).toBe(list);
    expect(go('ac', true)).toBe('acbdexy');
  });
  it('مع فلتر تتخطى الجارة الظاهرة', () => {
    expect(go('e', true, 'ae')).toBe('eabcdxy');
    expect(go('a', false, 'ad')).toBe('bcdaexy');
  });
  it('الخطوات المتتابعة تراجع واحد', () => {
    useStudio.setState({ db: { ...emptyDb(), channels: list }, source: {} as never, baseline: emptyDb(), past: [], future: [] });
    for (let i = 0; i < 3; i++) { const { db, commitStep } = useStudio.getState(); commitStep('تحريك', { ...db!, channels: moveStep(db!.channels, new Set('e'), true) }, 'e'); }
    expect(useStudio.getState().db!.channels.map((c) => c.id).join('')).toBe('aebcdxy');
    expect(useStudio.getState().past).toHaveLength(1);
    useStudio.getState().undo();
    expect(useStudio.getState().db!.channels).toBe(list);
  });
});
