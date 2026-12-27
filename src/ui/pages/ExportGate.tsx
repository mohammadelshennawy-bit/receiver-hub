import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, OctagonX, ShieldAlert, TriangleAlert } from 'lucide-react';
import { canDownload, runSafetyGate } from '../../core/export/safety';
import type { DeviceIdentity, ReferenceFile, Severity } from '../../core/export/types';
import { importFile } from '../../core/formats/import';
import { exportTv, type TvResult } from '../../core/tv';
import { guideOf } from '../components/TvSettings';
import { toCsv, toJson, toM3u, toXml } from '../../core/formats/generic';
import { writeSatcoDx } from '../../core/formats/satcodx';
import { sha256Hex } from '../../core/bytes';
import { cleanFileName, describeFile } from '../../core/ops/filename';
import { summarizeChanges, type ChangeSummary } from '../../core/ops/changes';
import type { DeviceProfile } from '../../profiles/device';
import { allBinaries, allDevices, useApp, useFollowed } from '../../store/app';
import { useStudio, type SourceFile } from '../../store/studio';
import type { ChannelDb } from '../../core/schema';
import { Button, Card, Empty, Field, Ltr, Notice, PageHead, StatusBadge, cx } from '../components/ui';
import { cairoDay, channelsText, download, num, readFile } from '../util';

const SEV: Record<Severity, { icon: typeof CircleCheck; cls: string; label: string }> = {
  pass: { icon: CircleCheck, cls: 'text-good', label: 'سليم' }, warn: { icon: TriangleAlert, cls: 'text-warn', label: 'تنبيه' },
  confirm: { icon: ShieldAlert, cls: 'text-bad', label: 'يحتاج تأكيدًا' }, block: { icon: OctagonX, cls: 'text-bad', label: 'مانع' },
};
const ORDER: Severity[] = ['block', 'confirm', 'warn', 'pass'];
const CHIPS = ['1506T', '1506F', '1506TV', '1506HV', '1506G', '1507', '1512', '2507L', '2517'];
const NONE: DeviceIdentity = { chipset: '', flashMB: null, hardwareId: '' };

function Identity({ value, onChange, device, id }: { value: DeviceIdentity; onChange: (v: DeviceIdentity) => void; device?: DeviceProfile; id: string }) {
  const known = [...new Set(device?.variants.map((v) => v.chipset))];
  const chips = [...known, ...CHIPS.filter((c) => !known.includes(c))];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="المعالج"><select className="field" value={value.chipset} onChange={(e) => onChange({ ...value, chipset: e.target.value })}>
        <option value="">اختر</option>{known.length > 0 && <optgroup label="نسخ هذا الموديل">{known.map((c) => <option key={c}>{c}</option>)}</optgroup>}
        <optgroup label="معالجات أخرى">{chips.slice(known.length).map((c) => <option key={c}>{c}</option>)}</optgroup></select></Field>
      <Field label="حجم الفلاش"><select className="field" value={value.flashMB ?? ''} onChange={(e) => onChange({ ...value, flashMB: Number(e.target.value) || null })}><option value="">اختر</option>{[4, 8, 16].map((n) => <option key={n} value={n}>{n}MB</option>)}</select></Field>
      <Field label="رقم الهاردوير (H/W)"><input className="field font-mono" dir="ltr" list={`${id}-hw`} value={value.hardwareId} onChange={(e) => onChange({ ...value, hardwareId: e.target.value })} /><datalist id={`${id}-hw`}>{device?.hardwareIds.map((h) => <option key={h} value={h} />)}</datalist></Field>
    </div>
  );
}

function Changes({ c }: { c: ChangeSummary }) {
  const rows: [string, number, string[]][] = [
    ['أُضيفت', c.added.length, c.added.map((x) => x.name)], ['حُذفت', c.removed.length, c.removed.map((x) => x.name)],
    ['تغيّر اسمها', c.renamed.length, c.renamed.map((x) => `${x.before} ← ${x.after}`)], ['تغيّر ترددها', c.retuned.length, c.retuned.map((x) => `${x.name}: ${x.before} ← ${x.after}`)],
    ['نُقلت من مكانها', c.reordered, []], ['مفضلة أو قفل أو تخطي', c.flags, []],
  ];
  if (rows.every((r) => !r[1])) return <p className="text-muted">لم تُعدّل شيئًا بعد؛ سيخرج الملف مطابقًا للأصل بايتًا ببايت.</p>;
  return (
    <dl className="divide-y">{rows.filter((r) => r[1]).map(([k, n, names]) => (
      <div key={k} className="py-2 first:pt-0"><div className="flex justify-between gap-3"><dt>{k}</dt><dd className="font-semibold tabular-nums">{num(n)}</dd></div>
        {names.length > 0 && <details><summary className="text-[0.8125rem] text-petrol-ink">عرض الأسماء</summary><ul className="mt-1 max-h-48 overflow-auto text-[0.8125rem]">{names.slice(0, 200).map((x, i) => <li key={i}><bdi>{x}</bdi></li>)}</ul></details>}</div>
    ))}</dl>
  );
}

export function ExportGate() {
  const { db, source, baseline } = useStudio();
  if (!db || !source || !baseline) {
    return <div><PageHead title="بوابة التصدير">فحص الملف ومطابقته للجهاز قبل التحميل.</PageHead><Card><Empty title="لا توجد قائمة مفتوحة"><a className="text-petrol-ink underline underline-offset-4" href="#studio">افتح ملف القنوات من المحرر</a></Empty></Card></div>;
  }
  return source.tv ? <TvGate db={db} source={source} baseline={baseline} /> : <Gate db={db} source={source} baseline={baseline} />;
}

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '');
const dated = (name: string, ext: string) => `${stemOf(name)}_edited_${cairoDay(new Date())}.${ext}`;

const Checks = ({ checks }: { checks: { id: string; severity: Severity; title: string; detail: string }[] }) => (
  <Card title="نتيجة الفحص" pad={false}>
    <ul className="divide-y">{[...checks].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity)).map((c) => { const s = SEV[c.severity]; const Icon = s.icon; return (
      <li key={c.id} className="flex gap-3 px-4 py-3"><Icon className={cx('mt-0.5 size-5 shrink-0', s.cls)} aria-label={s.label} /><div className="min-w-0"><p className="font-medium">{c.title}</p><p className="break-words text-muted">{c.detail}</p></div></li>
    ); })}</ul>
  </Card>
);

function Backup({ db, source }: { db: ChannelDb; source: SourceFile }) {
  const [error, setError] = useState<string | null>(null);
  const save = (fn: () => string | Uint8Array, ext: string, mime?: string) => { try { download(fn(), source.merged && !source.tv ? `${stemOf(source.name)}.${ext}` : dated(source.name, ext), mime); setError(null); } catch (e) { setError((e as Error).message); } };
  return (
    <Card title="نسخ احتياطي ونقل">
      <p className="mb-3 text-muted">لا تُحمَّل هذه الملفات على الجهاز. نسخة <Ltr>JSON</Ltr> وحدها تحفظ كل بيانات القائمة.</p>
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => save(() => toJson(db), 'json', 'application/json')}><Ltr>JSON</Ltr></Button>
        <Button onClick={() => save(() => toCsv(db), 'csv', 'text/csv')}><Ltr>CSV</Ltr></Button>
        <Button onClick={() => save(() => toXml(db), 'xml', 'application/xml')}><Ltr>XML</Ltr></Button>
        <Button onClick={() => save(() => toM3u(db), 'm3u', 'audio/x-mpegurl')}><Ltr>M3U (SAT&gt;IP)</Ltr></Button>
        {source.format === 'satcodx' && <Button className="col-span-2" onClick={() => save(() => writeSatcoDx(db.channels).bytes, 'sdx')}><Ltr>SatcoDX .sdx</Ltr></Button>}
      </div>
      {error && <div className="mt-3"><Notice tone="bad">{error}</Notice></div>}
      <p className="mt-3 text-[0.8125rem] text-muted">{channelsText(db.channels.length)} ستُكتب.</p>
    </Card>
  );
}

function TvGate({ db, source, baseline }: { db: ChannelDb; source: SourceFile; baseline: ChannelDb }) {
  const tv = source.tv!;
  const [res, setRes] = useState<TvResult | null>(null);
  const [ack, setAck] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<{ name: string; sha: string } | null>(null);
  useEffect(() => {
    let live = true;
    setRes(null); setAck(false); setSaved(null);
    void exportTv(tv.format, tv.template, db).then((r) => { if (live) setRes(r); });
    return () => { live = false; };
  }, [tv, db]);
  const changes = useMemo(() => summarizeChanges(baseline, db), [baseline, db]);
  const ext = /\.([^.]+)$/.exec(source.name)?.[1] ?? 'bin';
  const save = async (name: string) => { if (res?.bytes && ready) { download(res.bytes, name); setSaved({ name, sha: await sha256Hex(res.bytes) }); } };
  const guide = guideOf(tv.format);
  const left = guide?.settings.filter((x) => !done.has(x.do)).length ?? 0;
  const ready = !!res?.bytes && ack && !left;
  return (
    <div className="space-y-5">
      <PageHead title="بوابة التصدير">يُكتب التعديل داخل نسخة من ملف شاشتك نفسه، ثم يُعاد قراءة الناتج ومقارنته بقائمتك قبل إتاحة التحميل.</PageHead>
      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 space-y-5">
          <Card title="ملف الشاشة"><p><Ltr className="break-all">{source.name}</Ltr></p><p className="text-muted"><bdi>{tv.label}</bdi>{tv.model && <>، موديل <Ltr>{tv.model}</Ltr></>}</p><p className="mt-2">حمّل الناتج على الشاشة التي صدّرت هذا الملف فقط. ملفات الشاشات لا تُنقل بين الموديلات.</p></Card>
          {res ? <Checks checks={res.checks} /> : <Card><p className="text-muted">يجري الفحص…</p></Card>}
          {guide && <Card title="إعدادات مطلوبة في الشاشة">
            <p className="mb-3 text-muted">بدونها قد ترفض الشاشة الملف أو تعيد ترتيبه. علّم على كل إعداد بعد التأكد منه.</p>
            <ul className="space-y-2">{guide.settings.map((x) => <li key={x.do}><label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 shrink-0 accent-petrol-ink" checked={done.has(x.do)} onChange={() => setDone((s) => { const n = new Set(s); if (!n.delete(x.do)) n.add(x.do); return n; })} /><span><span className="font-medium">{x.do}</span><span className="block text-muted">{x.why}</span></span></label></li>)}</ul>
            {guide.note && <p className="mt-3">{guide.note}</p>}
          </Card>}
          {guide && <Card title="إعادة الملف إلى الشاشة"><ol className="list-inside list-decimal space-y-1">{guide.load.map((x) => <li key={x}>{x}</li>)}</ol></Card>}
        </div>
        <div className="space-y-5 xl:sticky xl:top-6">
          <Card title="التعديلات على الأصل"><Changes c={changes} /></Card>
          <Card title="ملف الشاشة المعدّل">
            <div className="space-y-4">
              {res && !res.bytes && <Notice tone="bad" title="التصدير متوقف">راجع الموانع في نتيجة الفحص.</Notice>}
              {res?.bytes && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={ack} onChange={(e) => setAck(e.target.checked)} />قرأت التنبيهات، ومعي نسخة من الملف الأصلي.</label>}
              {res?.bytes && left > 0 && <p className="text-warn">بقي {left} من إعدادات الشاشة لم تؤكدها.</p>}
              <Button variant="primary" className="w-full" disabled={!ready} onClick={() => void save(dated(source.name, ext))}>تحميل بالتاريخ</Button>
              <Button className="w-full" disabled={!ready} onClick={() => void save(source.name)}>تحميل بالاسم الأصلي</Button>
              <p className="text-[0.8125rem] text-muted">نسخة التاريخ للحفظ عندك. الشاشة تتعرف على الملف باسمه الأصلي <Ltr className="break-all">{source.name}</Ltr>، فانسخه إلى الفلاشة بهذا الاسم.</p>
              {saved && <Notice tone="good" title="بدأ التحميل"><Ltr className="block break-all">{saved.name}</Ltr><span className="block text-[0.8125rem] break-all">SHA-256: <Ltr>{saved.sha}</Ltr></span></Notice>}
            </div>
          </Card>
          <Backup db={db} source={source} />
        </div>
      </div>
    </div>
  );
}

/** اسم الملف الناتج: يقترح وصفًا لمحتواه، ويمكن تعديله. */
function useFileName(db: ChannelDb, source: SourceFile, model: string) {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [typed, setTyped] = useState<string | null>(null);
  const auto = useMemo(() => describeFile(db, { merged: !!source.merged, device: model, day: cairoDay(new Date()), lang }), [db, source, model, lang]);
  const stem = cleanFileName((typed ?? auto).replace(/\.bin$/i, '')) || auto;
  const field = (
    <div>
      <Field label="اسم الملف"><input className="field" dir="auto" value={typed ?? auto} onChange={(e) => setTyped(e.target.value)} /></Field>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-muted"><span>يُحفظ بامتداد <Ltr>.bin</Ltr></span><button type="button" className="min-h-8 text-petrol-ink underline underline-offset-4" onClick={() => { setTyped(null); if (typed === null) setLang(lang === 'ar' ? 'en' : 'ar'); }}>{typed !== null ? 'الاسم المقترح' : lang === 'ar' ? 'اسم بالإنجليزية' : 'اسم بالعربية'}</button></div>
    </div>
  );
  return { name: `${stem}.bin`, field };
}

function Gate({ db, source, baseline }: { db: ChannelDb; source: SourceFile; baseline: ChannelDb }) {
  const { devices: customDevices, binaries } = useApp();
  const followed = useFollowed();
  const latest = useStudio((s) => s.latest);
  // المتابَعة أولًا
  const devices = useMemo(() => [...followed.devices, ...allDevices(customDevices).filter((d) => !followed.devices.includes(d))], [customDevices, followed]);
  const { target: deviceId, setTarget: setDeviceId } = useStudio();
  const device = devices.find((d) => d.id === deviceId) ?? devices[0];
  const [target, setTarget] = useState(NONE);
  const [same, setSame] = useState(false);
  const [origin, setOrigin] = useState(NONE);
  const [custom, setCustom] = useState<ReferenceFile | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [typed, setTyped] = useState('');
  const [saved, setSaved] = useState<{ name: string; sha: string; size: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // الملفات المفتوحة الصالحة كمرجع: أساس المدمج أولًا، ثم الملف الآخر. يُقترح ما تطابق صيغته الجهاز.
  const refs = useMemo(() => {
    const m = source.merged, other = m && latest?.source.name === m.latest ? latest.source : null;
    const list = m ? [m.original.source, other] : [source];
    const base = source.binary?.template;
    return list.flatMap((s): ReferenceFile[] => (s?.binary ? [{ name: s.name, bytes: s.binary.template, profile: s.binary.profile, synthetic: s.synthetic }] : []))
      .sort((a, b) => Number(b.bytes === base) - Number(a.bytes === base));
  }, [source, latest]);
  const [refAt, setRefAt] = useState<number | null>(null);
  const accepted = device.adapter.binaryProfiles;
  const reference = useMemo<ReferenceFile | null>(() => custom ?? (refAt === null ? undefined : refs[refAt]) ?? refs.find((r) => !accepted.length || accepted.includes(r.profile.id)) ?? refs[0] ?? null, [custom, refs, refAt, accepted]);
  const file = useFileName(db, source, device.model);
  const changes = useMemo(() => summarizeChanges(baseline, db), [baseline, db]);
  const gate = useMemo(() => runSafetyGate({ db, device, target, origin: same ? target : origin, reference }), [db, device, target, origin, same, reference]);
  // أي تغيير في المدخلات يلغي الإقرار السابق: لا يُقبل إقرار على فحص قديم
  const [seen, setSeen] = useState(gate);
  if (seen !== gate) { setSeen(gate); setAck(false); setTyped(''); setSaved(null); }

  const ready = canDownload(gate, ack, typed, device.model);
  const save = async () => {
    if (!gate.result || !ready) return;
    const name = `${source.synthetic || reference?.synthetic ? 'DEMO_NOT_FOR_DEVICE_' : ''}${file.name}`;
    download(gate.result.bytes, name);
    setSaved({ name, sha: await sha256Hex(gate.result.bytes), size: gate.result.bytes.length });
  };
  const pickRef = async (f?: File) => {
    if (!f) return;
    try {
      const r = importFile(f.name, await readFile(f), allBinaries(binaries), source.encoding);
      if (!r.binary) throw new Error('الملف المرجعي يجب أن يكون ملف القنوات الثنائي المستخرج من الجهاز.');
      setCustom({ name: f.name, bytes: r.binary.template, profile: r.binary.profile }); setRefError(null); setSame(false);
    } catch (e) { setRefError((e as Error).message); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="بوابة التصدير">يُحقن التعديل داخل ملف مستخرج من جهازك، ثم يُعاد قراءة الناتج والتحقق منه قبل إتاحة التحميل.</PageHead>
      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 space-y-5">
          <Card title="الجهاز المستهدف" action={<StatusBadge status={device.adapter.status} />}>
            <div className="space-y-4">
              <Field label="الموديل" hint={device.adapter.note}><select className="field" value={device.id} onChange={(e) => { setDeviceId(e.target.value); setTarget(NONE); setOrigin(NONE); setSame(false); setRefAt(null); }}>{devices.map((d) => <option key={d.id} value={d.id}>{d.manufacturer} {d.model}</option>)}</select></Field>
              <Identity id="target" value={target} onChange={setTarget} device={device} />
              <p className="text-muted">تجد هذه البيانات في الجهاز من: الإعدادات، ثم الإصدار أو معلومات الجهاز.</p>
            </div>
          </Card>
          <Card title="الملف المرجعي" action={<><Button size="sm" onClick={() => input.current?.click()}>{reference ? 'ملف مرجعي آخر' : 'رفع ملف مرجعي'}</Button><input ref={input} type="file" accept=".bin,.sdx,.abs,.fdu,.udf" className="hidden" onChange={(e) => { void pickRef(e.target.files?.[0]); e.target.value = ''; }} /></>}>
            {reference ? (
              <div className="space-y-4">
                {!custom && refs.length > 1 && <Field label="اكتب المدمج داخل نسخة من" hint="اختر الملف المستخرج من الجهاز المستهدف."><select className="field" value={refs.indexOf(reference)} onChange={(e) => { setRefAt(Number(e.target.value)); setSame(false); setOrigin(NONE); }}>{refs.map((r, i) => <option key={i} value={i}>{r.name}</option>)}</select></Field>}
                <p><Ltr className="break-all">{reference.name}</Ltr> <span className="text-muted">({num(reference.bytes.length)} بايت{custom || source.merged ? '' : '، هو الملف المفتوح في المحرر'})</span>{custom && <button type="button" className="ms-2 text-petrol-ink underline underline-offset-4" onClick={() => setCustom(null)}>إلغاء</button>}</p>
                <label className="flex items-start gap-2 font-medium"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={same} onChange={(e) => setSame(e.target.checked)} />استخرجتُ هذا الملف من الجهاز المستهدف نفسه</label>
                {!same && <div className="border-t pt-4"><p className="mb-3 text-muted">بيانات الجهاز الذي استُخرج منه الملف:</p><Identity id="origin" value={origin} onChange={setOrigin} /></div>}
              </div>
            ) : <p className="text-muted">القائمة المفتوحة جاءت من {source.label}، وهي صيغة لا تحمل بنية الجهاز. ارفع ملف القنوات المستخرج من جهازك ليتم الحقن داخله.</p>}
            {refError && <div className="mt-4"><Notice tone="bad" title="تعذّر قبول الملف المرجعي">{refError}</Notice></div>}
          </Card>
          <Checks checks={gate.checks} />
        </div>

        <div className="space-y-5 xl:sticky xl:top-6">
          <Card title="التعديلات على الأصل"><Changes c={changes} /></Card>
          <Card title="ملف الجهاز">
            <div className="space-y-4">
              {gate.level === 'block' && <Notice tone="bad" title="التصدير متوقف">أصلح الموانع في نتيجة الفحص أولًا.</Notice>}
              {gate.level === 'confirm' && <Notice tone="bad" title="بيانات الجهازين غير متطابقة أو ناقصة">تحميل ملف من جهاز مختلف قد يُفقد القنوات أو يوقف الجهاز عن الإقلاع. الأسلم استخدام ملف مستخرج من جهازك نفسه.</Notice>}
              {gate.result && gate.level !== 'pass' && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={ack} onChange={(e) => setAck(e.target.checked)} />قرأت التنبيهات، ومعي نسخة من الملف الأصلي.</label>}
              {gate.result && gate.level === 'confirm' && <Field label={`اكتب ${device.model} للمتابعة`}><input className="field" dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>}
              {file.field}
              <Button variant="primary" className="w-full" disabled={!ready} onClick={() => void save()}>تحميل ملف الجهاز{gate.result && <Ltr>({num(gate.result.bytes.length)} B)</Ltr>}</Button>
              {saved && <Notice tone="good" title="بدأ التحميل"><Ltr className="block break-all">{saved.name}</Ltr><span className="block text-[0.8125rem] break-all">SHA-256: <Ltr>{saved.sha}</Ltr></span></Notice>}
            </div>
          </Card>
          <Backup db={db} source={source} />
        </div>
      </div>
    </div>
  );
}
