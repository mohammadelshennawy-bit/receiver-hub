import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { ACCEPTED, openFile, type ImportResult } from '../../core/formats/import';
import { applyMerge, comparableByFreq, diffDbs, type Diff } from '../../core/ops/merge';
import { addMark } from '../../core/ops/mark';
import { commonOf, satsInScope } from '../../core/ops/satellites';
import { transferOrder } from '../../core/ops/transfer';
import { normName } from '../../core/ops/classify';
import { indexDb } from '../../core/schema';
import { demoNewerFile } from '../../data/demo';
import { allBinaries, useApp } from '../../store/app';
import { useFiles } from '../../store/files';
import { useStudio } from '../../store/studio';
import { MarkPicker, nameField, useMark } from './MarkPicker';
import { Button, Card, Field, Ltr, Notice, cx } from './ui';
import { channelsText, fmtDate, num, readFile } from '../util';

type Cat = 'newTps' | 'newCh' | 'moved' | 'goneTps' | 'goneCh';
const CATS: { id: Cat; label: string; gone?: boolean; help: string; empty: string }[] = [
  { id: 'newTps', label: 'ترددات جديدة', help: 'موجودة في الملف الأحدث وليست في ملفك. المحدد يُضاف حتى لو لم تختر قنواته.', empty: 'لا ترددات جديدة.' },
  { id: 'newCh', label: 'قنوات جديدة', help: 'موجودة في الملف الأحدث وليست في ملفك. المحدد يُضاف إلى ملفك.', empty: 'لا قنوات جديدة.' },
  { id: 'moved', label: 'تغيّر ترددها', help: 'القناة نفسها على تردد آخر. تبقى في مكانها بنفس الاسم والمفضلة، ويتغير التردد فقط.', empty: 'لم تنتقل أي قناة.' },
  { id: 'goneTps', label: 'ترددات اختفت', gone: true, help: 'في ملفك وغير موجودة في الأحدث، فالمقترح حذفها. حذف التردد يحذف قنواته التي لم تنتقل. لا شيء محدد مسبقًا، فقد يكون الملف الآخر ناقصًا.', empty: 'كل تردداتك موجودة في الملف الأحدث.' },
  { id: 'goneCh', label: 'قنوات اختفت', gone: true, help: 'في ملفك وغير موجودة في الأحدث. حدد ما تريد حذفه.', empty: 'كل قنواتك موجودة في الملف الأحدث.' },
];
type Sel = Record<Cat, Set<string>>;
interface Row { id: string; main: string; side: string; note?: string }
const MAX = 400;
const ids = (r: Row[]) => new Set(r.map((x) => x.id));
const NONE: Sel = { newTps: new Set(), newCh: new Set(), moved: new Set(), goneTps: new Set(), goneCh: new Set() };

export function MergeTab() {
  const { db: maybe, commit, source, compare, setCompare, open, select, setTab, satScope } = useStudio();
  const db = maybe!;
  const custom = useApp((s) => s.binaries);
  const { files, read, add } = useFiles();
  const [latest, setLatest] = useState<(ImportResult & { name: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mark, setMark] = useMark();
  const [marking, setMarking] = useState(false);
  const [cat, setCat] = useState<Cat>('newTps');
  const [q, setQ] = useState('');
  const [place, setPlace] = useState<'end' | 'category'>('end');
  const [done, setDone] = useState<{ text: string; added: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const tvMode = !!source?.tv;

  const load = async (name: string, bytes: Uint8Array, keep = true) => {
    try {
      const r = await openFile(name, bytes, allBinaries(custom), source?.encoding);
      if (tvMode && r.tv && r.tv.format !== source.tv!.format) throw new Error(`ملفك ${source.tv!.label}، والملف الأحدث ${r.tv.label}. اختر ملفًا من الشاشة نفسها.`);
      if (keep) void add({ name: r.name, label: r.formatLabel, channels: r.db.channels.length, tv: !!r.tv }, bytes);
      setLatest(r); setDone(null); setError(null); setQ('');
    } catch (e) { setError((e as Error).message); }
  };
  const loading = useRef(load);
  loading.current = load;
  useEffect(() => { if (compare) { void loading.current(compare.name, compare.bytes, false); setCompare(null); } }, [compare, setCompare]);

  // «تلقائي» يعني نايل سات فقط إذا كان في الملفين معًا
  const scoped = useMemo(() => {
    if (!latest) return null;
    const nile = (x: typeof db) => x.satellites.some((s) => commonOf(s)?.id === 'nilesat');
    return satsInScope(latest.db, satScope === 'auto' ? (nile(db) && nile(latest.db) ? 'nilesat' : 'all') : satScope);
  }, [db, latest, satScope]);
  // ملف الشاشة الأحدث يُنقل إليه الترتيب كاملًا، فلا يُقصر على قمر
  const diff = useMemo<Diff | null>(() => (latest ? diffDbs(db, latest.db, tvMode ? null : scoped) : null), [db, latest, scoped, tvMode]);
  const rows = useMemo<Record<Cat, Row[]> | null>(() => {
    if (!latest || !diff) return null;
    const li = indexDb(latest.db), mi = indexDb(db);
    const text = (ix: typeof li, id: string | null) => { const t = id ? ix.tp.get(id) : undefined; return t ? `${t.freq} ${t.pol}` : ''; };
    const count = (list: { tpId: string | null }[]) => { const m = new Map<string, number>(); for (const c of list) if (c.tpId) m.set(c.tpId, (m.get(c.tpId) ?? 0) + 1); return m; };
    const lc = count(latest.db.channels), mc = count(db.channels);
    return {
      newTps: diff.newTransponders.map((t) => ({ id: t.id, main: li.sat.get(t.satId)?.name ?? '', side: `${t.freq} ${t.pol} ${t.sr}`, note: channelsText(lc.get(t.id) ?? 0) })),
      newCh: diff.newChannels.map((c) => ({ id: c.id, main: c.name, side: text(li, c.tpId), note: c.scrambled ? 'مشفرة' : undefined })),
      moved: diff.moved.map((m) => ({ id: m.mine.id, main: m.mine.name, side: `${m.from.freq} ${m.from.pol} → ${m.to.freq} ${m.to.pol}` })),
      goneTps: diff.goneTransponders.map((t) => ({ id: t.id, main: mi.sat.get(t.satId)?.name ?? '', side: `${t.freq} ${t.pol} ${t.sr}`, note: mc.get(t.id) ? channelsText(mc.get(t.id)!) : 'فارغ' })),
      goneCh: diff.missing.map((c) => ({ id: c.id, main: c.name, side: text(mi, c.tpId) })),
    };
  }, [db, latest, diff]);

  // الاختيار الابتدائي: كل جديد محدد، ولا شيء من الحذف
  const [sel, setSel] = useState<Sel>(NONE);
  const [seen, setSeen] = useState(rows);
  if (rows !== seen) { setSeen(rows); setSel(rows ? { newTps: ids(rows.newTps), newCh: ids(rows.newCh), moved: ids(rows.moved), goneTps: new Set(), goneCh: new Set() } : NONE); }

  const apply = () => {
    if (!latest || !diff || !rows) return;
    if (tvMode) {
      const caps = latest.tv!.caps;
      const tag = marking && caps.rename ? (name: string) => addMark(name, mark, nameField(source)) : undefined;
      const r = transferOrder(db, latest.db, { keepNew: sel.newCh, place, rename: caps.rename, favs: caps.favs, mark: tag });
      open(latest.name, latest);
      commit('ترتيب قائمتي على الملف الأحدث', r.db);
      select(r.newIds);
      setTab('channels', r.newIds.size > 0);
      return;
    }
    const r = applyMerge(db, latest.db, diff, { channelIds: sel.newCh, transponderIds: sel.newTps, movedIds: sel.moved, removeChannelIds: sel.goneCh, removeTpIds: sel.goneTps, place, rename: marking ? (name) => addMark(name, mark, nameField(source)) : undefined });
    commit(`دمج ${latest.name}`, r.db);
    select(r.addedIds);
    const removed = db.channels.length + r.addedIds.size - r.db.channels.length;
    const parts = [r.addedIds.size && `أُضيف ${channelsText(r.addedIds.size)}`, sel.newTps.size && `${num(sel.newTps.size)} تردد جديد`, sel.moved.size && `نُقل ${channelsText(sel.moved.size)} إلى ترددها الجديد`, sel.goneTps.size && `حُذف ${num(sel.goneTps.size)} تردد`, removed && `حُذف ${channelsText(removed)}`].filter(Boolean);
    setDone({ text: `${parts.join('، ')}. ترتيب باقي قنواتك ومفضلاتك كما هو.`, added: r.addedIds.size });
  };

  const picker = (
    <div className="flex flex-wrap gap-2">
      <Button variant={latest ? 'default' : 'primary'} onClick={() => input.current?.click()}>{latest ? 'ملف آخر' : 'اختيار الملف الأحدث'}</Button>
      <input ref={input} type="file" className="hidden" accept={ACCEPTED} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await load(f.name, await readFile(f)); }} />
      {source?.synthetic && !latest && <Button onClick={() => void load('DEMO_newer_nilesat.bin', demoNewerFile(), false)}>تجربة بملف أحدث نموذجي</Button>}
      {!latest && <a href="#files" className="inline-flex min-h-10 items-center rounded-md border px-4 font-medium hover:bg-petrol-soft">تصفح ملفات القنوات المتاحة</a>}
    </div>
  );
  if (!latest || !diff || !rows) {
    const usable = files.filter((f) => f.tv === tvMode && f.name !== source?.name).slice(0, 6);
    return (
      <Card title="قارن ملفك بملف أحدث">
        <p className="mb-4 max-w-[70ch] text-muted">{tvMode
          ? 'ابحث عن القنوات من الشاشة، ثم صدّر ملفها من جديد وافتحه هنا. يُنقل ترتيبك إليه، وتختار ما يبقى من القنوات الجديدة. ملف الشاشة لا يقبل إضافة قنوات من خارجه.'
          : 'تظهر الترددات والقنوات الجديدة، وما تغيّر، وما اختفى. تختار ما يُضاف إلى ملفك وما يُحذف منه.'}</p>
        {picker}
        {usable.length > 0 && <div className="mt-5"><p className="mb-1 font-medium">ملفات فتحتها من قبل</p><ul className="divide-y border-y">{usable.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0"><Ltr className="break-all">{f.name}</Ltr><span className="block text-[13px] text-muted">{channelsText(f.channels)}، فُتح {fmtDate(f.savedAt)}</span></span><Button size="sm" onClick={async () => { const b = await read(f.id); if (b) await load(f.name, b, false); else setError('لم يعد الملف محفوظًا في المتصفح. افتحه من جهازك.'); }}>قارن به</Button></li>)}</ul></div>}
        {error && <div className="mt-4"><Notice tone="bad" title="تعذّر فتح الملف">{error}</Notice></div>}
      </Card>
    );
  }

  const byFreq = comparableByFreq(db) && comparableByFreq(latest.db);
  const total = Object.values(rows).reduce((n, r) => n + r.length, 0);
  const picked = tvMode ? diff.pairs.length : Object.values(sel).reduce((n, s) => n + s.size, 0);
  const c = CATS.find((x) => x.id === cat)!;
  const words = normName(q).split(' ').filter(Boolean);
  const list = rows[cat].filter((r) => !q.trim() || (words.length > 0 && words.every((w) => normName(`${r.main} ${r.side}`).includes(w))));
  // في وضع الشاشة لا يُختار إلا من القنوات الجديدة؛ والباقي يتبع الملف الأحدث
  const pickable = !tvMode || cat === 'newCh';
  const on = list.filter((r) => sel[cat].has(r.id)).length;
  const change = (f: (s: Set<string>) => void) => { const s = new Set(sel[cat]); f(s); setSel({ ...sel, [cat]: s }); };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0"><p className="text-muted">الملف الأحدث</p><p className="font-semibold break-all"><Ltr>{latest.name}</Ltr></p><p className="text-muted">{channelsText(diff.same)} متطابقة في الملفين{!tvMode && scoped && `، على ${latest.db.satellites.filter((s) => scoped.has(s.id)).map((s) => s.name).join('، ') || 'قمر غير موجود في الملف الأحدث'}`}{!byFreq && '. المقارنة بالاسم فقط، لأن أحد الملفين لا يذكر الترددات'}</p></div>
          <div className="flex flex-wrap items-end gap-2">
            {picker}
          </div>
        </div>
      </Card>
      {error && <Notice tone="bad" title="تعذّر فتح الملف">{error}</Notice>}
      {done && <Notice tone="good" title="تم تعديل ملفك"><p>{done.text}</p><div className="mt-2 flex flex-wrap gap-2">{done.added > 0 && <Button size="sm" onClick={() => setTab('channels', true)}>عرض القنوات المضافة وترتيبها</Button>}<a href="#export" className="inline-flex min-h-8 items-center rounded-md border bg-surface px-2.5 text-[13px] font-medium hover:bg-petrol-soft">تصدير الملف</a></div></Notice>}
      {!total && !done && <Notice tone="good">لا فروق بين الملفين.</Notice>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" role="tablist" aria-label="أنواع الفروق">
        {CATS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={cat === x.id} onClick={() => { setCat(x.id); setQ(''); }}
            className={cx('rounded-lg border p-3 text-start', cat === x.id ? 'border-petrol-ink bg-petrol-soft' : 'bg-surface hover:bg-petrol-soft/50')}>
            <span className={cx('block text-2xl leading-tight font-semibold tabular-nums', !rows[x.id].length ? 'text-muted' : x.gone && 'text-bad')}>{num(rows[x.id].length)}</span>
            <span className="block font-medium">{x.label}</span>
            {!tvMode && <span className="block text-[13px] text-muted">{x.gone ? 'للحذف' : 'محدد'}: {num(sel[x.id].size)}</span>}
          </button>
        ))}
      </div>

      <Card title={`${c.label} (${num(rows[cat].length)})`} pad={false} action={pickable && rows[cat].length > 0 && (
        <Button size="sm" onClick={() => change((s) => list.forEach((r) => (on === list.length ? s.delete(r.id) : s.add(r.id))))}>{on === list.length ? 'إلغاء تحديد الكل' : c.gone ? 'تحديد الكل للحذف' : 'تحديد الكل'}</Button>
      )}>
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3">
          <p className="min-w-0 flex-1 basis-72 text-muted">{tvMode && c.gone ? 'في ملفك القديم وغير موجودة في الملف الأحدث، فلن تظهر في الناتج.' : tvMode && cat === 'moved' ? 'تأخذ ترددها من الملف الأحدث وتبقى في ترتيبك.' : tvMode && cat === 'newTps' ? 'أضافتها الشاشة عند البحث، وتبقى كما هي.' : c.help}</p>
          {rows[cat].length > 12 && <span className="relative block w-56 max-sm:w-full"><Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden /><input aria-label={`بحث في ${c.label}`} className="field ps-8!" placeholder="اسم أو تردد" value={q} onChange={(e) => setQ(e.target.value)} /></span>}
        </div>
        <ul className="max-h-[26rem] overflow-auto p-2">
          {list.slice(0, MAX).map((r) => {
            const body = <><bdi className="min-w-0 flex-1 truncate">{r.main || '(بلا اسم)'}</bdi>{r.note && <span className="shrink-0 text-[13px] text-muted">{r.note}</span>}<Ltr className="shrink-0 text-muted">{r.side}</Ltr></>;
            return <li key={r.id}>{pickable
              ? <label className="flex min-h-9 items-center gap-2.5 rounded px-2 hover:bg-sunken pointer-coarse:min-h-11"><input type="checkbox" className="size-4 accent-petrol-ink" checked={sel[cat].has(r.id)} onChange={() => change((s) => { if (!s.delete(r.id)) s.add(r.id); })} />{body}</label>
              : <div className="flex min-h-9 items-center gap-2.5 px-2">{body}</div>}</li>;
          })}
          {list.length > MAX && <li className="px-2 py-1 text-muted">و{num(list.length - MAX)} أخرى يشملها «تحديد الكل».</li>}
          {!list.length && <li className="px-2 py-3 text-muted">{rows[cat].length ? 'لا نتائج لهذا البحث.' : c.empty}</li>}
        </ul>
      </Card>

      {marking && <Card title="رمز القنوات الجديدة"><MarkPicker mark={mark} onChange={setMark} names={diff.newChannels.filter((c) => sel.newCh.has(c.id)).map((c) => c.name)} /></Card>}

      <div className="sticky bottom-0 z-10 flex flex-wrap items-end gap-3 rounded-lg border bg-surface p-3 shadow-lg">
        <div className="min-w-0 flex-1 basis-52"><Field label="مكان القنوات الجديدة"><select className="field" value={place} onChange={(e) => setPlace(e.target.value as 'end' | 'category')}><option value="end">في نهاية القائمة</option><option value="category">بجوار قنوات فئتها</option></select></Field></div>
        {(!tvMode || latest.tv!.caps.rename) && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={marking} onChange={(e) => setMarking(e.target.checked)} />تمييز القنوات الجديدة برمز {marking && <bdi className="font-semibold">{mark.text}</bdi>}</label>}
        <Button variant="primary" disabled={!picked || (marking && !mark.text)} onClick={apply}>{tvMode ? `نقل ترتيبي إلى الملف الأحدث (${num(diff.pairs.length + sel.newCh.size)})` : `تطبيق على ملفي (${num(picked)})`}</Button>
      </div>
    </div>
  );
}
