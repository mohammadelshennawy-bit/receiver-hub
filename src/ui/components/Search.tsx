import { useMemo } from 'react';
import { itemText } from '../../core/follow';
import { alsoCalled, matchQuery, parseQuery, type Query } from '../../core/names';
import { itemDate } from '../../core/updates';
import { deviceLabel } from '../../profiles/pick';
import type { DeviceProfile } from '../../profiles/device';
import { allDevices, useApp } from '../../store/app';
import { useFind } from '../../store/find';
import { fmtDate, num } from '../util';
import { Badge, Card, SearchInput } from './ui';

export const deviceText = (d: DeviceProfile) => [deviceLabel(d), d.manufacturer, d.model, ...d.aliases, ...d.variants.map((v) => v.chipset), ...d.softwareFamilies].join(' ');

/** تحت خانة البحث: الأسماء الأخرى التي شملها، وما وُجد خارج أجهزة المستخدم. */
export function SearchNote({ query, outside = 0, onAll }: { query: Query; outside?: number; onAll?: () => void }) {
  const names = alsoCalled(query);
  if (query.empty || (!names.length && !outside)) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem] text-muted">
      {names.length > 0 && <span>يشمل البحث أيضًا: {names.map((n, i) => <span key={n}>{i > 0 && '، '}<bdi>{n}</bdi></span>)}</span>}
      {outside > 0 && <button type="button" className="min-h-8 text-petrol-ink underline underline-offset-4" onClick={onAll}>{num(outside)} نتيجة أخرى خارج أجهزتك</button>}
    </p>
  );
}
export const NearName = ({ family }: { family?: boolean }) => <Badge tone="warn">{family ? 'نفس نوع الملف' : 'اسم قريب، راجعه'}</Badge>;

const TOP = 4;
/** بحث واحد في السوفت وملفات القنوات والأجهزة معًا، في كل ما رُصد. */
export function SearchAll() {
  const { updates, library, devices: custom, setShowAll } = useApp();
  const { q, setQ } = useFind();
  const query = useMemo(() => parseQuery(q), [q]);
  const all = useMemo(() => {
    const ups = (updates?.items ?? []).map((i) => ({ id: i.id, title: i.title, text: `${itemText(i)} ${i.version ?? ''}`, url: i.url, by: i.sourceName, date: itemDate(i) as string | undefined, soft: i.kind !== 'channels' && i.kind !== 'tv' }));
    return [...ups, ...(library?.items ?? []).map((i) => ({ id: i.id, title: i.title, text: `${i.title} ${i.aliases}`, url: i.url, by: i.sourceName, date: i.updatedAt, soft: false }))];
  }, [updates, library]);
  const hits = useMemo(() => (query.empty ? [] : all.map((x) => ({ ...x, g: matchQuery(query, x.text) })).filter((x) => x.g).sort((a, b) => Number(a.g === 1) - Number(b.g === 1) || (b.date ?? '').localeCompare(a.date ?? ''))), [all, query]);
  const devices = useMemo(() => (query.empty ? [] : allDevices(custom).filter((d) => matchQuery(query, deviceText(d)) >= 2)), [query, custom]);
  // «سوفت سيناتور» لا يعني ملفات القنوات، والعكس
  const want = query.kinds.size === 1 ? [...query.kinds][0] : null;
  const part = (title: string, page: 'updates' | 'files', list: typeof hits) => list.length > 0 && (
    <section className="min-w-0">
      <h3 className="mb-1 font-semibold">{title} <span className="font-normal text-muted">({num(list.length)})</span></h3>
      <ul className="divide-y">{list.slice(0, TOP).map((x) => (
        <li key={x.id} className="py-2"><a href={x.url} target="_blank" rel="noreferrer noopener" className="font-medium break-words underline-offset-4 hover:underline"><bdi>{x.title}</bdi></a>
          <p className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted">{x.by}{x.date && `، ${fmtDate(x.date)}`}{x.g === 1 && <NearName />}</p></li>
      ))}</ul>
      <a href={`#${page}`} onClick={() => setShowAll(true)} className="inline-flex min-h-9 items-center text-petrol-ink underline underline-offset-4">عرض الكل في {page === 'updates' ? 'تحديثات السوفت' : 'ملفات القنوات'}</a>
    </section>
  );
  const soft = want === 'channels' ? [] : hits.filter((x) => x.soft), files = want === 'firmware' ? [] : hits.filter((x) => !x.soft);
  return (
    <Card title="بحث شامل">
      <SearchInput aria-label="بحث شامل" placeholder="اسم الجهاز أو السوفت أو ملف القنوات، بالعربية أو الإنجليزية" value={q} onChange={setQ} />
      <SearchNote query={query} />
      {!query.empty && <div className="mt-4 grid gap-x-8 gap-y-5 lg:grid-cols-2">
        {part('السوفت', 'updates', soft)}{part('ملفات القنوات', 'files', files)}
        {devices.length > 0 && <section className="lg:col-span-2"><h3 className="mb-1 font-semibold">الأجهزة</h3><ul className="flex flex-wrap gap-2">{devices.slice(0, 6).map((d) => <li key={d.id}><Badge tone="petrol"><bdi>{deviceLabel(d)}</bdi></Badge></li>)}</ul></section>}
        {!soft.length && !files.length && !devices.length && <p className="text-muted">لم يُرصد شيء بهذا الاسم. جرّب الماركة وحدها أو رقم الموديل وحده.</p>}
      </div>}
    </Card>
  );
}
