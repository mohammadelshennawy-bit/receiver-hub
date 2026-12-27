import { deviceLabel } from '../../profiles/pick';
import { useEffect, useMemo, useState } from 'react';
import { followUpdate, itemText, matchesDevice, type Match } from '../../core/follow';
import { allDevices, useApp, useFollowed } from '../../store/app';
import { useFind } from '../../store/find';
import { FollowBar } from '../components/Follow';
import { NearName, SearchNote } from '../components/Search';
import { deviceOf, matchQuery, parseQuery, type Same } from '../../core/names';
import { COMPAT_LABEL, itemDate, KIND_LABEL, type Compat, type UpdateItem, type UpdateKind } from '../../core/updates';
import { Badge, Button, Card, Empty, Field, Ltr, Notice, PageHead, cx, type Tone, SearchInput } from '../components/ui';
import { fmtDate, fmtDateTime, kb, num } from '../util';

export const COMPAT_TONE: Record<Compat, Tone> = { verified: 'good', review: 'warn', 'flash-warning': 'bad' };
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
const SOFT: UpdateKind[] = ['firmware', 'flash-dump', 'unknown'];

interface Others { same: Same; count: number; onShow: () => void }
function UpdateRow({ i, fresh, near, approx, others }: { i: UpdateItem; fresh: boolean; near?: boolean; approx?: boolean; others?: Others }) {
  return (
    <li className="grid gap-x-6 gap-y-2 p-4 md:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          <Badge tone={COMPAT_TONE[i.status]}>{COMPAT_LABEL[i.status]}</Badge>
          <Badge>{KIND_LABEL[i.kind]}</Badge>
          {fresh && <Badge tone="petrol">جديد</Badge>}
          {near && <Badge tone="warn">موديل قريب، ليس جهازك بعينه</Badge>}
          {approx && <NearName />}
        </div>
        <a href={i.url} target="_blank" rel="noreferrer noopener" className="font-semibold break-words underline-offset-4 hover:underline"><bdi>{i.title}</bdi></a>
        <p className="text-muted">
          <Ltr mono={false}>{[i.brand, i.model].filter(Boolean).join(' ') || 'جهاز غير محدد'}</Ltr>{i.chipset && <>، معالج <Ltr>{i.chipset}</Ltr></>}{i.flashMB && <>، فلاش <Ltr>{i.flashMB}MB</Ltr></>}
        </p>
        {i.folder && <p className="text-muted">المجلد: <bdi>{i.folder}</bdi></p>}
        {(i.version || i.previousVersion) && <p>الإصدار: {i.previousVersion && <><Ltr className="text-muted">{i.previousVersion}</Ltr> ← </>}<Ltr>{i.version ?? '—'}</Ltr></p>}
        {others && <button type="button" className="min-h-8 text-start text-petrol-ink underline underline-offset-4" onClick={others.onShow}>للجهاز نفسه <bdi>{others.same.label}</bdi> بأسماء أخرى ({num(others.count)})</button>}
        {i.notes && <p className="mt-1 max-w-[75ch] text-muted">{i.notes}</p>}
      </div>
      <dl className="grid content-start grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-[0.8125rem]">
        <dt className="text-muted">نُشر</dt><dd className="font-medium">{fmtDate(i.publishedAt)}</dd>
        <dt className="text-muted">رُصد</dt><dd>{fmtDate(i.detectedAt)}</dd>
        <dt className="text-muted">المصدر</dt><dd><a href={i.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">{i.sourceName}</a></dd>
        <dt className="text-muted">الحجم</dt><dd>{i.size ? <Ltr>{kb(i.size)}</Ltr> : 'غير معلن'}</dd>
        {i.sha256 && <><dt className="text-muted">SHA-256</dt><dd className="truncate" title={i.sha256}><Ltr>{i.sha256.slice(0, 16)}…</Ltr></dd></>}
      </dl>
    </li>
  );
}

export function Updates() {
  const { updates, status, updatesError, seenAt, markSeen, devices: custom, showAll, setShowAll } = useApp();
  const followed = useFollowed();
  const soft = useMemo(() => (updates?.items ?? []).filter((i) => SOFT.includes(i.kind)), [updates]);
  const match = useMemo(() => new Map(soft.map((i): [string, Match | null] => [i.id, followUpdate(followed, i)])), [soft, followed]);
  const items = useMemo(() => (showAll ? soft : soft.filter((i) => match.get(i.id))), [soft, match, showAll]);
  const devices = useMemo(() => (showAll ? allDevices(custom) : followed.devices), [custom, showAll, followed]);
  const [by, setBy] = useState<'device' | 'date'>('device');
  const { q, setQ } = useFind();
  const [f, setF] = useState({ chipset: '', brand: '', kind: '', status: '', days: '' });
  // تُثبَّت لحظة الزيارة السابقة حتى تبقى علامات «جديد» ظاهرة طوال هذه الزيارة
  const [since] = useState(seenAt);
  useEffect(() => { if (updates) markSeen(); }, [updates, markSeen]);

  const same = useMemo(() => new Map(soft.map((i): [string, Same | null] => [i.id, deviceOf(i)])), [soft]);
  const [only, setOnly] = useState<Same | null>(null);
  const query = useMemo(() => parseQuery(q), [q]);
  const grades = useMemo(() => new Map(soft.map((i) => [i.id, matchQuery(query, `${itemText(i)} ${i.version ?? ''}`)])), [soft, query]);
  const outside = useMemo(() => (showAll || query.empty ? 0 : soft.filter((i) => grades.get(i.id) && !match.get(i.id)).length), [soft, grades, match, query, showAll]);
  const siblings = useMemo(() => { const m = new Map<string, number>(); for (const i of items) { const k = same.get(i.id)?.key; if (k) m.set(k, (m.get(k) ?? 0) + 1); } return m; }, [items, same]);
  const others = (i: UpdateItem): Others | undefined => { const s = same.get(i.id), n = s ? siblings.get(s.key)! - 1 : 0; return s && n > 0 && !only ? { same: s, count: n, onShow: () => { setOnly(s); setQ(''); scrollTo(0, 0); } } : undefined; };

  const chipsets = uniq(items.map((i) => i.chipset));
  const brands = uniq(items.map((i) => i.brand));
  const rows = useMemo(() => {
    const min = f.days ? new Date(Date.now() - Number(f.days) * 864e5).toISOString() : '';
    return items.filter((i) => {
      return !!grades.get(i.id) && (!only || same.get(i.id)?.key === only.key) && (!f.chipset || i.chipset === f.chipset) && (!f.brand || i.brand === f.brand)
        && (!f.kind || i.kind === f.kind) && (!f.status || i.status === f.status) && (!min || itemDate(i) >= min);
    }).sort((a, b) => Number(grades.get(a.id) === 1) - Number(grades.get(b.id) === 1) || itemDate(b).localeCompare(itemDate(a)));
  }, [items, grades, only, same, f]);

  // تحت الجهاز ما يذكر موديله فقط، وباقي سوفت الماركة تحت اسم الماركة حتى لا يُحمَّل سوفت موديل آخر.
  // الجهاز المعرّف أولًا بترتيب أولويته، ثم باقي الماركات، ثم المعالجات. السجل قد يظهر تحت أكثر من جهاز
  const groups = useMemo(() => {
    const left = new Set(rows);
    const out: { key: string; title: string; rows: UpdateItem[] }[] = [];
    for (const d of devices) {
      const mine = rows.filter((i) => matchesDevice(d, itemText(i)) === 'exact');
      mine.forEach((i) => left.delete(i));
      out.push({ key: d.id, title: deviceLabel(d), rows: mine });
    }
    const rest = new Map<string, UpdateItem[]>();
    for (const i of left) { const k = i.brand ? (!showAll && match.get(i.id) === 'near' ? `${i.brand}، موديلات أخرى` : i.brand) : (i.chipset ? `Sunplus ${i.chipset}` : 'غير محدد'); rest.set(k, [...(rest.get(k) ?? []), i]); }
    return [...out, ...[...rest].sort((a, b) => Number(a[0] === 'غير محدد') - Number(b[0] === 'غير محدد') || itemDate(b[1][0]).localeCompare(itemDate(a[1][0]))).map(([k, r]) => ({ key: k, title: k, rows: r }))];
  }, [rows, devices, showAll, match]);
  const near = (i: UpdateItem) => !showAll && match.get(i.id) === 'near';
  const approx = (i: UpdateItem) => grades.get(i.id) === 1;
  const isFresh = (i: UpdateItem) => !!since && i.detectedAt > since;

  const select = (k: 'chipset' | 'brand' | 'kind' | 'status' | 'days', label: string, opts: [string, string][]) => (
    <Field label={label}><select className="field" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">الكل</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
  );
  const alerts = soft.filter((i) => match.get(i.id) && since && i.detectedAt > since).length;

  return (
    <div className="space-y-5">
      <PageHead title="تحديثات السوفت">
        {status?.lastRun ? `آخر فحص ${fmtDateTime(status.lastRun)}.` : 'لم يعمل الفحص التلقائي بعد. السجلات الحالية أُدخلت يدويًا من نتائج بحث عامة.'} الرابط يفتح صفحة المصدر، وبعض المصادر تطلب تسجيل الدخول قبل التنزيل.
      </PageHead>
      {updatesError && <Notice tone="warn" title="تعذّر تحميل السجل">{updatesError}</Notice>}

      <FollowBar fresh={alerts} />
      <Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <div className="col-span-2 md:col-span-3 xl:col-span-1"><Field label="بحث"><SearchInput value={q} onChange={setQ} placeholder="موديل أو إصدار" /></Field></div>
          {select('chipset', 'المعالج', chipsets.map((c) => [c, c]))}
          {select('brand', 'الماركة', brands.map((c) => [c, c]))}
          {select('kind', 'النوع', SOFT.map((k) => [k, KIND_LABEL[k]]))}
          {select('status', 'التوافق', (Object.keys(COMPAT_LABEL) as Compat[]).map((k) => [k, COMPAT_LABEL[k]]))}
          {select('days', 'تاريخ الإصدار', [['7', 'آخر 7 أيام'], ['30', 'آخر 30 يومًا'], ['365', 'آخر سنة']])}
        </div>
        <SearchNote query={query} outside={outside} onAll={() => setShowAll(true)} />
        {only && <p className="mt-3 flex flex-wrap items-center gap-2">كل ما رُصد لـ <b><bdi>{only.label}</bdi></b> مهما اختلف اسمه. <Button size="sm" onClick={() => setOnly(null)}>عرض الكل</Button></p>}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="طريقة العرض" className="inline-flex rounded-md border bg-surface p-0.5">
          {([['device', 'حسب الريسيفر'], ['date', 'حسب التاريخ']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={cx('min-h-9 rounded px-3 font-medium pointer-coarse:min-h-10', by === k ? 'bg-petrol-soft text-petrol-ink' : 'text-muted hover:text-ink')}>{l}</button>)}
        </div>
        <span className="flex items-center gap-3 text-muted">{num(rows.length)} سجل{(q || Object.values(f).some(Boolean)) && <Button size="sm" onClick={() => { setQ(''); setF({ chipset: '', brand: '', kind: '', status: '', days: '' }); }}>مسح الفلاتر</Button>}</span>
      </div>
      {!rows.length && <Card><Empty title={!showAll && !items.length ? 'لم يُرصد سوفت لأجهزتك بعد' : 'لا نتائج'}>{!showAll && !items.length ? 'يبحث الفحص اليومي عنها. يمكنك عرض كل الأجهزة من الشريط أعلاه.' : 'غيّر كلمات البحث أو امسح الفلاتر.'}</Empty></Card>}
      {rows.length > 0 && by === 'date' && <Card pad={false}><ol className="divide-y">{rows.map((i) => <UpdateRow key={i.id} i={i} fresh={isFresh(i)} near={near(i)} approx={approx(i)} others={others(i)} />)}</ol></Card>}
      {rows.length > 0 && by === 'device' && groups.filter((g) => g.rows.length || (query.empty && !only)).map((g, n) => (
        <details key={`${g.key}${query.empty ? '' : '?'}`} open={n < 3 && g.rows.length > 0} className="overflow-hidden rounded-lg border bg-surface">
          <summary className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
            <span className="font-semibold"><bdi>{g.title}</bdi>{g.rows.some(isFresh) && <Badge tone="petrol" className="ms-2">جديد</Badge>}</span>
            <span className="text-muted">{g.rows.length ? <>{num(g.rows.length)}، آخرها {fmtDate(itemDate(g.rows[0]))}</> : 'لم يُرصد له شيء بعد'}</span>
          </summary>
          {g.rows.length > 0 && <ol className="divide-y border-t">{g.rows.map((i) => <UpdateRow key={i.id} i={i} fresh={isFresh(i)} near={near(i)} approx={approx(i)} others={others(i)} />)}</ol>}
        </details>
      ))}
    </div>
  );
}
