import { deviceLabel } from '../../profiles/pick';
import { useMemo, useRef, useState } from 'react';
import { ExternalLink, FolderOpen, GitCompareArrows, Search } from 'lucide-react';
import { ACCEPTED } from '../../core/formats/import';
import { normName } from '../../core/ops/classify';
import { itemDate } from '../../core/updates';
import { followMatch, matchesDevice, type Match } from '../../core/follow';
import { allDevices, useApp, useFollowed } from '../../store/app';
import { useFiles, type LocalFile } from '../../store/files';
import { useStudio } from '../../store/studio';
import { Badge, Button, Card, Empty, Field, Ltr, Modal, Notice, PageHead } from '../components/ui';
import { FollowBar } from '../components/Follow';
import { useOpenFile } from '../useOpenFile';
import { fmtDate, fmtDateTime, kb, num, readFile } from '../util';

interface Entry { id: string; title: string; text: string; tv: boolean; group?: string; chipset?: string; url: string; sourceId: string; sourceName: string; date?: string; dateKind: string; size?: number; renewed: boolean; folder?: string }

const GROUP: Record<string, string> = {
  'sunplus-hd': 'Sunplus HD', 'gx-hd': 'GX HD', 'gx-sd': 'GX SD', 'ali-hd': 'Ali HD', 'ali-sd': 'Ali SD', 'montage-hd': 'Montage HD', 'novatek-hd': 'Novatek HD', 'other-hd': 'معالجات HD أخرى', 'other-sd': 'معالجات SD أخرى',
};
const PAGE = 60;

/** هل يستطيع المحرر فتح هذه العائلة؟ معلومة تسبق التنزيل، والحكم النهائي عند قراءة الملف. */
const supported = (e: Entry) => (e.tv ? /samsung|سامسو|\blg\b|ال ?جي|sony|سوني|toshiba|توشيبا|hisense|هايسنس|tornado|تورنيدو|unionaire|يونيون|nikai|نيكاي|\btcl\b/i.test(e.text) : e.group === 'sunplus-hd' || (!e.group && /1506|1507|1512|2507|2517|hsp|sun ?plus|صن ?بل|daky|داك|فانيلا|vanilla/i.test(e.text)));

export function Files() {
  const { updates, library, updatesError, devices: custom, showAll } = useApp();
  const followed = useFollowed();
  const devices = useMemo(() => (showAll ? allDevices(custom) : followed.devices), [custom, showAll, followed]);
  const { files } = useFiles();
  const [q, setQ] = useState('');
  const [device, setDevice] = useState('');
  const [group, setGroup] = useState('');
  const [source, setSource] = useState('');
  const [sort, setSort] = useState<'date' | 'name'>('date');
  const [limit, setLimit] = useState(PAGE);
  const [active, setActive] = useState<Entry | null>(null);

  const every = useMemo<Entry[]>(() => [
    ...(updates?.items ?? []).filter((i) => i.kind === 'channels' || i.kind === 'tv').map((i): Entry => ({
      id: i.id, title: i.title, text: [i.title, i.brand, i.model, i.chipset, i.folder].filter(Boolean).join(' '), tv: i.kind === 'tv', chipset: i.chipset, url: i.url, sourceId: i.sourceId, sourceName: i.sourceName, date: itemDate(i), dateKind: i.publishedAt ? 'نُشر' : 'رُصد', size: i.size, renewed: false, folder: i.folder,
    })),
    ...(library?.items ?? []).map((i): Entry => ({ id: i.id, title: i.title, text: `${i.title} ${i.aliases} ${GROUP[i.group] ?? ''}`, tv: i.group === 'tv', group: i.group, url: i.url, sourceId: i.sourceId, sourceName: i.sourceName, date: i.updatedAt, dateKind: 'جُدّد', renewed: true })),
  ], [updates, library]);
  const match = useMemo(() => new Map(every.map((e): [string, Match | null] => [e.id, followMatch(followed, { ...e, channels: true })])), [every, followed]);
  const all = useMemo(() => (showAll ? every : every.filter((e) => match.get(e.id))), [every, match, showAll]);
  const sources = useMemo(() => [...new Map(all.map((e) => [e.sourceId, e.sourceName]))], [all]);
  const local = useMemo(() => { const m = new Map<string, LocalFile>(); for (const f of files) if (f.itemId && !m.has(f.itemId)) m.set(f.itemId, f); return m; }, [files]);

  const rows = useMemo(() => {
    const words = normName(q).split(' ').filter(Boolean);
    const d = devices.find((x) => x.id === device);
    return all.filter((e) => {
      if (words.length && !words.every((w) => normName(e.text).includes(w))) return false;
      if (d && (e.tv || !matchesDevice(d, e.text, true))) return false;
      if (group === 'tv' ? !e.tv : group === 'open' ? !supported(e) : group === 'mine' ? !local.has(e.id) : group && e.group !== group) return false;
      return !source || e.sourceId === source;
    }).sort((a, b) => (d ? Number(matchesDevice(d, a.text, true) === 'near') - Number(matchesDevice(d, b.text, true) === 'near') : 0) || (sort === 'name' ? a.title.localeCompare(b.title, 'ar') : (b.date ?? '').slice(0, 10).localeCompare((a.date ?? '').slice(0, 10)) || Number(a.renewed) - Number(b.renewed) || Number(supported(b)) - Number(supported(a))));
  }, [all, q, device, group, source, sort, devices, local]);
  const picked = devices.find((x) => x.id === device);
  const near = (e: Entry) => (picked ? matchesDevice(picked, e.text, true) === 'near' : !showAll && match.get(e.id) === 'near');
  const change = <T,>(f: (v: T) => void) => (v: T) => { f(v); setLimit(PAGE); };

  return (
    <div className="space-y-5">
      <PageHead title="ملفات القنوات">ملفات القنوات المرصودة لريسيفراتك وشاشاتك، بمصدرها وتاريخها. اختر ملفًا، نزّله من مصدره، ثم افتحه هنا للتعديل أو قارنه بملفك.{library?.generatedAt && ` آخر تحديث للقائمة ${fmtDateTime(library.generatedAt)}.`}</PageHead>
      {updatesError && <Notice tone="warn" title="تعذّر تحميل القائمة">{updatesError}</Notice>}
      <FollowBar />
      <Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <div className="col-span-2 md:col-span-3 xl:col-span-1"><Field label="بحث باسم الجهاز"><span className="relative block"><Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden /><input className="field ps-8!" value={q} onChange={(e) => change(setQ)(e.target.value)} placeholder="مثل: ترومان أو HSP V2" /></span></Field></div>
          <Field label="الريسيفر"><select className="field" value={device} onChange={(e) => change(setDevice)(e.target.value)}><option value="">الكل</option>{devices.map((d) => <option key={d.id} value={d.id}>{deviceLabel(d)}</option>)}</select></Field>
          <Field label="النوع"><select className="field" value={group} onChange={(e) => change(setGroup)(e.target.value)}><option value="">الكل</option><option value="open">متوقع فتحها في المحرر</option><option value="tv">شاشات</option><option value="mine">نزّلتها من قبل</option><optgroup label="المعالج">{Object.entries(GROUP).filter(([k]) => all.some((e) => e.group === k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup></select></Field>
          <Field label="المصدر"><select className="field" value={source} onChange={(e) => change(setSource)(e.target.value)}><option value="">كل المصادر</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="الترتيب"><select className="field" value={sort} onChange={(e) => setSort(e.target.value as 'date' | 'name')}><option value="date">الأحدث أولًا</option><option value="name">بالاسم</option></select></Field>
        </div>
      </Card>
      <Card title={`الملفات (${num(rows.length)})`} pad={false}>
        {rows.length ? (
          <ul className="divide-y">
            {rows.slice(0, limit).map((e) => (
              <li key={e.id} className="grid items-center gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_15rem_auto]">
                <div className="min-w-0">
                  <p className="font-semibold break-words"><bdi>{e.title}</bdi></p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">{e.tv ? <Badge tone="petrol">شاشة</Badge> : e.group && <Badge>{GROUP[e.group] ?? e.group}</Badge>}{supported(e) ? <Badge tone="good">متوقع فتحه في المحرر</Badge> : <Badge>للتحميل على الجهاز فقط</Badge>}{near(e) && <Badge tone="warn">موديل أو معالج قريب، طابقه قبل التحميل</Badge>}{local.has(e.id) && <Badge tone="petrol">عندك نسخة</Badge>}{e.folder && <span className="text-[0.8125rem] text-muted"><bdi>{e.folder}</bdi></span>}</div>
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-[0.8125rem]">
                  <dt className="text-muted">{e.dateKind}</dt><dd className="font-medium">{fmtDate(e.date)}</dd>
                  <dt className="text-muted">المصدر</dt><dd><a href={e.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">{e.sourceName}</a></dd>
                  {e.size && <><dt className="text-muted">الحجم</dt><dd><Ltr>{kb(e.size)}</Ltr></dd></>}
                </dl>
                <Button className="justify-self-start" onClick={() => setActive(e)}>اختيار الملف</Button>
              </li>
            ))}
          </ul>
        ) : <Empty title={!showAll && !all.length ? 'لم يُرصد ملف قنوات لأجهزتك بعد' : 'لا ملفات مطابقة'}>{!showAll && !all.length ? 'يبحث الفحص اليومي عنها. يمكنك عرض كل الأجهزة من الشريط أعلاه.' : 'غيّر البحث أو الفلاتر.'}</Empty>}
        {rows.length > limit && <div className="border-t p-3 text-center"><Button onClick={() => setLimit(limit + PAGE)}>عرض المزيد ({num(rows.length - limit)})</Button></div>}
      </Card>
      {active && <Pick e={active} local={local.get(active.id)} onClose={() => setActive(null)} />}
    </div>
  );
}

function Pick({ e, local, onClose }: { e: Entry; local?: LocalFile; onClose: () => void }) {
  const { db, source, past } = useStudio();
  const { read } = useFiles();
  const { run, error } = useOpenFile();
  const input = useRef<HTMLInputElement>(null);
  const [got, setGot] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [lost, setLost] = useState(false);
  const file = async () => { if (got) return got; const b = local && await read(local.id); if (b) return { name: local.name, bytes: b }; setLost(true); return null; };
  const go = async (compare: boolean) => { const f = await file(); if (f && await run(f.name, f.bytes, { itemId: e.id, compare })) { onClose(); location.hash = 'studio'; } };
  const ready = !!got || (!!local && !lost);
  return (
    <Modal title="اختيار ملف قنوات" onClose={onClose}>
      <p className="text-lg font-semibold break-words"><bdi>{e.title}</bdi></p>
      <p className="text-muted">{e.sourceName}، {e.dateKind} {fmtDate(e.date)}</p>
      {!supported(e) && <div className="mt-3"><Notice tone="warn">صيغة هذه العائلة غير مدعومة في المحرر غالبًا. يمكنك تنزيل الملف وتحميله على الجهاز كما هو.</Notice></div>}
      <ol className="mt-5 space-y-5">
        <li><p className="mb-1 font-semibold">1. نزّل الملف من مصدره</p><p className="mb-2 text-muted">قد يطلب الموقع تسجيل الدخول. إن كان الملف <Ltr>.rar</Ltr> ففك ضغطه أولًا.</p>
          <a href={e.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-10 items-center gap-1.5 rounded-md border px-4 font-medium hover:bg-petrol-soft"><ExternalLink className="size-4" aria-hidden />فتح صفحة التنزيل</a></li>
        <li><p className="mb-1 font-semibold">2. اختر الملف الذي نزّلته</p>
          <div className="flex flex-wrap items-center gap-3"><Button onClick={() => input.current?.click()}>اختيار من جهازي</Button><input ref={input} type="file" accept={ACCEPTED} className="hidden" onChange={async (ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) setGot({ name: f.name, bytes: await readFile(f) }); }} />
            {ready && <span className="min-w-0 text-muted"><Ltr className="break-all">{got?.name ?? local!.name}</Ltr>{!got && `، نسخة فتحتها ${fmtDate(local!.savedAt)}`}</span>}{lost && !got && <span className="text-bad">لم تعد النسخة محفوظة. اختر الملف من جهازك.</span>}</div></li>
        <li><p className="mb-2 font-semibold">3. ماذا تريد أن تفعل به؟</p>
          <div className="flex flex-wrap gap-2">
            <Button variant={db ? 'default' : 'primary'} disabled={!ready} onClick={() => void go(false)}><FolderOpen className="size-4" aria-hidden />فتحه في المحرر</Button>
            <Button variant={db ? 'primary' : 'default'} disabled={!ready || !db} onClick={() => void go(true)}><GitCompareArrows className="size-4" aria-hidden />مقارنته بملفي</Button>
          </div>
          <p className="mt-2 text-muted">{db ? <>ملفك المفتوح: <Ltr className="break-all">{source?.name}</Ltr>.{past.length > 0 && ' الفتح في المحرر يستبدله هو وتعديلاته.'}</> : 'للمقارنة: افتح ملفك المرتب من «محرر القنوات» أولًا.'}</p></li>
      </ol>
      {error && <div className="mt-4"><Notice tone="bad" title={<>تعذّر فتح <bdi>{error.name}</bdi></>}>{error.message}</Notice></div>}
    </Modal>
  );
}
