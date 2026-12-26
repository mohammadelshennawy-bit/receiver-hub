import { describe, expect, it } from 'vitest';
import { injectBinary, parseBinary } from '../src/core/binary/engine';
import { addMark, cleanMark, removeMark, unwritable } from '../src/core/ops/mark';
import { applyMerge, diffDbs } from '../src/core/ops/merge';
import { channelsInScope, keepOnlyScope, satsInScope } from '../src/core/ops/satellites';
import { emptyDb, type ChannelDb } from '../src/core/schema';
import { demoFile, demoNewerFile } from '../src/data/demo';
import { DB15 } from './helpers';

const star = { text: '⭐', at: 'start' } as const;
const plus = { text: '+', at: 'end' } as const;
const latin = { encoding: DB15.defaultEncoding, size: DB15.channel.fields.name!.size };

describe('تمييز أسماء القنوات', () => {
  it('إضافة بلا تكرار ثم إزالة', () => {
    expect(addMark(addMark('CBC', star), star)).toBe('⭐ CBC');
    expect(removeMark('⭐ CBC', star)).toBe('CBC');
    expect(addMark('CBC', plus)).toBe('CBC +');
    expect(removeMark('CBC+', plus)).toBe('CBC+');
    expect(cleanMark(' ❤️\n')).toBe('❤️');
  });
  it('الريسيفر: الإيموجي يُرفض، والنجمة العادية تُكتب مع العربي والإنجليزي', () => {
    expect(unwritable(['CBC', 'الحياة'], '⭐', latin)).toBe(2);
    expect(unwritable(['CBC', 'الحياة'], '*', latin)).toBe(0);
    expect(unwritable(['CBC'], '⭐', { encoding: 'utf-8' })).toBe(0);
  });
  it('الاسم الطويل يُختصر وتبقى العلامة، ولا تفسد المقارنة', () => {
    expect(addMark('A'.repeat(60), plus, latin)).toMatch(/^A{20,42} \+$/);
    const mine = parseBinary(DB15, demoFile()).db;
    const latest = parseBinary(DB15, demoNewerFile()).db;
    const before = diffDbs(mine, latest);
    const marked = { ...mine, channels: mine.channels.map((c) => ({ ...c, name: addMark(c.name, star) })) };
    const after = diffDbs(marked, latest);
    expect([after.newChannels.length, after.pairs.length]).toEqual([before.newChannels.length, before.pairs.length]);
    const { db, addedIds } = applyMerge(mine, latest, before, { channelIds: new Set(before.newChannels.map((c) => c.id)), transponderIds: new Set(), movedIds: new Set(), rename: (n) => addMark(n, { text: '*', at: 'start' }, latin) });
    expect(addedIds.size).toBe(before.newChannels.length);
    expect(db.channels.filter((c) => c.name.startsWith('* ')).length).toBe(addedIds.size);
    const back = parseBinary(DB15, injectBinary(DB15, demoFile(), db).bytes).db;
    expect(back.channels.filter((c) => c.name.startsWith('* ')).length).toBe(addedIds.size);
  });
});

describe('اختيار القمر', () => {
  const db: ChannelDb = { ...emptyDb(),
    satellites: [{ id: 'n', name: 'Nilesat', position: -7 }, { id: 'b', name: 'Badr', position: 26 }, { id: 'x', name: 'Far', position: 100 }],
    transponders: ['n', 'b', 'x'].map((s) => ({ id: `t${s}`, satId: s, freq: 11000, sr: 27500, pol: 'H' as const })),
    channels: ['n', 'b', 'x', 'n'].map((s, i) => ({ id: `c${i}`, tpId: `t${s}`, name: s }) as ChannelDb['channels'][number]) };
  it('تلقائي يعني نايل سات، وإن غاب فكل الأقمار', () => {
    expect([...channelsInScope(db, 'auto')!]).toEqual(['c0', 'c3']);
    expect(satsInScope({ ...db, satellites: db.satellites.slice(1) }, 'auto')).toBeNull();
    expect(channelsInScope(db, 'all')).toBeNull();
    expect([...satsInScope(db, 'common')!]).toEqual(['n', 'b']);
    expect([...satsInScope(db, 'pos:100')!]).toEqual(['x']);
    expect(satsInScope(db, 'hotbird')!.size).toBe(0);
  });
  it('حذف باقي الأقمار يُبقي سجلات الأقمار، ولا يحذف شيئًا إذا غاب القمر', () => {
    const r = keepOnlyScope(db, 'nilesat');
    expect([r.channels.length, r.transponders.length, r.satellites.length]).toEqual([2, 1, 3]);
    expect(keepOnlyScope(db, 'hotbird')).toBe(db);
  });
});
