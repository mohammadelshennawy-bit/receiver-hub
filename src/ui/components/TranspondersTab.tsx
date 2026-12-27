import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Trash2 } from 'lucide-react';
import { applyTpChanges, emptyTransponders, parseTpChanges, removeTransponders } from '../../core/ops/cleanup';
import { satsInScope } from '../../core/ops/satellites';
import { formatPosition, newId, type Polarization, type Transponder } from '../../core/schema';
import { useRowHeight } from '../../store/look';
import { useStudio } from '../../store/studio';
import { Button, Card, Field, IconButton, Ltr, Modal, Notice, cx } from './ui';
import { channelsText, num } from '../util';

const GRID = 'grid grid-cols-[5.5rem_4rem_5.5rem_4rem_minmax(7rem,1fr)_2.5rem] items-center gap-x-2 px-3';
const valid = { freq: (n: number) => n >= 900 && n <= 22000, sr: (n: number) => n >= 100 && n <= 65535 };

/** يحفظ عند الخروج من الخانة، ويعيد القيمة السابقة إن كانت خارج المدى. */
function NumCell({ value, ok, label, onSave }: { value: number; ok: (n: number) => boolean; label: string; onSave: (n: number) => void }) {
  const [v, setV] = useState<string | null>(null);
  const bad = v !== null && !ok(Number(v));
  return <input aria-label={label} aria-invalid={bad} dir="ltr" inputMode="numeric" className={cx('field px-1.5! font-mono text-[0.8125rem]', bad && 'border-bad!')} value={v ?? value}
    onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onBlur={() => { if (v !== null && ok(Number(v)) && Number(v) !== value) onSave(Number(v)); setV(null); }}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

export function TranspondersTab() {
  const ROW = useRowHeight(34);
  const { db: maybe, commit, source, satScope } = useStudio();
  const fixed = !!source?.tv;
  const db = maybe!;
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Transponder | null>(null);
  const [add, setAdd] = useState({ satId: ([...(satsInScope(db, satScope) ?? [])][0] ?? db.satellites[0]?.id) ?? '', freq: '', pol: 'H' as Polarization, sr: '27500' });
  const count = useMemo(() => { const m = new Map<string, number>(); for (const c of db.channels) if (c.tpId) m.set(c.tpId, (m.get(c.tpId) ?? 0) + 1); return m; }, [db]);
  const sats = useMemo(() => new Map(db.satellites.map((s) => [s.id, s])), [db]);
  const scope = useMemo(() => satsInScope(db, satScope), [db, satScope]);
  const rows = useMemo(() => db.transponders.filter((t) => (!scope || scope.has(t.satId)) && (!q || String(t.freq).startsWith(q))), [db, scope, q]);
  const empty = useMemo(() => emptyTransponders(db).filter((t) => !scope || scope.has(t.satId)), [db, scope]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 10 });
  useEffect(() => { v.measure(); }, [ROW, v]);
  const patch = (t: Transponder, p: Partial<Transponder>) => commit(`تعديل تردد ${t.freq}`, { ...db, transponders: db.transponders.map((x) => (x.id === t.id ? { ...x, ...p } : x)) });
  const satOptions = db.satellites.map((s) => <option key={s.id} value={s.id}>{s.name} {formatPosition(s.position)}</option>);

  const bulk = () => {
    const { changes, errors } = parseTpChanges(text);
    const r = applyTpChanges(db, changes, scope?.size === 1 ? [...scope][0] : undefined);
    if (r.updated) commit(`تحديث ${r.updated} تردد`, r.db);
    setResult([`حُدّث ${r.updated} تردد.`, r.notFound.length && `غير موجود: ${r.notFound.map((c) => `${c.from.freq} ${c.from.pol}`).join('، ')}.`, errors.length && `لم يُفهم: ${errors.join('؛ ')}`].filter(Boolean).join(' '));
  };
  const freq = Number(add.freq);
  const dup = db.transponders.some((t) => t.satId === add.satId && t.pol === add.pol && Math.abs(t.freq - freq) <= 2);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2">
          <input aria-label="بحث بالتردد" className="field w-36!" dir="ltr" inputMode="numeric" placeholder="11766" value={q} onChange={(e) => setQ(e.target.value.trim())} />
          {!fixed && <Button disabled={!empty.length} onClick={() => commit(`حذف ${empty.length} تردد فارغ`, removeTransponders(db, new Set(empty.map((t) => t.id))))}>حذف الترددات الفارغة ({num(empty.length)})</Button>}
        </div>
        <div className="overflow-x-auto rounded-lg border bg-surface"><div className="min-w-[33rem]">
          <div className={cx(GRID, 'border-b bg-sunken py-1 text-[0.8125rem] font-medium text-muted')}><span>التردد</span><span>الاستقطاب</span><span>الترميز</span><span>القنوات</span><span>القمر</span><span /></div>
          <div ref={scroller} className="h-[calc(100dvh-20rem)] min-h-72 overflow-y-auto">
            <div className="relative" style={{ height: v.getTotalSize() }}>
              {v.getVirtualItems().map((it) => {
                const t = rows[it.index];
                const s = sats.get(t.satId);
                return (
                  <div key={t.id} className={cx(GRID, 'absolute inset-x-0 top-0 border-b text-[0.8125rem] [&_.field]:py-0.5!')} style={{ height: ROW, transform: `translateY(${it.start}px)` }}>
                    {fixed ? <Ltr>{t.freq}</Ltr> : <NumCell label="التردد" value={t.freq} ok={valid.freq} onSave={(n) => patch(t, { freq: n })} />}
                    {fixed ? <Ltr>{t.pol}</Ltr> : <select aria-label="الاستقطاب" dir="ltr" className="field px-1!" value={t.pol} onChange={(e) => patch(t, { pol: e.target.value as Polarization })}><option>H</option><option>V</option>{(t.pol === 'L' || t.pol === 'R') && <option>{t.pol}</option>}</select>}
                    {fixed ? <Ltr>{t.sr || '—'}</Ltr> : <NumCell label="معدل الترميز" value={t.sr} ok={valid.sr} onSave={(n) => patch(t, { sr: n })} />}
                    <span className="tabular-nums">{count.get(t.id) ?? 0}</span>
                    <span className="truncate">{s ? <bdi>{s.name} <Ltr className="text-muted">{formatPosition(s.position)}</Ltr></bdi> : 'غير معروف'}</span>
                    <IconButton className="size-7!" label={`حذف ${t.freq} ${t.pol}`} onClick={() => (count.get(t.id) ? setRemoving(t) : commit(`حذف تردد ${t.freq}`, removeTransponders(db, new Set([t.id]))))}><Trash2 className="size-4" /></IconButton>
                  </div>
                );
              })}
            </div>
          </div>
        </div></div>
      </div>
      {fixed ? <aside><Card title="ترددات الشاشة"><p className="text-muted">الترددات في ملف الشاشة تأتي من بحث الشاشة نفسها، فلا تُعدَّل هنا. حذف تردد يحذف قنواته من القائمة. لإضافة تردد: ابحث عليه من الشاشة، ثم صدّر الملف من جديد وقارنه بملفك.</p></Card></aside> : <aside className="space-y-4">
        <Card title="تحديث جماعي">
          <Field label="سطر لكل تردد: القديم ← الجديد" hint={scope?.size === 1 ? 'يُطبَّق على القمر المختار فقط.' : 'يُطبَّق على كل الأقمار. اختر قمرًا لحصره.'}>
            <textarea className="field min-h-28 font-mono text-[0.875rem]" dir="ltr" placeholder={'11843 H -> 11861 V 27500\n11785 V -> 11785 H'} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} />
          </Field>
          <Button className="mt-3 w-full" disabled={!text.trim()} onClick={bulk}>تحديث الترددات</Button>
          {result && <div className="mt-3"><Notice tone="petrol">{result}</Notice></div>}
        </Card>
        <Card title="إضافة تردد">
          <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); commit(`إضافة تردد ${freq}`, { ...db, transponders: [...db.transponders, { id: newId('t'), satId: add.satId, name: `TP ${freq}`, freq, pol: add.pol, sr: Number(add.sr) }] }); setAdd({ ...add, freq: '' }); }}>
            <div className="col-span-2"><Field label="القمر"><select className="field" value={add.satId} onChange={(e) => setAdd({ ...add, satId: e.target.value })}>{satOptions}</select></Field></div>
            <Field label="التردد"><input className="field font-mono" dir="ltr" inputMode="numeric" value={add.freq} onChange={(e) => setAdd({ ...add, freq: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="الاستقطاب"><select className="field" dir="ltr" value={add.pol} onChange={(e) => setAdd({ ...add, pol: e.target.value as Polarization })}><option>H</option><option>V</option></select></Field>
            <Field label="الترميز"><input className="field font-mono" dir="ltr" inputMode="numeric" value={add.sr} onChange={(e) => setAdd({ ...add, sr: e.target.value.replace(/\D/g, '') })} /></Field>
            <Button type="submit" className="self-end" disabled={!add.satId || !valid.freq(freq) || !valid.sr(Number(add.sr)) || dup}>إضافة</Button>
          </form>
          <p className="mt-2 text-[0.8125rem] text-muted">{dup ? 'هذا التردد موجود بالفعل.' : 'التردد المضاف يظهر في الجهاز بلا قنوات حتى تبحث عليه.'}</p>
        </Card>
      </aside>}
      {removing && (
        <Modal title={`حذف التردد ${removing.freq} ${removing.pol}`} onClose={() => setRemoving(null)} footer={<><Button variant="danger" onClick={() => { commit(`حذف تردد ${removing.freq}`, removeTransponders(db, new Set([removing.id]))); setRemoving(null); }}>حذف التردد وقنواته</Button><Button onClick={() => setRemoving(null)}>إلغاء</Button></>}>
          <p>سيُحذف معه {channelsText(count.get(removing.id) ?? 0)}. يمكن التراجع بعد الحذف.</p>
        </Modal>
      )}
    </div>
  );
}
