import { useMemo, useState } from 'react';
import { channelsInScope, commonOf, COMMON_SATS, keepOnlyScope, satsInScope, type SatScope } from '../../core/ops/satellites';
import { formatPosition } from '../../core/schema';
import { useStudio } from '../../store/studio';
import { Button, Modal, cx } from './ui';
import { channelsText, num } from '../util';

/** اختيار القمر لكل أدوات المحرر: القنوات والترددات والمقارنة والترتيب. */
export function SatSelect() {
  const { db: maybe, satScope, setSatScope, commit, source } = useStudio();
  const db = maybe!;
  const [asking, setAsking] = useState(false);
  const count = useMemo(() => {
    const satOf = new Map(db.transponders.map((t) => [t.id, t.satId]));
    const m = new Map<string, number>();
    for (const c of db.channels) { const s = c.tpId && satOf.get(c.tpId); if (s) m.set(s, (m.get(s) ?? 0) + 1); }
    return m;
  }, [db]);
  const inFile = COMMON_SATS.map((s) => ({ s, n: db.satellites.filter((x) => commonOf(x)?.id === s.id).reduce((a, x) => a + (count.get(x.id) ?? 0), 0), has: db.satellites.some((x) => commonOf(x)?.id === s.id) }));
  const others = db.satellites.filter((s) => !commonOf(s) && count.get(s.id));
  const sats = satsInScope(db, satScope);
  const inside = useMemo(() => channelsInScope(db, satScope), [db, satScope]);
  const outside = inside ? db.channels.filter((c) => c.tpId && !inside.has(c.id)).length : 0;
  const chip = (id: SatScope, label: string, n?: number) => (
    <button key={id} type="button" aria-pressed={satScope === id} onClick={() => setSatScope(id)}
      className={cx('min-h-9 rounded-full border px-3 pointer-coarse:min-h-11', satScope === id ? 'border-petrol-ink bg-petrol-soft font-medium text-petrol-ink' : 'bg-surface hover:bg-petrol-soft')}><bdi>{label}</bdi>{n !== undefined && <span className="ms-1.5 text-[0.8125rem] text-muted tabular-nums">{num(n)}</span>}</button>
  );
  const present = inFile.filter((x) => x.has);
  const chosenMissing = COMMON_SATS.some((s) => s.id === satScope) && !present.some((x) => x.s.id === satScope);
  return (
    <div role="group" aria-label="القمر الصناعي" className="flex flex-wrap items-center gap-2">
      {chip('auto', present.some((x) => x.s.id === 'nilesat') ? 'تلقائي: نايل سات' : 'تلقائي: كل الأقمار')}
      {chip('all', 'كل الأقمار', db.channels.length)}
      {(present.length > 1 || others.length > 0) && chip('common', 'الشائعة في مصر')}
      {present.map(({ s, n }) => chip(s.id, s.name, n))}
      <select aria-label="قمر آخر" className="field w-auto! max-w-44" value={chosenMissing || satScope.startsWith('pos:') ? satScope : ''} onChange={(e) => e.target.value && setSatScope(e.target.value)}>
        <option value="">قمر آخر</option>
        {others.length > 0 && <optgroup label="في هذا الملف">{others.map((s) => <option key={s.id} value={`pos:${s.position}`}>{s.name} {formatPosition(s.position)} ({num(count.get(s.id)!)})</option>)}</optgroup>}
        <optgroup label="غير موجود في هذا الملف">{inFile.filter((x) => !x.has).map(({ s }) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
      </select>
      {!!sats?.size && outside > 0 && <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>حذف باقي الأقمار</Button>}
      {asking && sats && (
        <Modal title="حذف قنوات باقي الأقمار" onClose={() => setAsking(false)} footer={<><Button variant="danger" onClick={() => { const next = keepOnlyScope(db, satScope); commit(`حذف قنوات الأقمار الأخرى (${outside})`, source?.tv ? { ...db, channels: next.channels } : next); setAsking(false); }}>حذف {channelsText(outside)}</Button><Button onClick={() => setAsking(false)}>إلغاء</Button></>}>
          <p>يبقى في القائمة: {db.satellites.filter((s) => sats.has(s.id)).map((s) => s.name).join('، ')}. وتُحذف قنوات الأقمار الأخرى{!source?.tv && ' وتردداتها'}. يمكنك التراجع.</p>
        </Modal>
      )}
    </div>
  );
}
