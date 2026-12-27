import { deviceLabel } from '../../profiles/pick';
import { useMemo } from 'react';
import { followMatch, followUpdate, itemText, matchesDevice, matchesTv, mentionsBrand } from '../../core/follow';
import { useApp, useFollowed } from '../../store/app';
import { FollowBar, FollowWelcome } from '../components/Follow';
import { SearchAll } from '../components/Search';
import { useStudio } from '../../store/studio';
import { COMPAT_LABEL, itemDate, KIND_LABEL } from '../../core/updates';
import { formatPosition } from '../../core/schema';
import { Badge, Card, Empty, Ltr, Notice } from '../components/ui';
import { cairoDay, channelsText, fmtDate, fmtDateTime, num } from '../util';
import { COMPAT_TONE } from './Updates';

/** قوس السماء كما تراه من القاهرة وأنت تنظر جنوبًا: الشرق على يسارك والغرب على يمينك. */
function OrbitArc() {
  const db = useStudio((s) => s.db);
  const sats = useMemo(() => {
    if (!db) return [[-7, 'Nilesat'], [13, 'Hotbird'], [26, 'Badr']].map(([p, n]) => ({ pos: p as number, name: n as string, count: null as number | null }));
    const tp = new Map(db.transponders.map((t) => [t.id, t.satId]));
    const count = new Map<string, number>();
    for (const c of db.channels) { const s = c.tpId && tp.get(c.tpId); if (s) count.set(s, (count.get(s) ?? 0) + 1); }
    return db.satellites.map((s) => ({ pos: s.position, name: s.name, count: count.get(s.id) ?? 0 }))
      .filter((s) => s.pos >= -35 && s.pos <= 65).sort((a, b) => b.count - a.count).slice(0, 5);
  }, [db]);
  const at = (deg: number, r = 1) => { const a = Math.PI * (0.1 + ((deg + 35) / 100) * 0.8); return [300 + Math.cos(a) * 250 * r, 214 - Math.sin(a) * 160 * r]; };
  const path = Array.from({ length: 41 }, (_, i) => at(-35 + i * 2.5).join(',')).join(' ');
  return (
    <svg viewBox="0 0 600 236" className="h-auto w-full" role="img" aria-label={`مواقع الأقمار: ${sats.map((s) => `${s.name} ${formatPosition(s.pos)}`).join('، ')}`}>
      <polyline points={path} fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" strokeDasharray="2 6" />
      {[-30, 0, 30, 60].map((d) => { const [x, y] = at(d, 0.86); return <text key={d} x={x} y={y} fill="#fff" fillOpacity=".6" fontSize="13" textAnchor="middle" direction="ltr">{d === 0 ? '0°' : formatPosition(d)}</text>; })}
      <path d="M270 222a46 46 0 0 0 58-12l-46-40a46 46 0 0 0-12 52Z" fill="#fff" fillOpacity=".92" />
      <path d="m306 190 18-18" stroke="#fff" strokeWidth="3" /><circle cx="326" cy="170" r="5" fill="#ff8562" />
      {sats.map((s, i) => {
        const [x, y] = at(s.pos);
        return (
          <g key={s.name + s.pos}>
            {i === 0 && <line x1="326" y1="170" x2={x} y2={y} stroke="#ff8562" strokeWidth="1.5" />}
            <circle cx={x} cy={y} r="7" fill={i === 0 ? '#ff8562' : '#fff'} stroke="#0b4a4f" strokeWidth="2" />
            <text x={x} y={y - 32} fill="#fff" fontSize="15" fontWeight="600" textAnchor="middle" direction="ltr">{s.name}</text>
            <text x={x} y={y - 15} fill="#fff" fillOpacity=".8" fontSize="13" textAnchor="middle" direction={s.count === null ? 'ltr' : 'rtl'}>{s.count === null ? formatPosition(s.pos) : channelsText(s.count)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** لكل جهاز متابَع: ما رُصد لموديله نفسه وآخر تاريخ له. */
function MyDevices() {
  const { updates, library } = useApp();
  const f = useFollowed();
  const rows = useMemo(() => {
    const all = [
      ...(updates?.items ?? []).map((i) => ({ text: itemText(i), tv: i.kind === 'tv', chipset: i.chipset, channels: i.kind === 'channels', date: itemDate(i) as string | undefined })),
      ...(library?.items ?? []).map((i) => ({ text: `${i.title} ${i.aliases}`, tv: i.group === 'tv', chipset: undefined, channels: true, date: i.updatedAt })),
    ];
    const row = (name: string, mine: typeof all) => ({ name, n: mine.length, last: mine.reduce((m, x) => ((x.date ?? '') > m ? x.date! : m), '') });
    return [
      ...f.devices.map((d) => row(deviceLabel(d), all.filter((e) => !e.tv && matchesDevice(d, e.text, e.channels) === 'exact'))),
      ...f.brands.map((b) => row(b.name, all.filter((e) => !e.tv && mentionsBrand(b, e.text)))),
      ...f.chipsets.map((c) => row(c, all.filter((e) => e.chipset === c))),
      ...(f.chosen ? f.tvs.map((b) => row(`شاشات ${b.ar}`, all.filter((e) => e.tv && matchesTv(b, e.text)))) : [row('كل الشاشات', all.filter((e) => e.tv))]),
    ];
  }, [updates, library, f]);
  return (
    <ul className="divide-y">{rows.map((r) => (
      <li key={r.name} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 first:pt-0 last:pb-0"><span className="font-medium"><bdi>{r.name}</bdi></span><span className="text-[0.8125rem] text-muted">{r.n ? <>{num(r.n)}، آخرها {fmtDate(r.last)}</> : 'لم يُرصد له شيء بعد'}</span></li>
    ))}</ul>
  );
}

function RankBars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <ul className="space-y-3">
      {rows.map(([name, n]) => (
        <li key={name} title={`${name}: ${n}`} className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-x-3">
          <span className="truncate"><bdi>{name}</bdi></span><span className="text-end tabular-nums">{n}</span>
          <span className="h-2"><span className="block h-full rounded-e bg-petrol-ink" style={{ width: `${(n / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

export function Dashboard() {
  const { updates, status, updatesError, seenAt, library, showAll } = useApp();
  const followed = useFollowed();
  const source = useStudio((s) => s.source);
  const db = useStudio((s) => s.db);
  const match = useMemo(() => new Map((updates?.items ?? []).map((i) => [i.id, followUpdate(followed, i)])), [updates, followed]);
  const items = useMemo(() => (updates?.items ?? []).filter((i) => showAll || match.get(i.id)), [updates, match, showAll]);
  const libraryCount = useMemo(() => (library?.items ?? []).filter((i) => showAll || followMatch(followed, { text: `${i.title} ${i.aliases}`, tv: i.group === 'tv', channels: true })).length, [library, followed, showAll]);
  const today = cairoDay(new Date());
  const todays = items.filter((i) => cairoDay(itemDate(i)) === today);
  const latest = [...items].sort((a, b) => itemDate(b).localeCompare(itemDate(a))).slice(0, 6);
  const fresh = items.filter((i) => (i.kind === 'firmware' || i.kind === 'flash-dump') && seenAt && i.detectedAt > seenAt).length;
  const ranked = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) { const k = [i.brand, i.model].filter(Boolean).join(' ') || (i.chipset ? `Sunplus ${i.chipset}` : ''); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [items]);

  const scan = !status?.lastRun
    ? { title: 'لم يعمل الفحص بعد', body: 'يبدأ يوميًا الساعة 4 صباحًا بتوقيت القاهرة بعد تفعيل GitHub Actions.' }
    : { title: status.ok ? 'آخر فحص نجح' : 'آخر فحص به أخطاء', body: `${fmtDateTime(status.lastRun)}، أضاف ${num(status.added)}` };

  return (
    <div className="space-y-5">
      <section className="grid items-center gap-x-8 gap-y-4 overflow-hidden rounded-lg bg-petrol p-5 text-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div>
          <h1 className="text-3xl font-semibold leading-tight">{db ? 'قائمتك المفتوحة' : 'ابدأ بملف القنوات من جهازك'}</h1>
          {db && source ? (
            <>
              <p className="mt-2 text-white/85"><Ltr className="break-all">{source.name}</Ltr></p>
              <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
                {([['قناة', db.channels.length], ['تردد', db.transponders.length], ['قمر', db.satellites.length]] as const).map(([k, v]) => (
                  <div key={k} className="flex items-baseline gap-1.5"><dd className="text-3xl font-semibold tabular-nums">{num(v)}</dd><dt className="text-white/80">{k}</dt></div>
                ))}
              </dl>
            </>
          ) : <p className="mt-2 max-w-[46ch] text-white/85">صدّر ملف القنوات إلى فلاشة USB من الريسيفر أو الشاشة، ثم افتحه في المحرر. يُعالَج الملف في متصفحك ولا يُرفع لأي خادم.</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <a href="#studio" className="inline-flex min-h-11 items-center rounded-md bg-white px-5 font-medium text-[#0b4a4f] hover:bg-white/90 focus-visible:outline-white">{db ? 'متابعة التحرير' : 'فتح المحرر'}</a>
            {db && <a href="#export" className="inline-flex min-h-11 items-center rounded-md px-5 font-medium ring-1 ring-white/60 ring-inset hover:bg-white/12 focus-visible:outline-white">التصدير</a>}
          </div>
        </div>
        <OrbitArc />
      </section>

      {updatesError && <Notice tone="warn" title="تعذّر تحميل بيانات الرصد">{updatesError}</Notice>}

      <SearchAll />
      <FollowWelcome />
      {followed.chosen && <FollowBar />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card title={todays.length ? `نُشر اليوم: ${todays.length}` : 'أحدث ما رُصد'} pad={false}
          action={<span className="flex gap-4"><a href="#updates" className="text-petrol-ink underline-offset-4 hover:underline">السوفت{fresh > 0 && ` (${num(fresh)} جديد)`}</a><a href="#files" className="text-petrol-ink underline-offset-4 hover:underline">ملفات القنوات{library && ` (${num(libraryCount + items.filter((i) => i.kind === 'channels' || i.kind === 'tv').length)})`}</a></span>}>
          {latest.length ? (
            <ul className="divide-y">
              {latest.map((i) => (
                <li key={i.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <a href={i.url} target="_blank" rel="noreferrer noopener" className="font-medium underline-offset-4 hover:underline"><bdi>{i.title}</bdi></a>
                    <p className="text-[0.8125rem] text-muted">{KIND_LABEL[i.kind]}، <bdi>{i.sourceName}</bdi>، <Ltr mono={false}>{fmtDate(i.publishedAt ?? i.detectedAt)}</Ltr></p>
                  </div>
                  <span className="flex flex-wrap gap-1.5">{!showAll && match.get(i.id) === 'near' && <Badge tone="warn">موديل قريب</Badge>}<Badge tone={COMPAT_TONE[i.status]}>{COMPAT_LABEL[i.status]}</Badge></span>
                </li>
              ))}
            </ul>
          ) : <Empty title="لا توجد تحديثات مرصودة">ستظهر هنا بعد أول فحص يومي.</Empty>}
        </Card>
        <div className="space-y-5">
          <Card title="حالة الفحص التلقائي">
            <p className="font-medium">{scan.title}</p>
            <p className="text-muted">{scan.body}</p>
            {!!status?.sources.length && (
              <ul className="mt-3 space-y-1.5 border-t pt-3">
                {status.sources.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-3"><span className="min-w-0"><bdi>{s.name}</bdi>{s.error && <span className="block text-[0.8125rem] break-words text-muted">{s.error}</span>}</span><Badge tone={s.ok ? 'good' : 'bad'}>{s.ok ? 'يعمل' : 'فشل'}</Badge></li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={showAll ? 'الأجهزة الأكثر تغيرًا' : 'أجهزتي'}>
            {!showAll ? <MyDevices /> : ranked.length ? <RankBars rows={ranked} /> : <p className="text-muted">تظهر بعد رصد تحديثات مرتبطة بأجهزة.</p>}
          </Card>
        </div>
      </div>
    </div>
  );
}
