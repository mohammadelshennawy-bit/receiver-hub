import { acceptsBinary, deviceLabel, fileNamesOf, pickDevice } from '../../profiles/pick';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Check } from 'lucide-react';
import { ACCEPTED } from '../../core/formats/import';
import { comparableByFreq } from '../../core/ops/merge';
import { comparePair, markStates, mergePair, presetFor, toggleRows, tpTextOf, type ChannelRow, type MergeMode, type RowState, type TpRow } from '../../core/ops/pair';
import { describeFile } from '../../core/ops/filename';
import { addMark } from '../../core/ops/mark';
import { commonOf, satsInScope } from '../../core/ops/satellites';
import { transferOrder } from '../../core/ops/transfer';
import { ADD_BLOCK, planAdd, type AddBlock } from '../../core/ops/tvadd';
import { normName } from '../../core/ops/classify';
import type { ChannelDb } from '../../core/schema';
import { demoNewerFile } from '../../data/demo';
import { allDevices, useApp, useFollowed } from '../../store/app';
import { useFiles } from '../../store/files';
import { useStudio, type OpenedFile } from '../../store/studio';
import { useOpenFile } from '../useOpenFile';
import { BAR, CHANNEL_STATE, DOT, ROW_TINT } from './diffStyle';
import { FolderFiles } from './Folder';
import { MarkPicker, nameField, useMark } from './MarkPicker';
import { Button, Card, Field, Ltr, Notice, cx, SearchInput } from './ui';
import { channelsText, fileStamp, fmtDate, num, readFile } from '../util';

type View = 'channels' | 'tps';
type Filter = RowState | 'diff' | 'all';
const LABEL: Record<View, Record<RowState, string>> = {
  channels: CHANNEL_STATE,
  tps: { new: 'جديد', gone: 'ناقص من الجديد', moved: '', changed: 'تغيّر ترميزه', same: 'متطابق' },
};
const MODES: { id: MergeMode; label: string; help: string }[] = [
  { id: 'add', label: 'إضافة الجديد إلى الأصلي', help: 'ترتيبك ومفضلاتك كما هي، وتُضاف القنوات والترددات الجديدة. لا يُحذف شيء.' },
  { id: 'sync', label: 'تحديث الأصلي بالكامل', help: 'مثل السابق، ويُحذف ما لم يعد في الجديد.' },
  { id: 'retune', label: 'تصحيح الترددات فقط', help: 'قنواتك نفسها بتردداتها الجديدة، بلا إضافة ولا حذف.' },
  { id: 'base', label: 'الجديد أساسًا + الناقص', help: 'ترتيب الجديد ومفضلاته، ويُضاف إليه ما في الأصلي وليس فيه.' },
  { id: 'order', label: 'الجديد بترتيب الأصلي', help: 'قنوات الجديد وتردداته، مرتبة مثل الأصلي. المطابقة بالتردد ورقم الخدمة، ثم بالاسم، ثم ببيانات البث.' },
  { id: 'orderadd', label: 'الجديد بترتيب الأصلي + الناقص', help: 'مثل السابق، وتُضاف القنوات الموجودة في الأصلي وحده، كل قناة في مكانها.' },
];
const PAGE = 200;
const isLikeMine = (m: MergeMode) => m === 'order' || m === 'orderadd';
const isNewBase = (m: MergeMode) => m === 'base' || isLikeMine(m);

/** الأصلي هو الملف قبل الدمج، حتى لو كان المفتوح الآن هو المدمج. */
export function MergeTab() {
  const { db, source, latest } = useStudio();
  const original = useMemo<OpenedFile>(() => source!.merged?.original ?? { source: source!, db: db! }, [source, db]);
  return latest ? <Compare original={original} latest={latest} /> : <PickLatest original={original} />;
}

function PickLatest({ original }: { original: OpenedFile }) {
  const { files, read } = useFiles();
  const { run, error, setError } = useOpenFile();
  const input = useRef<HTMLInputElement>(null);
  const usable = files.filter((f) => f.name !== original.source.name).slice(0, 6);
  return (
    <Card title="افتح الملف الجديد بجانب الأصلي">
      <p className="mb-1">الأصلي: <Ltr className="font-medium break-all">{original.source.name}</Ltr></p>
      <p className="mb-4 max-w-[70ch] text-muted">ملف أحدث من الجهاز نفسه، أو ملف جهاز آخر، ريسيفر أو شاشة. تظهر القنوات والترددات متقابلة بألوان الفروق، ثم تنقل الترتيب وتضيف القنوات الناقصة من أحدهما إلى الآخر.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => input.current?.click()}>اختيار الملف الجديد</Button>
        <input ref={input} type="file" className="hidden" aria-label="الملف الجديد" accept={ACCEPTED} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await run(f.name, await readFile(f), { compare: true }); }} />
        {original.source.synthetic && <Button onClick={() => void run('DEMO_newer_nilesat.bin', demoNewerFile(), { compare: true, synthetic: true })}>تجربة بملف جديد نموذجي</Button>}
        <a href="#files" className="inline-flex min-h-10 items-center rounded-md border px-4 font-medium hover:bg-petrol-soft">تصفح ملفات القنوات المتاحة</a>
      </div>
      <div className="mt-5"><FolderFiles action="قارن به" hide={original.source.name} onPick={(f) => void run(f.name, f.bytes, { compare: true })} /></div>
      {usable.length > 0 && <div className="mt-5"><p className="mb-1 font-medium">ملفات فتحتها من قبل</p><ul className="divide-y border-y">{usable.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0"><Ltr className="break-all">{f.name}</Ltr><span className="block text-[0.8125rem] text-muted">{channelsText(f.channels)}، فُتح {fmtDate(f.savedAt)}</span></span><Button size="sm" onClick={async () => { const b = await read(f.id); if (b) await run(f.name, b, { compare: true }); else setError({ name: f.name, message: 'لم يعد الملف محفوظًا في المتصفح. افتحه من جهازك.' }); }}>قارن به</Button></li>)}</ul></div>}
      {error && <div className="mt-4"><Notice tone="bad" title={<>تعذّر فتح <bdi>{error.name}</bdi></>}>{error.message}</Notice></div>}
    </Card>
  );
}

const FileBox = ({ title, note, file, children }: { title: string; note?: string | false; file: OpenedFile; children?: React.ReactNode }) => {
  const tv = file.db.channels.filter((c) => c.kind === 'tv').length;
  return (
    <div className="min-w-0 rounded-lg border bg-surface p-3">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{title}{note && <span className="ms-2 text-[0.8125rem] font-normal text-petrol-ink">{note}</span>}</h2>{children}</div>
      <p className="font-medium wrap-anywhere"><Ltr mono={false}>{file.source.name}</Ltr></p>
      <p className="text-[0.8125rem] text-muted">تلفزيون {num(tv)}، راديو {num(file.db.channels.length - tv)}، ترددات {num(file.db.transponders.length)}. <bdi>{file.source.label}</bdi></p>
    </div>
  );
};

function Compare({ original, latest }: { original: OpenedFile; latest: OpenedFile }) {
  const { db, source, commit, select, setTab, setLatest, openPair, pairMode, satScope, past, target, setTarget } = useStudio();
  const customDevices = useApp((s) => s.devices);
  const followed = useFollowed();
  const { run, error } = useOpenFile();
  const mine = original.db;
  // الناتج يُكتب في «الجديد» كلما كان أحد الملفين لشاشة، والتبديل يعكس الاتجاه
  const tv = !!latest.source.tv, fixed = tv || !!original.source.tv;
  const caps = latest.source.tv?.caps;
  const sameKind = original.source.tv?.format === latest.source.tv?.format;
  const first: MergeMode = pairMode ?? (fixed ? 'order' : 'add');
  const [mark, setMark] = useMark();
  const [marking, setMarking] = useState(false);
  const [mode, setMode] = useState<MergeMode | 'custom'>(first);
  const [base, setBase] = useState<'mine' | 'latest'>(isNewBase(first) ? 'latest' : 'mine');
  const [view, setView] = useState<View>('channels');
  const [filter, setFilter] = useState<Filter>('diff');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [place, setPlace] = useState<'end' | 'category'>('end');
  const [elsewhere, setElsewhere] = useState(true);
  const [likeMine, setLikeMine] = useState(isLikeMine(first));
  /** likeMine مع إضافة الناقص من الأصلي */
  const [full, setFull] = useState(first === 'orderadd');
  const [names, setNames] = useState(sameKind);
  const [flags, setFlags] = useState(true);
  const input = useRef<HTMLInputElement>(null);

  // «تلقائي» يعني نايل سات فقط إذا كان في الملفين معًا. ملف الشاشة يُنقل إليه الترتيب كاملًا، فلا يُقصر على قمر.
  const scoped = useMemo(() => {
    if (tv) return null;
    const nile = (x: ChannelDb) => x.satellites.some((s) => commonOf(s)?.id === 'nilesat');
    return satsInScope(latest.db, satScope === 'auto' ? (nile(mine) && nile(latest.db) ? 'nilesat' : 'all') : satScope);
  }, [mine, latest, satScope, tv]);
  const pair = useMemo(() => comparePair(mine, latest.db, scoped), [mine, latest, scoped]);
  const [take, setTake] = useState(() => presetFor(pair, first));
  const [seen, setSeen] = useState(pair);
  const pick = (m: MergeMode) => { setMode(m); setBase(isNewBase(m) ? 'latest' : 'mine'); setLikeMine(isLikeMine(m)); setFull(m === 'orderadd'); setTake(presetFor(pair, m)); };
  if (seen !== pair) { setSeen(pair); pick(first); setNames(sameKind); }
  // ما يمكن إضافته من الأصلي إلى ملف الشاشة، وسبب منع الباقي
  const plan = useMemo(() => (caps ? planAdd(mine, latest.db, caps, [...pair.diff.missing, ...pair.elsewhere]) : null), [caps, mine, latest, pair]);

  const devices = useMemo(() => [...followed.devices, ...allDevices(customDevices).filter((d) => !followed.devices.includes(d))], [customDevices, followed]);
  const device = pickDevice(devices, target, (original.source.binary ?? latest.source.binary));
  const baseFile = base === 'latest' ? latest : original;
  const fits = (f: OpenedFile) => acceptsBinary(device, f.source.binary);

  const result = useMemo(() => (tv ? null : mergePair(mine, latest.db, pair, take, {
    base, place, likeMine, flags, elsewhere: elsewhere && (!likeMine || full), mark: marking && mark.text ? (name) => addMark(name, mark, nameField(baseFile.source)) : undefined,
  })), [tv, mine, latest, pair, take, base, place, likeMine, full, flags, elsewhere, marking, mark, baseFile]);

  const rows: (ChannelRow | TpRow)[] = view === 'channels' ? pair.channels : pair.tps;
  const text = useMemo(() => { const a = tpTextOf(mine), b = tpTextOf(latest.db); return { a, b }; }, [mine, latest]);
  const side = (r: ChannelRow | TpRow, which: 'mine' | 'latest'): { main: string; sub: string; sid?: number; scrambled?: boolean } | null => {
    const x = r[which];
    if (!x) return null;
    return 'freq' in x ? { main: `${x.freq} ${x.pol}`, sub: `${x.sr}` } : { main: x.name.trim() || '(بلا اسم)', sub: which === 'mine' ? text.a(x.tpId) : text.b(x.tpId), sid: x.sid, scrambled: x.scrambled };
  };
  const count = (s: RowState) => rows.filter((r) => r.state === s).length;
  const states = (Object.keys(DOT) as RowState[]).filter((s) => LABEL[view][s]);
  const words = normName(q).split(' ').filter(Boolean);
  const list = rows.filter((r) => (filter === 'all' || (filter === 'diff' ? r.state !== 'same' : r.state === filter))
    && (!q.trim() || (words.length > 0 && words.every((w) => normName([side(r, 'mine'), side(r, 'latest')].map((x) => (x ? `${x.main} ${x.sub}` : '')).join(' ')).includes(w)))));
  // ملف الشاشة: القنوات الجديدة تبقى أو تُحذف، والناقصة تُضاف إن أمكن، والباقي يتبع الملف الجديد
  const pickable = (r: ChannelRow | TpRow) => r.state !== 'same' && (!plan || (view === 'channels' && (r.state === 'new' || (r.state === 'gone' && plan.donors.has((r.mine as { id: string }).id)))));
  const choices = list.filter(pickable);
  const allOn = choices.length > 0 && choices.every((r) => take.has(r.id));
  const toggle = (ids: string[], on: boolean) => { setTake(toggleRows(pair, take, ids, on)); setMode('custom'); };
  const show = (f: Filter) => { setFilter(f); setLimit(PAGE); };
  const meaning = (r: ChannelRow | TpRow) => (r.state === 'new' || r.state === 'gone' ? 'يوجد في المدمج' : r.state === 'moved' ? 'خذ التردد الجديد' : view === 'tps' ? 'خذ الترميز الجديد' : 'خذ الاسم الجديد');

  const adding = useMemo(() => new Map([...(plan?.donors ?? [])].filter(([id]) => take.has(`m${id}`))), [plan, take]);
  const stuck = [...(plan?.blocked ?? [])];
  const mineOf = new Map(mine.channels.map((x) => [x.id, x]));
  const editedSince = !!source!.merged && past.length > 0 && past.at(-1)?.source !== original.source && !past.at(-1)?.label.startsWith('دمج');
  // هوية الاختيارات الحالية: تتغير بأي تعديل، فيُعرف هل المدمج الحالي مطابق لها
  const choice = useMemo(() => ({}), [pair, take, base, place, likeMine, full, names, flags, elsewhere, marking, mark]); // eslint-disable-line react-hooks/exhaustive-deps
  const [applied, setApplied] = useState<{ choice: object; at: string } | null>(null);
  const report = useRef<HTMLDivElement>(null);
  useEffect(() => { if (applied) report.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [applied]);
  const merge = () => {
    setApplied({ choice, at: new Date().toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', second: '2-digit' }) });
    if (caps) {
      const keep = new Set(pair.channels.filter((r) => r.state === 'new' && take.has(r.id)).map((r) => r.latest!.id));
      const r = transferOrder(mine, latest.db, { keepNew: keep, place, rename: caps.rename && names, favs: caps.favs, flags, add: adding, mark: marking && caps.rename ? (name) => addMark(name, mark, nameField(latest.source)) : undefined });
      // الشاشة تتعرف على ملفها باسمه، فيبقى اسم الجديد
      commit('نقل ترتيب الأصلي إلى الجديد', { ...r.db, channels: markStates(r.db.channels, pair, mine, latest.db, (x) => x.latest?.id ?? r.added.get(x.mine!.id)) }, { source: { ...latest.source, merged: { original, latest: latest.source.name } }, baseline: latest.db });
      select(new Set());
      return;
    }
    commit(`دمج ${latest.source.name}`, result!.db, {
      source: { ...baseFile.source, name: `${describeFile(result!.db, { device: fileNamesOf(device)[0], stamp: fileStamp() })}.bin`, synthetic: original.source.synthetic || latest.source.synthetic, merged: { original, latest: latest.source.name } },
      baseline: baseFile.db,
    });
    // الألوان تميّز الجديدة؛ تحديدها تلقائيًا يعرّضها للحذف بضغطة Delete
    select(new Set());
  };
  const byFreq = comparableByFreq(mine) && comparableByFreq(latest.db);
  const done = !!source!.merged;
  const current = done && applied?.choice === choice && !editedSince;
  const c = result?.counts;
  const total = caps ? pair.diff.pairs.length + adding.size + pair.channels.filter((r) => r.state === 'new' && take.has(r.id)).length : result!.db.channels.length;

  return (
    <div className="space-y-4">
      <div className="grid items-center gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <FileBox title="الأصلي" note={fixed && 'يؤخذ منه الترتيب'} file={original} />
        <Button variant="ghost" size="sm" className="justify-self-center" onClick={() => openPair(latest, original, mode === 'order' || mode === 'orderadd' ? mode : undefined)}><ArrowLeftRight className="size-4" aria-hidden />تبديل</Button>
        <FileBox title="الجديد" note={fixed && 'يُكتب فيه الناتج'} file={latest}><span className="flex gap-1"><Button size="sm" onClick={() => input.current?.click()}>ملف آخر</Button><Button size="sm" variant="ghost" onClick={() => setLatest(null)}>إغلاق</Button></span></FileBox>
        <input ref={input} type="file" className="hidden" aria-label="ملف جديد آخر" accept={ACCEPTED} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await run(f.name, await readFile(f), { compare: true }); }} />
      </div>
      {error && <Notice tone="bad" title={<>تعذّر فتح <bdi>{error.name}</bdi></>}>{error.message}</Notice>}

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
          <div role="tablist" aria-label="نوع المقارنة" className="flex gap-1">{([['channels', 'القنوات', pair.channels], ['tps', 'الترددات', pair.tps]] as const).map(([v, l, x]) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => { setView(v); show('diff'); setQ(''); }} className={cx('min-h-9 rounded-md border px-3 font-medium', view === v ? 'border-petrol-ink bg-petrol-soft text-petrol-ink' : 'bg-surface hover:bg-petrol-soft')}>{l} <span className="text-[0.8125rem] tabular-nums">({num(x.filter((r) => r.state !== 'same').length)} فرق)</span></button>)}</div>
          <SearchInput className="w-56 max-sm:w-full sm:ms-auto" aria-label="بحث في المقارنة" placeholder="اسم أو تردد" value={q} onChange={(v) => { setQ(v); setLimit(PAGE); }} />
        </div>
        <div role="group" aria-label="تصفية الفروق" className="flex flex-wrap gap-1.5 px-4 pt-3">
          {([['diff', 'كل الفروق', rows.length - count('same')], ...states.map((s) => [s, LABEL[view][s], count(s)] as const), ['all', 'الكل', rows.length]] as [Filter, string, number][]).map(([f, l, n]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => show(f)} className={cx('inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] pointer-coarse:min-h-10', filter === f ? 'border-petrol-ink bg-petrol-soft font-medium' : 'bg-surface hover:bg-petrol-soft')}>
              {f in DOT && f !== 'same' && <span className={cx('size-2.5 rounded-full', DOT[f as RowState])} aria-hidden />}{l}<span className="font-semibold tabular-nums">{num(n)}</span></button>
          ))}
        </div>
        <p className="px-4 pt-3">تطابقت <b>{channelsText(pair.diff.pairs.length)}</b>: {([['بالتردد ورقم الخدمة SID', pair.diff.how.tp], ['بالاسم', pair.diff.how.name], ['ببيانات البث', pair.diff.how.service]] as const).filter(([, n]) => n > 0).map(([l, n]) => `${l} ${num(n)}`).join('، ') || 'لا شيء'}.</p>
        <p className="px-4 pt-2 text-[0.8125rem] text-muted">
          {!byFreq ? 'أحد الملفين لا يذكر الترددات، فالمطابقة بالاسم ثم ببيانات البث. ' : scoped ? `المقارنة على ${latest.db.satellites.filter((s) => scoped.has(s.id)).map((s) => s.name).join('، ') || 'قمر غير موجود في الجديد'}. ` : ''}
          {tv ? 'علامة الاختيار تعني أن القناة ستكون في الناتج. الناقصة بلا مربع اختيار لا يمكن إضافتها، والسبب بالأسفل.' : 'علامة الاختيار: الجديد أو الناقص يوجد في المدمج، والمتغير يأخذ قيمة الجديد.'}
        </p>
        <div className="mt-2 max-h-[34rem] overflow-auto border-t">
          <table className="w-full table-fixed border-collapse text-[0.8125rem] leading-5">
            <thead className="sticky top-0 z-10 bg-sunken"><tr>
              <th className="w-9 px-1 py-1 text-center"><input type="checkbox" className="size-4 align-middle accent-petrol-ink" aria-label="تحديد كل المعروض" disabled={!choices.length} checked={allOn} onChange={() => toggle(choices.map((r) => r.id), !allOn)} /></th>
              <th className="th px-2! py-1!">الأصلي</th><th className="th px-2! py-1!">الجديد</th><th className="th w-28 px-2! py-1! max-sm:hidden">الحالة</th>
            </tr></thead>
            <tbody>{list.slice(0, limit).map((r) => {
              const [a, b] = [side(r, 'mine'), side(r, 'latest')];
              const name = (a ?? b)!.main;
              const strong = (r.state === 'moved' || (r.state === 'changed' && view === 'tps')) && 'font-semibold text-ink!';
              // كل قناة في سطر واحد، والبيانات في أعمدة ثابتة العرض ليسهل تتبعها
              const cell = (x: ReturnType<typeof side>) => (
                <td className="px-2 py-0.5 max-sm:px-1">{x ? (
                  <span className="flex items-baseline gap-2 max-sm:gap-1" title={`${x.main}، ${x.sub}${x.sid ? `، SID ${x.sid}` : ''}${x.scrambled ? '، مشفرة' : ''}`}>
                    <span className={cx('min-w-0 flex-1 truncate', r.state === 'changed' && view === 'channels' && 'font-semibold')}>{view === 'tps' ? <Ltr mono={false}>{x.main}</Ltr> : <bdi>{x.main}</bdi>}</span>
                    {x.scrambled && <span className="shrink-0 text-[0.75rem] text-muted max-lg:hidden">مشفرة</span>}
                    <Ltr className={cx('w-[4.25rem] shrink-0 text-start whitespace-nowrap text-muted max-sm:w-auto max-sm:text-[0.6875rem]', strong)}>{x.sub}</Ltr>
                    {view === 'channels' && <Ltr className="w-11 shrink-0 text-start text-muted max-xl:hidden">{x.sid || '—'}</Ltr>}
                  </span>
                ) : <span className="text-muted">{view === 'channels' ? 'غير موجودة' : 'غير موجود'}</span>}</td>
              );
              return (
                <tr key={r.id} data-state={r.state} className={cx('border-b border-line', ROW_TINT[r.state])}>
                  <td className={cx('border-s-4 px-1 py-0.5 text-center', BAR[r.state])}>{pickable(r) && <input type="checkbox" className="size-4 align-middle accent-petrol-ink pointer-coarse:size-5" aria-label={`${meaning(r)}: ${name}`} title={meaning(r)} checked={take.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} />}</td>
                  {cell(a)}{cell(b)}
                  <td className="truncate px-2 py-0.5 text-[0.75rem] max-sm:hidden">{LABEL[view][r.state]}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {!list.length && <p className="px-4 py-8 text-center text-muted">{q ? 'لا نتائج لهذا البحث.' : filter === 'diff' ? 'لا فروق بين الملفين.' : 'لا شيء هنا.'}</p>}
          {list.length > limit && <div className="p-3 text-center"><Button size="sm" onClick={() => setLimit(limit + PAGE)}>عرض المزيد ({num(list.length - limit)})</Button></div>}
        </div>
      </Card>

      <Card title="طريقة الدمج">
        <div className="space-y-4">
          {fixed && <p>الناتج يُكتب في نسخة من <bdi className="font-medium wrap-anywhere">{latest.source.name}</bdi>. لكتابته في الملف الآخر اضغط «تبديل» بالأعلى.</p>}
          <div role="radiogroup" aria-label="طريقة الدمج" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{MODES.filter((m) => !fixed || isLikeMine(m.id)).map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => pick(m.id)} className={cx('rounded-lg border p-3 text-start', mode === m.id ? 'border-petrol-ink bg-petrol-soft' : 'bg-surface hover:bg-petrol-soft/50')}><span className="block font-semibold">{m.label}</span><span className="block text-[0.8125rem] text-muted">{m.help}</span></button>
          ))}</div>
          {!tv && mode === 'custom' && <Notice tone="petrol">اختيارك اليدوي من الجدول، {likeMine ? 'والترتيب من الأصلي' : `والترتيب والمفضلات من ${base === 'mine' ? 'الأصلي' : 'الجديد'}`}. اختيار أي طريقة أعلاه يلغيه.</Notice>}
          {tv && (caps!.add
            ? <Notice tone="petrol" title={`يمكن إضافة ${channelsText(plan!.donors.size)} من الأصلي، والمختار الآن ${num(adding.size)}`}>تُنسخ كل قناة من قناة على التردد نفسه داخل ملف الشاشة. الميزة جديدة ولم تُجرَّب على شاشة فعلية، فابدأ بقناة أو اثنتين.</Notice>
            : <Notice tone="warn" title="هذه الصيغة تقبل الترتيب فقط">ملف <bdi>{latest.source.tv!.label}</bdi> لا يقبل إضافة قنوات. ابحث عن القنوات الناقصة من الشاشة، ثم صدّر ملفها من جديد.</Notice>)}
          {caps?.add && stuck.length > 0 && <details><summary className="min-h-8 text-petrol-ink">قنوات لا يمكن إضافتها ({num(stuck.length)})</summary>
            <p className="mt-1 text-muted">ابحث عنها من الشاشة على تردداتها، ثم صدّر ملفها من جديد.</p>
            {(Object.keys(ADD_BLOCK) as AddBlock[]).map((why) => ({ why, list: stuck.filter(([, w]) => w === why) })).filter((x) => x.list.length).map(({ why, list: l }) => (
              <div key={why} className="mt-2"><p className="font-medium">{ADD_BLOCK[why]} ({num(l.length)})</p><ul className="max-h-48 overflow-auto text-[0.8125rem]">{l.slice(0, 300).map(([id]) => <li key={id} className="flex gap-2"><bdi className="min-w-0 truncate">{mineOf.get(id)?.name}</bdi><Ltr className="text-muted">{text.a(mineOf.get(id)?.tpId)}</Ltr></li>)}</ul></div>
            ))}</details>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Field label={likeMine ? 'مكان القنوات غير الموجودة في الأصلي' : 'مكان القنوات المضافة'}><select className="field" value={place} onChange={(e) => setPlace(e.target.value as 'end' | 'category')}><option value="end">في نهاية القائمة</option><option value="category">بجوار قنوات فئتها</option></select></Field>
            {!tv && <Field label="الجهاز المستهدف"><select className="field" value={device.id} onChange={(e) => setTarget(e.target.value)}>{devices.map((d) => <option key={d.id} value={d.id}>{deviceLabel(d)}</option>)}</select></Field>}
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {(!caps || caps.rename) && <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={marking} onChange={(e) => setMarking(e.target.checked)} />تمييز القنوات الجديدة برمز {marking && <bdi className="font-semibold">{mark.text}</bdi>}</label>}
            {caps?.rename && <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={names} onChange={(e) => setNames(e.target.checked)} />استخدام أسماء القنوات من الأصلي</label>}
            {likeMine && <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={flags} onChange={(e) => setFlags(e.target.checked)} />نقل المفضلة والقفل والتخطي من الأصلي</label>}
            {!tv && base === 'latest' && (!likeMine || full) && pair.elsewhere.length > 0 && <label className="flex min-h-9 items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={elsewhere} onChange={(e) => setElsewhere(e.target.checked)} />إضافة قنوات الأصلي على الأقمار الأخرى ({num(pair.elsewhere.length)})</label>}
          </div>
          {marking && <MarkPicker mark={mark} onChange={setMark} names={pair.channels.filter((r) => r.state === 'new' && take.has(r.id)).map((r) => r.latest!.name)} />}
          {!tv && !fits(baseFile) && <Notice tone="warn">{fits(base === 'mine' ? latest : original) ? `صيغة ${device.model} تطابق الملف ${base === 'mine' ? 'الجديد' : 'الأصلي'}، وسيُكتب المدمج بها عند التصدير.` : `صيغة الملفين لا تطابق ${device.model}. سيطلب التصدير ملف قنوات مستخرجًا من هذا الجهاز ليُكتب المدمج بصيغته.`}</Notice>}
          {editedSince && <Notice tone="warn">عدّلت الملف المدمج بعد الدمج. الدمج من جديد يبدأ من الأصلي، ويمكنك التراجع عنه.</Notice>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-4">
            {current
              ? <Button disabled className="border-good! text-good! opacity-100!"><Check className="size-4" aria-hidden />تم الدمج</Button>
              : <Button variant="primary" disabled={!total || (marking && !mark.text)} onClick={merge}>{fixed && !done ? 'إنشاء الملف بترتيب الأصلي' : done ? 'دمج من جديد' : 'إنشاء الملف المدمج'}</Button>}
            <p aria-live="polite">الناتج: <b className="tabular-nums">{channelsText(total)}</b>{c && likeMine && <span className="text-muted">، منها {num(new Set(pair.diff.pairs.map((p) => p.mine.id)).size)} بترتيب الأصلي</span>}{c && !likeMine && <span className="text-muted">، أُضيف {num(c.added)}، حُذف {num(c.removed)}، تغيّر تردد {num(c.retuned)}{c.renamed > 0 && `، تغيّر اسم ${num(c.renamed)}`}</span>}</p>
          </div>
          {done && <div ref={report} role="status" key={applied?.at} className="scroll-mb-4 motion-safe:animate-[pop_.35s_ease-out]"><Notice tone="good" title={current ? `تم الدمج الساعة ${applied!.at}` : 'الملف المدمج الحالي'}>
            <p className="font-medium wrap-anywhere"><bdi>{source!.name}</bdi></p>
            <p>{channelsText(db!.channels.length)}، {num(db!.transponders.length)} تردد. {current ? 'الخطوة التالية: صدّره للجهاز، أو راجع قنواته أولًا.' : 'غيّرت الاختيارات بعده؟ اضغط «دمج من جديد» لتطبيقها.'}</p>
            <div className="mt-2 flex flex-wrap gap-2"><a href="#export" className="inline-flex min-h-10 items-center rounded-md bg-coral-fill px-4 font-medium text-white hover:brightness-110">تصدير المدمج</a><Button onClick={() => setTab('channels')}>فتحه في محرر القنوات بالألوان</Button></div>
            <p className="mt-2 text-[0.8125rem] text-muted">الأصلي والجديد لم يتغيرا.</p>
          </Notice></div>}
        </div>
      </Card>
    </div>
  );
}
