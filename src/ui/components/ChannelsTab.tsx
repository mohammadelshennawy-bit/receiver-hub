import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, EyeOff, GripVertical, Lock, Search } from 'lucide-react';
import { CATEGORIES, classify, isForeign, normName, type Category } from '../../core/ops/classify';
import { findIssues, ISSUE_LABEL, removeDuplicates, type Issue } from '../../core/ops/cleanup';
import { moveBefore, moveStep, moveToNumber, ORDER_TEMPLATES, smartOrder } from '../../core/ops/order';
import { channelsInScope } from '../../core/ops/satellites';
import { indexDb, qualityOf, type Channel, type ChannelDb } from '../../core/schema';
import { ARABIC_NAMES } from '../../data/demo';
import { useRowHeight } from '../../store/look';
import { useStudio } from '../../store/studio';
import { BAR, CHANNEL_STATE, DOT, ROW_TINT } from './diffStyle';
import { MarkCard } from './MarkPicker';
import { Badge, Button, Card, Empty, Field, Ltr, Modal, cx } from './ui';
import { channelsText, num } from '../util';

const GRID = 'grid grid-cols-[1.75rem_1.75rem_2.75rem_minmax(8rem,1.6fr)_9.5rem_3.5rem_3.5rem_minmax(5.5rem,1fr)_4rem] items-center gap-x-2 max-md:grid-cols-[2rem_2rem_2.75rem_minmax(0,1fr)_7.5rem] max-sm:grid-cols-[1.75rem_1.75rem_2.5rem_minmax(0,1fr)_4.5rem] tiny:grid-cols-[1.5rem_2.25rem_minmax(0,1fr)_4.25rem] tiny:gap-x-1';
const HIDE = 'max-md:hidden';

interface Filters { q: string; kind: '' | 'tv' | 'radio'; cat: string; enc: '' | 'fta' | 'pay'; quality: string; fav: string; issue: '' | Issue | 'any'; diff: string; only: boolean }
const NO_FILTER: Filters = { q: '', kind: '', cat: '', enc: '', quality: '', fav: '', issue: '', diff: '', only: false };

function useCategories(db: ChannelDb) {
  return useMemo(() => {
    const ix = indexDb(db);
    return new Map(db.channels.map((c) => {
      const p = c.tpId ? ix.sat.get(ix.tp.get(c.tpId)?.satId ?? '')?.position : undefined;
      return [c.id, classify(c, isForeign(p))] as [string, Category];
    }));
  }, [db]);
}

export function ChannelsTab() {
  const ROW = useRowHeight(28);
  const { db: maybe, selected, select, commit, commitStep, patchChannels, source, onlySelected, satScope, setSatScope } = useStudio();
  const db = maybe!;
  const [f, setF] = useState<Filters>({ ...NO_FILTER, only: onlySelected });
  const caps = source?.tv?.caps;
  // نثبّت المجموعة عند تفعيل الفلتر حتى لا تختفي القناة عند إلغاء تحديدها
  const [pinned, setPinned] = useState(selected);
  const [editing, setEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'order' | 'clean' | 'favs' | null>(null);
  const ix = useMemo(() => indexDb(db), [db]);
  const cats = useCategories(db);
  const inScope = useMemo(() => channelsInScope(db, satScope), [db, satScope]);
  const issues = useMemo(() => { const all = findIssues(db); return inScope ? new Map([...all].filter(([id]) => inScope.has(id))) : all; }, [db, inScope]);
  const numbers = useMemo(() => { const n = { tv: 0, radio: 0 }; return new Map(db.channels.map((c) => [c.id, ++n[c.kind]])); }, [db]);

  // الملف المدمج: حالة كل قناة في المقارنة
  const diffs = useMemo(() => { const n = { new: 0, gone: 0, moved: 0, changed: 0 }; for (const c of db.channels) if (c.diff && (!inScope || inScope.has(c.id))) n[c.diff.state]++; return n; }, [db, inScope]);
  const states = (Object.keys(diffs) as (keyof typeof diffs)[]).filter((s) => diffs[s]);
  const merged = db.channels.some((c) => c.diff);

  const rows = useMemo(() => {
    const words = normName(f.q).split(' ').filter(Boolean);
    const raw = f.q.trim().toLowerCase();
    return db.channels.filter((c) => {
      const t = c.tpId ? ix.tp.get(c.tpId) : undefined;
      if (inScope && !inScope.has(c.id) && !f.only) return false;
      if (f.only && !pinned.has(c.id)) return false;
      if (f.kind && c.kind !== f.kind) return false;
      if (f.cat && cats.get(c.id) !== f.cat) return false;
      if (f.diff && c.diff?.state !== f.diff) return false;
      if (f.enc && c.scrambled !== (f.enc === 'pay')) return false;
      if (f.quality && qualityOf(c) !== f.quality) return false;
      if (f.fav && !((c.favs >> Number(f.fav)) & 1)) return false;
      if (f.issue && !(f.issue === 'any' ? issues.has(c.id) : issues.get(c.id)?.includes(f.issue))) return false;
      if (!raw) return true;
      const hay = normName(`${c.name} ${c.nameAr ?? ''} ${c.nameEn ?? ''}`);
      return (words.length > 0 && words.every((w) => hay.includes(w))) || String(t?.freq ?? '').startsWith(raw) || String(c.sid) === raw;
    });
  }, [db, f, ix, cats, issues, pinned, inScope]);
  const filtered = rows.length !== db.channels.length;

  /* ---------- التحديد ---------- */
  const anchor = useRef<string | null>(null);
  const toggle = (id: string, range: boolean) => {
    const next = new Set(selected);
    const a = range && anchor.current ? rows.findIndex((r) => r.id === anchor.current) : -1;
    if (a >= 0) {
      const b = rows.findIndex((r) => r.id === id);
      rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((r) => next.add(r.id));
    } else if (next.has(id)) next.delete(id); else next.add(id);
    anchor.current = id;
    select(next);
  };
  const shownSelected = rows.filter((r) => selected.has(r.id)).length;
  const remove = useCallback(() => {
    if (selected.size) commit(`حذف ${channelsText(selected.size)}`, { ...db, channels: db.channels.filter((c) => !selected.has(c.id)) });
  }, [db, selected, commit]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog')) return;
      if (e.key === 'Delete') remove();
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA') { e.preventDefault(); select(new Set(rows.map((r) => r.id))); }
      if (e.key === 'Escape') select(new Set());
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [remove, rows, select]);

  /* ---------- الجدول الافتراضي والسحب ---------- */
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const dragRow = drag ? rows.findIndex((r) => r.id === drag.id) : -1;
  const v = useVirtualizer({
    count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 12,
    // نُبقي الصف المسحوب مركّبًا حتى لا يفقد المتصفح التقاط المؤشر عند التمرير بعيدًا
    rangeExtractor: (r) => { const base = defaultRangeExtractor(r); return dragRow >= 0 && !base.includes(dragRow) ? [...base, dragRow].sort((a, b) => a - b) : base; },
  });
  useEffect(() => { v.measure(); }, [ROW, v]);
  // تحريك المحدد خطوة أو أكثر، مع إبقائه ظاهرًا
  const follow = useRef<{ id: string } | null>(null);
  const nudge = useCallback((ids: Set<string>, up: boolean, steps = 1) => {
    let channels = db.channels, view = rows;
    for (let i = 0; i < steps; i++) {
      const next = moveStep(channels, ids, up, view);
      if (next === channels) break;
      const shown = new Set(rows.map((r) => r.id));
      channels = next; view = next.filter((c) => shown.has(c.id));
    }
    if (channels === db.channels) return;
    const moved = view.filter((c) => ids.has(c.id));
    follow.current = up ? moved[0] : moved.at(-1)!;
    commitStep(`تحريك ${channelsText(moved.length)}`, { ...db, channels }, [...ids].join());
  }, [db, rows, commitStep]);
  useEffect(() => {
    if (!follow.current) return;
    const at = rows.findIndex((r) => r.id === follow.current!.id);
    follow.current = null;
    if (at >= 0) v.scrollToIndex(at, { align: 'auto' });
  }, [rows, v]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !selected.size) return;
      if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog')) return;
      e.preventDefault();
      nudge(selected, e.key === 'ArrowUp', e.shiftKey ? 10 : 1);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [nudge, selected]);
  const auto = useRef(0);
  const pointerY = useRef(0);
  const indexAt = () => {
    const el = scroller.current!;
    const y = pointerY.current - el.getBoundingClientRect().top + el.scrollTop;
    return Math.max(0, Math.min(rows.length, Math.round(y / ROW)));
  };
  const startDrag = (e: RPointerEvent, id: string) => {
    if (e.button) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerY.current = e.clientY;
    setDrag({ id, over: rows.findIndex((r) => r.id === id) });
    const tick = () => {
      const el = scroller.current;
      if (!el) return;
      const b = el.getBoundingClientRect();
      const near = pointerY.current < b.top + 48 ? pointerY.current - b.top - 48 : pointerY.current > b.bottom - 48 ? pointerY.current - b.bottom + 48 : 0;
      if (near) { el.scrollTop += near / 2.5; setDrag((d) => d && { ...d, over: indexAt() }); }
      auto.current = requestAnimationFrame(tick);
    };
    auto.current = requestAnimationFrame(tick);
  };
  const moveDrag = (e: RPointerEvent) => { if (drag) { pointerY.current = e.clientY; const over = indexAt(); if (over !== drag.over) setDrag({ ...drag, over }); } };
  const endDrag = (apply: boolean) => {
    cancelAnimationFrame(auto.current);
    if (drag && apply) {
      const ids = selected.has(drag.id) ? selected : new Set([drag.id]);
      const next = moveBefore(db.channels, ids, rows[drag.over]?.id ?? nextAfterLast());
      if (next.some((c, i) => c.id !== db.channels[i].id)) commit(`نقل ${channelsText(ids.size)}`, { ...db, channels: next });
    }
    setDrag(null);
  };
  // إسقاط بعد آخر صف ظاهر في قائمة مفلترة: يوضع بعده مباشرة لا في نهاية القائمة كلها
  const nextAfterLast = () => { const last = rows.at(-1); return last ? db.channels[db.channels.findIndex((c) => c.id === last.id) + 1]?.id ?? null : null; };
  useEffect(() => () => cancelAnimationFrame(auto.current), []);

  const favCount = caps?.favs ?? source?.binary?.profile.favorites.count ?? 16;
  const set = <K extends keyof Filters>(k: K, val: Filters[K]) => { setF({ ...f, [k]: val }); scroller.current?.scrollTo(0, 0); };
  const sel = <K extends keyof Filters>(k: K, label: string, opts: [string, string][]) => (
    <select aria-label={label} className={cx('field w-auto! max-w-44', f[k] && 'border-petrol-ink! bg-petrol-soft!')} value={String(f[k])} onChange={(e) => set(k, e.target.value as Filters[K])}>
      <option value="">{label}</option>{opts.map(([val, l]) => <option key={val} value={val}>{l}</option>)}
    </select>
  );

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative block min-w-48 flex-1"><Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden /><input aria-label="بحث في القنوات" className="field ps-8!" placeholder="اسم أو تردد أو SID" value={f.q} onChange={(e) => set('q', e.target.value)} /></span>
          {sel('kind', 'تلفزيون وراديو', [['tv', 'تلفزيون'], ['radio', 'راديو']])}
          {sel('cat', 'كل الفئات', Object.entries(CATEGORIES))}
          {sel('enc', 'التشفير', [['fta', 'مفتوحة'], ['pay', 'مشفرة']])}
          {sel('quality', 'الجودة', [['SD', 'SD'], ['HD', 'HD'], ['HEVC', 'HEVC']])}
          {favCount > 0 && sel('fav', 'المفضلات', db.favNames.slice(0, favCount).map((n, i) => [String(i), `${i + 1}. ${n}`]))}
          {sel('issue', 'المشاكل', [['any', 'أي مشكلة'], ...(Object.entries(ISSUE_LABEL) as [string, string][])])}
          {(selected.size > 0 || f.only) && <Button size="sm" aria-pressed={f.only} className={f.only ? 'bg-petrol-soft! text-petrol-ink!' : ''} onClick={() => { setPinned(selected); setF({ ...f, only: !f.only }); }}>المحدد فقط</Button>}
          {JSON.stringify(f) !== JSON.stringify(NO_FILTER) && <Button size="sm" variant="ghost" onClick={() => setF(NO_FILTER)}>مسح</Button>}
        </div>
        {(states.length > 0 || f.diff) && (
          <div role="group" aria-label="ألوان الدمج" className="flex flex-wrap items-center gap-1.5">
            <span className="text-[0.8125rem] text-muted">ألوان الدمج:</span>
            {states.map((s) => <button key={s} type="button" aria-pressed={f.diff === s} onClick={() => set('diff', f.diff === s ? '' : s)} className={cx('inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] pointer-coarse:min-h-10', f.diff === s ? 'border-petrol-ink bg-petrol-soft font-medium' : 'bg-surface hover:bg-petrol-soft')}><span className={cx('size-2.5 rounded-full', DOT[s])} aria-hidden />{CHANNEL_STATE[s]}<span className="font-semibold tabular-nums">{num(diffs[s])}</span></button>)}
            {f.diff && <Button size="sm" variant="ghost" onClick={() => set('diff', '')}>عرض الكل</Button>}
          </div>
        )}
        <div className="overflow-hidden rounded-lg border bg-surface">
          <div className={cx(GRID, merged && 'border-s-4 border-s-transparent', 'border-b bg-sunken px-2 py-1 text-[0.8125rem] font-medium text-muted')}>
            <span className="tiny:hidden" />
            <input type="checkbox" aria-label="تحديد كل الظاهر" className="size-4 justify-self-center accent-petrol-ink" checked={rows.length > 0 && shownSelected === rows.length}
              ref={(el) => { if (el) el.indeterminate = shownSelected > 0 && shownSelected < rows.length; }}
              onChange={() => select(shownSelected === rows.length ? new Set() : new Set(rows.map((r) => r.id)))} />
            <span>الرقم</span><span>القناة</span><span>التردد</span><span className={HIDE}>SID</span><span className={HIDE}>النوع</span><span className={HIDE}>الفئة</span><span className={HIDE}>المفضلة</span>
          </div>
          <div ref={scroller} className={cx('relative h-[calc(100dvh-21rem)] min-h-80 overflow-auto', drag && 'select-none')}>
            {!rows.length && <Empty title="لا قنوات مطابقة">{inScope && !inScope.size ? <>لا قنوات على القمر المختار في هذا الملف. <button type="button" className="underline underline-offset-4" onClick={() => setSatScope('all')}>عرض كل الأقمار</button></> : 'غيّر البحث أو امسح الفلاتر.'}</Empty>}
            <div style={{ height: v.getTotalSize() }} className="relative">
              {v.getVirtualItems().map((it) => {
                const c = rows[it.index];
                const t = c.tpId ? ix.tp.get(c.tpId) : undefined;
                const on = selected.has(c.id);
                const iss = issues.get(c.id);
                return (
                  <div key={c.id} data-row data-diff={c.diff?.state} title={c.diff && `${CHANNEL_STATE[c.diff.state]}${c.diff.note ? `: ${c.diff.note}` : ''}`} style={{ transform: `translateY(${it.start}px)`, height: ROW }}
                    className={cx(GRID, 'absolute inset-x-0 top-0 border-b px-2 text-[0.8125rem] leading-5', merged && cx('border-s-4', BAR[c.diff?.state ?? 'same']), c.diff ? cx(ROW_TINT[c.diff.state], on && 'ring-1 ring-petrol-ink ring-inset') : on ? 'bg-petrol-soft' : 'hover:bg-sunken', drag && (on && selected.has(drag.id) ? true : c.id === drag.id) && 'opacity-40')}>
                    <button type="button" aria-label={`سحب ${c.name}`} className="grid h-full cursor-grab touch-none tiny:hidden place-items-center text-muted active:cursor-grabbing"
                      onPointerDown={(e) => startDrag(e, c.id)} onPointerMove={moveDrag} onPointerUp={() => endDrag(true)} onPointerCancel={() => endDrag(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(on ? selected : new Set([c.id]), e.key === 'ArrowUp', e.shiftKey ? 10 : 1); }
                      }}><GripVertical className="size-4" /></button>
                    <input type="checkbox" aria-label={`تحديد ${c.name}`} className="size-4 justify-self-center accent-petrol-ink" checked={on} onChange={() => undefined} onClick={(e) => toggle(c.id, e.shiftKey)} />
                    <span className="font-mono text-[0.8125rem] text-muted tabular-nums">{numbers.get(c.id)}</span>
                    {editing === c.id
                      ? <NameInput value={c.name} onDone={(n) => { setEditing(null); if (n && n !== c.name) patchChannels(`إعادة تسمية ${c.name}`, new Set([c.id]), { name: n }); }} />
                      : (
                        <button type="button" title={caps?.rename === false ? undefined : 'اضغط لإعادة التسمية'} disabled={caps?.rename === false} onClick={() => setEditing(c.id)} className="flex min-w-0 cursor-text items-center gap-1.5 text-start">
                          <bdi className="truncate font-medium">{c.name || '(بلا اسم)'}</bdi>{c.diff && <span className="sr-only">، {CHANNEL_STATE[c.diff.state]}</span>}
                          {c.scrambled && <Badge tone="warn">$</Badge>}
                          {c.lock && <Lock className="size-3.5 shrink-0 text-muted" aria-label="مقفلة" />}
                          {c.skip && <EyeOff className="size-3.5 shrink-0 text-muted" aria-label="متخطاة" />}
                          {iss && <Badge tone="bad">{ISSUE_LABEL[iss[0]]}</Badge>}
                        </button>
                      )}
                    <span className="min-w-0 truncate" title={t && `${ix.sat.get(t.satId)?.name ?? ''} ${t.freq} ${t.pol} ${t.sr}`}>{t ? <Ltr className="whitespace-nowrap">{t.freq} {t.pol}<span className="max-sm:hidden"> {t.sr}</span></Ltr> : '—'}</span>
                    <Ltr className={cx(HIDE, 'text-right')}>{c.sid || '—'}</Ltr>
                    <span className={cx(HIDE, 'whitespace-nowrap')}><Ltr mono={false}>{c.kind === 'radio' ? 'Radio' : qualityOf(c)}</Ltr></span>
                    <span className={cx(HIDE, 'truncate text-muted')}>{CATEGORIES[cats.get(c.id)!]}</span>
                    <span className={cx(HIDE, 'truncate')}><Ltr>{Array.from({ length: 16 }, (_, i) => ((c.favs >> i) & 1 ? i + 1 : 0)).filter(Boolean).join(' ')}</Ltr></span>
                  </div>
                );
              })}
              {drag && <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-coral" style={{ top: drag.over * ROW - 1 }} />}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-sunken px-3 py-2 text-[0.8125rem] text-muted">
            <span className="flex flex-wrap items-center gap-2">{filtered ? `${num(rows.length)} من ${num(db.channels.length)}` : channelsText(db.channels.length)}{selected.size > 0 && `، المحدد ${num(selected.size)}`}
              {selected.size > 0 && <MoveButtons nudge={(up) => nudge(selected, up)} />}</span>
            {issues.size > 0 && <button type="button" className="underline underline-offset-4" onClick={() => setDialog('clean')}>{channelsText(issues.size)} تحتاج مراجعة</button>}
          </div>
        </div>
      </div>
      <SidePanel openOrder={() => setDialog('order')} openClean={() => setDialog('clean')} openFavs={() => setDialog('favs')} remove={remove} favCount={favCount} nudge={(up) => nudge(selected, up)} />
      {dialog === 'order' && <OrderDialog onClose={() => setDialog(null)} />}
      {dialog === 'clean' && <CleanDialog issues={issues} onClose={() => setDialog(null)} show={(i) => { setF({ ...NO_FILTER, issue: i }); setDialog(null); }} />}
      {dialog === 'favs' && <FavNames count={favCount} onClose={() => setDialog(null)} />}
    </div>
  );
}

function NameInput({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const done = useRef(false);
  const finish = (x: string | null) => { if (!done.current) { done.current = true; onDone(x); } };
  return <input autoFocus dir="auto" aria-label="اسم القناة" className="field py-0! leading-6" value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()}
    onBlur={() => finish(v.trim())} onKeyDown={(e) => { if (e.key === 'Enter') finish(v.trim()); if (e.key === 'Escape') { e.stopPropagation(); finish(null); } }} />;
}

const MoveButtons = ({ nudge, disabled, className }: { nudge: (up: boolean) => void; disabled?: boolean; className?: string }) => (
  <span role="group" aria-label="تحريك المحدد" className="flex gap-1.5">
    <Button size="sm" className={className} disabled={disabled} title="سهم لأعلى. مع Shift: عشر خطوات" onClick={() => nudge(true)}><ArrowUp className="size-4" aria-hidden />لأعلى</Button>
    <Button size="sm" className={className} disabled={disabled} title="سهم لأسفل. مع Shift: عشر خطوات" onClick={() => nudge(false)}><ArrowDown className="size-4" aria-hidden />لأسفل</Button>
  </span>
);

function SidePanel({ openOrder, openClean, openFavs, remove, favCount, nudge }: { nudge: (up: boolean) => void; openOrder: () => void; openClean: () => void; openFavs: () => void; remove: () => void; favCount: number }) {
  const { db: maybe, selected, commit, patchChannels, source, satScope } = useStudio();
  const db = maybe!;
  const [to, setTo] = useState('');
  const [find, setFind] = useState('');
  const [repl, setRepl] = useState('');
  const chosen = useMemo(() => db.channels.filter((c) => selected.has(c.id)), [db, selected]);
  const n = chosen.length;
  const inScope = useMemo(() => channelsInScope(db, satScope), [db, satScope]);
  const scope = n ? selected : inScope ?? new Set(db.channels.map((c) => c.id));
  const arabic = (c: Channel) => c.nameAr ?? ARABIC_NAMES.get(c.name.toLowerCase().replace(/\s+(hd|sd)$/, '').trim());
  const canArabic = useMemo(() => db.channels.filter((c) => { const a = scope.has(c.id) && arabic(c); return a && a !== c.name; }).length, [db, scope]);
  const canEnglish = useMemo(() => db.channels.filter((c) => scope.has(c.id) && c.nameEn && c.nameEn !== c.name).length, [db, scope]);
  const every = (p: (c: Channel) => boolean) => n > 0 && chosen.every(p);
  const flag = (k: 'lock' | 'skip' | 'scrambled', label: string) => {
    const on = every((c) => c[k]);
    return <Button size="sm" disabled={!n} aria-pressed={on} className={on ? 'bg-petrol-soft! text-petrol-ink!' : ''} onClick={() => patchChannels(`${label} لـ ${channelsText(n)}`, selected, { [k]: !on })}>{label}</Button>;
  };
  const f = source?.binary?.profile.channel.fields;
  const caps = source?.tv?.caps;
  return (
    <aside className="space-y-4">
      <Card title={n ? `المحدد: ${channelsText(n)}` : 'لم تحدد قنوات'}>
        <div className="space-y-4">
          <div><MoveButtons nudge={nudge} disabled={!n} className="min-h-10! flex-1" /><p className="mt-1 text-[0.8125rem] text-muted">{n ? 'أو بأسهم الكيبورد ↑ ↓، ومع Shift عشر خطوات.' : 'حدد قناة أو أكثر لتحريكها.'}</p></div>
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); const k = Number(to); if (n && k >= 1) commit(`نقل ${channelsText(n)} إلى ${k}`, { ...db, channels: moveToNumber(db.channels, selected, k) }); }}>
            <div className="flex-1"><Field label="نقل المحدد ليبدأ من رقم"><input className="field" inputMode="numeric" dir="ltr" value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} disabled={!n} /></Field></div>
            <Button type="submit" disabled={!n || !Number(to)}>نقل</Button>
          </form>
          {favCount > 0 && <div>
            <div className="mb-1 flex items-center justify-between"><span className="text-[0.8125rem] font-medium text-muted">المفضلات</span><button type="button" className="text-[0.8125rem] text-petrol-ink underline-offset-4 hover:underline" onClick={openFavs}>تغيير الأسماء</button></div>
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: favCount }, (_, i) => {
                const on = every((c) => !!((c.favs >> i) & 1));
                return <button key={i} type="button" disabled={!n} aria-pressed={on} title={db.favNames[i]} aria-label={`مفضلة ${i + 1}: ${db.favNames[i]}`}
                  onClick={() => patchChannels(`مفضلة ${i + 1}`, selected, (c) => ({ favs: on ? c.favs & ~(1 << i) : c.favs | (1 << i) }))}
                  className={cx('min-h-9 rounded-md border font-mono disabled:opacity-45 pointer-coarse:min-h-10', on ? 'border-petrol-ink bg-petrol-soft text-petrol-ink' : 'hover:bg-petrol-soft')}>{i + 1}</button>;
              })}
            </div>
          </div>}
          <div className="flex flex-wrap gap-1.5">{caps?.lock !== false && flag('lock', 'قفل')}{caps?.skip !== false && flag('skip', source?.tv?.format === 'sony-sdb' ? 'إخفاء' : 'تخطي')}{!caps && flag('scrambled', 'مشفرة')}</div>
          {f && !f.lock && every((c) => c.lock || c.skip) && <p className="text-[0.8125rem] text-warn">القفل والتخطي لا يُكتبان في صيغة هذا الملف، ويُحفظان في CSV وXML وJSON فقط.</p>}
          <Button variant="danger" className="w-full" disabled={!n} onClick={remove}>حذف المحدد</Button>
          {caps && caps.remove !== 'delete' && <p className="text-[0.8125rem] text-muted">{caps.remove === 'hide' ? 'هذه الشاشة لا تقبل الحذف من الملف: القناة المحذوفة تُنقل للنهاية وتُخفى.' : 'هذه الشاشة لا تقبل الحذف من الملف: القناة المحذوفة تُنقل للنهاية.'}</p>}
        </div>
      </Card>
      <Card title="الترتيب والتنظيف">
        <div className="grid gap-2"><Button onClick={openOrder}>ترتيب بقالب جاهز</Button><Button onClick={openClean}>تنظيف القائمة</Button></div>
      </Card>
      {caps?.rename !== false && <MarkCard />}
      {caps?.rename !== false && <Card title={n ? 'أسماء المحدد' : 'أسماء القائمة'}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" disabled={!canArabic} onClick={() => patchChannels('الأسماء العربية', scope, (c) => { const a = arabic(c); return a ? { name: a, nameEn: c.nameEn ?? c.name, nameAr: a } : {}; })}>للعربية ({canArabic})</Button>
            <Button size="sm" disabled={!canEnglish} onClick={() => patchChannels('الأسماء الإنجليزية', scope, (c) => (c.nameEn ? { name: c.nameEn } : {}))}>للإنجليزية ({canEnglish})</Button>
          </div>
          <Field label="بحث عن"><input className="field" dir="auto" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
          <Field label="استبدال بـ"><input className="field" dir="auto" value={repl} onChange={(e) => setRepl(e.target.value)} /></Field>
          <Button className="w-full" disabled={!find} onClick={() => patchChannels(`استبدال «${find}»`, scope, (c) => { const name = c.name.replaceAll(find, repl).replace(/\s+/g, ' ').trim(); return name && c.name.includes(find) ? { name } : {}; })}>استبدال</Button>
        </div>
      </Card>}
    </aside>
  );
}

function OrderDialog({ onClose }: { onClose: () => void }) {
  const { db: maybe, selected, commit, satScope } = useStudio();
  const db = maybe!;
  const inScope = useMemo(() => channelsInScope(db, satScope), [db, satScope]);
  const [id, setId] = useState(ORDER_TEMPLATES[0].id);
  const [hd, setHd] = useState(true);
  const [only, setOnly] = useState(selected.size > 1);
  const t = ORDER_TEMPLATES.find((x) => x.id === id)!;
  const cats = useCategories(db);
  const counts = useMemo(() => { const m = new Map<Category, number>(); for (const [id, c] of cats) if (!inScope || inScope.has(id)) m.set(c, (m.get(c) ?? 0) + 1); return m; }, [cats, inScope]);
  return (
    <Modal title="ترتيب بقالب جاهز" onClose={onClose} footer={<><Button variant="primary" onClick={() => { commit(`ترتيب: ${t.label}`, { ...db, channels: smartOrder(db, t, { hdFirst: hd, scope: only ? selected : inScope ?? undefined }) }); onClose(); }}>تطبيق الترتيب</Button><Button onClick={onClose}>إلغاء</Button></>}>
      <div className="grid gap-2 sm:grid-cols-2">
        {ORDER_TEMPLATES.map((x) => <label key={x.id} className={cx('flex gap-2 rounded-md border p-3', x.id === id && 'border-petrol-ink bg-petrol-soft')}><input type="radio" name="tpl" className="mt-1.5 accent-petrol-ink" checked={x.id === id} onChange={() => setId(x.id)} /><span><span className="block font-semibold">{x.label}</span><span className="text-muted">{x.description}</span></span></label>)}
      </div>
      <h3 className="mt-4 mb-2 font-semibold">ترتيب الفئات</h3>
      <ol className="list-inside list-decimal gap-x-6 sm:columns-2">{t.order.filter((c) => counts.get(c)).map((c) => <li key={c}>{CATEGORIES[c]} <span className="text-muted">({counts.get(c)})</span></li>)}</ol>
      <div className="mt-4 space-y-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={hd} onChange={(e) => setHd(e.target.checked)} />قنوات HD قبل SD للقنوات المشهورة</label>
        {selected.size > 1 && <label className="flex items-center gap-2"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />ترتيب القنوات المحددة فقط ({num(selected.size)})</label>}
      </div>
      {inScope && !only && <p className="mt-3">يُرتَّب القمر المختار وحده، وقنوات الأقمار الأخرى تبقى في أرقامها.</p>}
      <p className="mt-3 text-muted">الفئة تُستنتج من الاسم، فقد تحتاج بعض القنوات نقلًا يدويًا. يمكن التراجع بـ <Ltr>Ctrl+Z</Ltr>.</p>
    </Modal>
  );
}

function CleanDialog({ issues, onClose, show }: { issues: Map<string, Issue[]>; onClose: () => void; show: (i: Issue) => void }) {
  const { db: maybe, commit } = useStudio();
  const db = maybe!;
  const count = (i: Issue) => [...issues.values()].filter((x) => x.includes(i)).length;
  const clean = (i: Issue) => {
    // المكرر في نطاق القمر المختار فقط
    if (i === 'duplicate') { const clean = new Map(removeDuplicates(db).db.channels.map((c) => [c.id, c])); const dup = (c: Channel) => issues.get(c.id)?.includes('duplicate'); commit(`حذف المكرر (${count(i)})`, { ...db, channels: db.channels.filter((c) => !dup(c)).map((c) => clean.get(c.id) ?? c) }); return; }
    commit(`حذف: ${ISSUE_LABEL[i]}`, { ...db, channels: db.channels.filter((c) => !issues.get(c.id)?.includes(i)) });
  };
  const HELP: Record<Issue, string> = {
    duplicate: 'نفس القمر والتردد وSID. تبقى الأولى وتُضم إليها مفضلات المحذوف.', placeholder: 'أسماء مثل SID_4021 أو Test أو فراغ.',
    'no-streams': 'لا PID للصورة ولا للصوت، وغالبًا توقفت عن البث.', 'no-transponder': 'تشير إلى تردد غير موجود في الملف.',
  };
  return (
    <Modal title="تنظيف القائمة" onClose={onClose}>
      <ul className="divide-y">
        {(Object.keys(ISSUE_LABEL) as Issue[]).map((i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
            <div className="min-w-0 flex-1 basis-52"><p className="font-semibold">{ISSUE_LABEL[i]} <span className="font-normal text-muted">({count(i)})</span></p><p className="text-muted">{HELP[i]}</p></div>
            <div className="flex gap-1.5"><Button size="sm" disabled={!count(i)} onClick={() => show(i)}>عرض</Button><Button size="sm" variant="danger" disabled={!count(i)} onClick={() => clean(i)}>حذف</Button></div>
          </li>
        ))}
      </ul>
      <p className="border-t pt-3 text-muted">الترددات الفارغة تُحذف من تبويب «الترددات».</p>
    </Modal>
  );
}

function FavNames({ count, onClose }: { count: number; onClose: () => void }) {
  const { db: maybe, commit, source } = useStudio();
  const db = maybe!;
  const [names, setNames] = useState(db.favNames);
  return (
    <Modal title="أسماء المفضلات" onClose={onClose} footer={<><Button variant="primary" onClick={() => { commit('أسماء المفضلات', { ...db, favNames: names.map((n, i) => n.trim() || `FAV ${i + 1}`) }); onClose(); }}>حفظ</Button><Button onClick={onClose}>إلغاء</Button></>}>
      {source?.binary && <p className="mb-3 text-muted">أسماء المجموعات ثابتة في سوفت الجهاز ولا توجد داخل ملف القنوات. التسمية هنا للمحرر ونسخة JSON.</p>}
      <div className="grid gap-3 sm:grid-cols-2">{names.slice(0, count).map((n, i) => <Field key={i} label={`مفضلة ${i + 1}`}><input className="field" dir="auto" value={n} onChange={(e) => setNames(names.map((x, k) => (k === i ? e.target.value : x)))} /></Field>)}</div>
    </Modal>
  );
}
