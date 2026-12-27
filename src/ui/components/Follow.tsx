import { deviceLabel } from '../../profiles/pick';
import { useMemo, useState, type ReactNode } from 'react';
import { ListChecks } from 'lucide-react';
import { RECEIVER_BRANDS } from '../../core/brands';
import { matchQuery, parseQuery } from '../../core/names';
import { isMain, itemText, mentionsBrand, matchesDevice, matchesTv, type WatchRule } from '../../core/follow';
import { TV_BRANDS } from '../../data/tv';
import { allDevices, useApp, useFollowed } from '../../store/app';
import { num } from '../util';
import { Badge, Button, Card, Ltr, Modal, Notice, cx, SearchInput } from './ui';

/** كل المرصود بنص موحد للمطابقة: سوفت وملفات قنوات من السجل والمكتبة. */
export function useEntries() {
  const { updates, library } = useApp();
  return useMemo(() => [
    ...(updates?.items ?? []).map((i) => ({ text: itemText(i), tv: i.kind === 'tv', chipset: i.chipset, channels: i.kind === 'channels' })),
    ...(library?.items ?? []).map((i) => ({ text: `${i.title} ${i.aliases}`, tv: i.group === 'tv', chipset: undefined, channels: true })),
  ], [updates, library]);
}

function Option({ checked, onChange, title, sub, count }: { checked: boolean; onChange: () => void; title: ReactNode; sub?: ReactNode; count?: number }) {
  return (
    <label className={cx('flex min-h-12 cursor-pointer items-start gap-2.5 rounded-md border p-2.5', checked ? 'border-petrol-ink bg-petrol-soft' : 'bg-surface hover:bg-petrol-soft/50')}>
      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-petrol-ink" checked={checked} onChange={onChange} />
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span>{sub && <span className="block text-[0.8125rem] text-muted">{sub}</span>}</span>
      {count !== undefined && <span className="shrink-0 text-[0.8125rem] text-muted">{count ? `${num(count)} مرصود` : 'لا شيء بعد'}</span>}
    </label>
  );
}

/** قائمة الأجهزة: يحدد منها كل مستخدم ما يتابعه. الاختيار محفوظ على متصفحه فقط. */
export function FollowPicker({ onDone }: { onDone?: () => void }) {
  const { watch, setWatch, devices: custom, updates, setShowAll } = useApp();
  const devices = useMemo(() => allDevices(custom), [custom]);
  const entries = useEntries();
  // قبل الاختيار الأول لا شيء محدد: المستخدم هو من يحدد
  const [w, setW] = useState<WatchRule>(watch);
  const [q, setQ] = useState('');
  const counts = useMemo(() => {
    const rec = entries.filter((e) => !e.tv);
    const tv = entries.filter((e) => e.tv);
    return {
      device: new Map(devices.map((d) => [d.id, rec.filter((e) => matchesDevice(d, e.text, e.channels) === 'exact').length])),
      brand: new Map(RECEIVER_BRANDS.map((b) => [b.name, rec.filter((e) => mentionsBrand(b, e.text)).length])),
      tv: new Map(TV_BRANDS.map((b) => [b.name, tv.filter((e) => matchesTv(b, e.text)).length])),
    };
  }, [entries, devices]);
  const toggle = (k: 'devices' | 'brands' | 'tvs' | 'chipsets', v: string) => setW((s) => ({ ...s, [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] }));
  const find = q.trim().toLowerCase();
  const query = parseQuery(q);
  const hit = (...xs: string[]) => matchQuery(query, xs.join(' ')) > 0;
  const main = devices.filter((d) => (isMain(d) || custom.some((c) => c.id === d.id)));
  const shown = devices.filter((d) => hit(d.manufacturer, d.model, ...d.aliases, ...d.variants.map((v) => v.chipset)));
  const brands = RECEIVER_BRANDS.filter((b) => hit(b.name, b.ar));
  const tvs = TV_BRANDS.filter((b) => hit(b.name, b.ar));
  const chipsets = [...new Set((updates?.items ?? []).flatMap((i) => i.chipset ?? []))].sort();
  const total = w.devices.length + w.brands.length + w.tvs.length + w.chipsets.length;
  const section = (title: string, hint: string, body: ReactNode, n: number) => n > 0 && (
    <section><h3 className="font-semibold">{title}</h3><p className="mb-2 text-[0.8125rem] text-muted">{hint}</p><div className="grid gap-2 sm:grid-cols-2">{body}</div></section>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput className="min-w-48 flex-1" aria-label="بحث في قائمة الأجهزة" placeholder="ابحث باسم الجهاز أو الشاشة" value={q} onChange={setQ} />
        <Button onClick={() => setW((s) => ({ ...s, devices: [...new Set([...s.devices, ...main.map((d) => d.id)])] }))}>تحديد الريسيفرات الأساسية</Button>
        {total > 0 && <Button variant="ghost" onClick={() => setW((s) => ({ ...s, devices: [], brands: [], tvs: [], chipsets: [] }))}>مسح التحديد</Button>}
      </div>
      {section('الريسيفرات', 'العدد لما يخص الموديل، ومنه ملفات القنوات المشتركة لمعالجه.', shown.map((d) => (
        <Option key={d.id} checked={w.devices.includes(d.id)} onChange={() => toggle('devices', d.id)} count={counts.device.get(d.id)}
          title={d.id === 'sunplus-other-db15' ? 'أي ريسيفر Sunplus آخر' : <bdi>{deviceLabel(d)}</bdi>}
          sub={d.variants.length ? <Ltr>{[...new Set(d.variants.map((v) => v.chipset))].join(' / ')}</Ltr> : undefined} />
      )), shown.length)}
      {section('ماركات ريسيفر كاملة', 'تشمل كل موديلات الماركة. طابق الموديل قبل تحميل أي سوفت.', brands.map((b) => (
        <Option key={b.name} checked={w.brands.includes(b.name)} onChange={() => toggle('brands', b.name)} count={counts.brand.get(b.name)} title={<>{b.ar} <Ltr mono={false} className="font-normal text-muted">{b.name}</Ltr></>} />
      )), brands.length)}
      {section('الشاشات', 'لمتابعة ملفات قنوات الشاشة.', tvs.map((b) => (
        <Option key={b.name} checked={w.tvs.includes(b.name)} onChange={() => toggle('tvs', b.name)} count={counts.tv.get(b.name)} title={<>{b.ar} <Ltr mono={false} className="font-normal text-muted">{b.name}</Ltr></>} />
      )), tvs.length)}
      {!shown.length && !brands.length && !tvs.length && <p className="text-muted">لا جهاز بهذا الاسم. <a className="text-petrol-ink underline underline-offset-4" href="#profiles">أضف ملف تعريف له</a> وسيدخل القائمة.</p>}
      {chipsets.length > 0 && !find && (
        <details><summary className="w-fit font-medium">متابعة حسب المعالج{w.chipsets.length > 0 && ` (${num(w.chipsets.length)})`}</summary>
          <div className="mt-2 flex flex-wrap gap-2">{chipsets.map((c) => <label key={c} className="flex min-h-9 items-center gap-1.5 rounded-md border px-2.5"><input type="checkbox" className="accent-petrol-ink" checked={w.chipsets.includes(c)} onChange={() => toggle('chipsets', c)} /><Ltr>{c}</Ltr></label>)}</div>
        </details>
      )}
      <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-wrap items-center gap-3 border-t bg-surface p-4">
        <Button variant="primary" disabled={!total} onClick={() => { setWatch({ ...w, chosen: true }); setShowAll(false); onDone?.(); }}>حفظ المتابعة{total > 0 && ` (${num(total)})`}</Button>
        {watch.chosen && <Button onClick={() => { setWatch({ chipsets: [], brands: [], devices: [], tvs: [], chosen: false }); onDone?.(); }}>الرجوع للقائمة الأساسية</Button>}
        <span className="text-[0.8125rem] text-muted">يُحفظ على هذا المتصفح فقط.</span>
      </div>
    </div>
  );
}

/** ترحيب أول زيارة: القائمة نفسها ليختار منها. يختفي بعد الحفظ. */
export function FollowWelcome() {
  const chosen = useApp((s) => s.watch.chosen);
  const [open, setOpen] = useState(false);
  if (chosen) return null;
  return (
    <Card title="ما الأجهزة التي تريد متابعتها؟">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[65ch] text-muted">حدد الريسيفرات والشاشات التي تهمك، وسيقتصر السوفت وملفات القنوات عليها. المعروض الآن هو الريسيفرات الأساسية وكل الشاشات.</p>
        <Button variant="primary" onClick={() => setOpen(true)}><ListChecks className="size-4" aria-hidden />اختيار أجهزتي</Button>
      </div>
      {open && <Modal title="اختيار أجهزتي" wide onClose={() => setOpen(false)}><FollowPicker onDone={() => setOpen(false)} /></Modal>}
    </Card>
  );
}

/** شريط يوضح ما يُعرض الآن، ويبدّل بين المتابَع وكل الأجهزة. */
export function FollowBar({ fresh = 0, scope = true }: { fresh?: number; scope?: boolean }) {
  const { showAll, setShowAll } = useApp();
  const f = useFollowed();
  const [open, setOpen] = useState(false);
  const names = [...f.devices.map((d) => (d.id === 'sunplus-other-db15' ? 'Sunplus آخر' : deviceLabel(d))), ...f.brands.map((b) => b.name), ...f.chipsets, ...(f.chosen ? f.tvs.map((b) => `شاشات ${b.ar}`) : ['كل الشاشات'])];
  return (
    <div className="space-y-3">
      {fresh > 0 && showAll && <Notice tone="petrol" title={`${num(fresh)} جديد يخص أجهزتك`}><button type="button" className="underline underline-offset-4" onClick={() => setShowAll(false)}>عرضها</button></Notice>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-surface px-4 py-3">
        {scope && <div role="group" aria-label="نطاق العرض" className="inline-flex rounded-md border p-0.5">
          {([[false, 'أجهزتي'], [true, 'كل الأجهزة']] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={showAll === v} onClick={() => setShowAll(v)} className={cx('min-h-9 rounded px-3 font-medium pointer-coarse:min-h-10', showAll === v ? 'bg-petrol-soft text-petrol-ink' : 'text-muted hover:text-ink')}>{l}</button>)}
        </div>}
        <ul className={cx('flex min-w-0 flex-1 basis-64 flex-wrap gap-1.5', scope && showAll && 'opacity-50')} aria-label="الأجهزة المتابعة">
          {names.slice(0, 8).map((n) => <li key={n}><Badge className="whitespace-normal"><bdi>{n}</bdi></Badge></li>)}
          {names.length > 8 && <li><Badge>و{num(names.length - 8)} غيرها</Badge></li>}
        </ul>
        <Button onClick={() => setOpen(true)}><ListChecks className="size-4" aria-hidden />{f.chosen ? 'تعديل القائمة' : 'اختيار أجهزتي'}</Button>
      </div>
      {open && <Modal title="اختيار أجهزتي" wide onClose={() => setOpen(false)}><FollowPicker onDone={() => setOpen(false)} /></Modal>}
    </div>
  );
}

