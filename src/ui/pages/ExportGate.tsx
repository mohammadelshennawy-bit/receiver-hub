import { acceptsBinary, deviceLabel, fileNamesOf, pickDevice } from '../../profiles/pick';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, OctagonX, ShieldAlert, TriangleAlert } from 'lucide-react';
import { canDownload, runSafetyGate } from '../../core/export/safety';
import type { DeviceIdentity, ReferenceFile, Severity } from '../../core/export/types';
import { importFile } from '../../core/formats/import';
import { exportTv, type TvResult } from '../../core/tv';
import { guideOf } from '../components/TvSettings';
import { cleanFileName, describeFile, restamp } from '../../core/ops/filename';
import { summarizeChanges, type ChangeSummary } from '../../core/ops/changes';
import type { DeviceProfile } from '../../profiles/device';
import { allBinaries, allDevices, useApp, useFollowed } from '../../store/app';
import { useStudio, type SourceFile } from '../../store/studio';
import type { ChannelDb } from '../../core/schema';
import { Button, Card, Empty, Field, Ltr, Modal, Notice, PageHead, StatusBadge, cx } from '../components/ui';
import { parseBinary } from '../../core/binary/engine';
import { FolderFiles } from '../components/Folder';
import { ConvertCard } from '../components/ConvertCard';
import { ExportFormats } from '../components/ExportFormats';
import { cairoDay, fileStamp, num, readFile } from '../util';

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

/** نوع الملف كما يعرفه المستخدم، مثل Normal DK-OTP */
const kindOf = (r: ReferenceFile | null) => { try { return r ? parseBinary(r.profile, r.bytes).info.recordLabel : ''; } catch { return r?.profile.name ?? ''; } };
const stop = (checks: { severity: Severity; title: string }[]) => checks.find((c) => c.severity === 'block')?.title ?? 'راجع نتيجة الفحص';
const stemOf = (name: string) => name.replace(/\.[^.]+$/, '');
const dated = (name: string, ext: string) => `${restamp(stemOf(name), fileStamp())}.${ext}`;

const Checks = ({ checks }: { checks: { id: string; severity: Severity; title: string; detail: string }[] }) => (
  <Card title="نتيجة الفحص" pad={false}>
    <ul className="divide-y">{[...checks].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity)).map((c) => { const s = SEV[c.severity]; const Icon = s.icon; return (
      <li key={c.id} className="flex gap-3 px-4 py-3"><Icon className={cx('mt-0.5 size-5 shrink-0', s.cls)} aria-label={s.label} /><div className="min-w-0"><p className="font-medium">{c.title}</p><p className="break-words text-muted">{c.detail}</p></div></li>
    ); })}</ul>
  </Card>
);

function TvGate({ db, source, baseline }: { db: ChannelDb; source: SourceFile; baseline: ChannelDb }) {
  const tv = source.tv!;
  const [res, setRes] = useState<TvResult | null>(null);
  const [ack, setAck] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    setRes(null); setAck(false);
    void exportTv(tv.format, tv.template, db).then((r) => { if (live) setRes(r); });
    return () => { live = false; };
  }, [tv, db]);
  const changes = useMemo(() => summarizeChanges(baseline, db), [baseline, db]);
  const ext = /\.([^.]+)$/.exec(source.name)?.[1] ?? 'bin';
  const guide = guideOf(tv.format);
  const left = guide?.settings.filter((x) => !done.has(x.do)).length ?? 0;
  const wait = !res ? 'يجري الفحص.' : !ack ? 'أكّد قراءة التنبيهات أولًا.' : left ? 'أكّد إعدادات الشاشة أولًا.' : undefined;
  return (
    <div className="space-y-5">
      <PageHead title="بوابة التصدير">يُكتب التعديل داخل نسخة من ملف شاشتك نفسه، ثم يُعاد قراءة الناتج ومقارنته بقائمتك قبل إتاحة التحميل.</PageHead>
      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 space-y-5">
          <Card title="ملف الشاشة"><p><Ltr className="break-all">{source.name}</Ltr></p><p className="text-muted"><bdi>{tv.label}</bdi>{tv.model && <>، موديل <Ltr>{tv.model}</Ltr></>}</p><p className="mt-2">حمّل الناتج على الشاشة التي صدّرت هذا الملف فقط. لشاشة أو ريسيفر آخر استخدم «تصدير بصيغة جهاز آخر».</p></Card>
          {res ? <Checks checks={res.checks} /> : <Card><p className="text-muted">يجري الفحص…</p></Card>}
          {guide && <Card title="إعدادات مطلوبة في الشاشة">
            <p className="mb-3 text-muted">بدونها قد ترفض الشاشة الملف أو تعيد ترتيبه. علّم على كل إعداد بعد التأكد منه.</p>
            <ul className="space-y-2">{guide.settings.map((x) => <li key={x.do}><label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 shrink-0 accent-petrol-ink" checked={done.has(x.do)} onChange={() => setDone((s) => { const n = new Set(s); if (!n.delete(x.do)) n.add(x.do); return n; })} /><span><span className="font-medium">{x.do}</span><span className="block text-muted">{x.why}</span></span></label></li>)}</ul>
            {guide.note && <p className="mt-3">{guide.note}</p>}
          </Card>}
          <ConvertCard db={db} source={source} />
          {guide && <Card title="إعادة الملف إلى الشاشة"><ol className="list-inside list-decimal space-y-1">{guide.load.map((x) => <li key={x}>{x}</li>)}</ol></Card>}
        </div>
        <div className="space-y-5 xl:sticky xl:top-6">
          <Card title="التعديلات على الأصل"><Changes c={changes} /></Card>
          <Card title="التصدير">
            <div className="space-y-4">
              {res && !res.bytes && <Notice tone="bad" title="التصدير متوقف">راجع الموانع في نتيجة الفحص.</Notice>}
              {res?.bytes && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={ack} onChange={(e) => setAck(e.target.checked)} />قرأت التنبيهات، ومعي نسخة من الملف الأصلي.</label>}
              {res?.bytes && left > 0 && <p className="text-warn">بقي {left} من إعدادات الشاشة لم تؤكدها.</p>}
              <ExportFormats db={db} source={source} stem={stemOf(dated(source.name, ext))} device={[
                { key: 'named', label: 'ملف الشاشة بالاسم الأصلي', ext, note: 'هذا الذي تنسخه إلى الفلاشة. الشاشة تتعرف عليه باسمه.', blocked: !!res && !res.bytes && stop(res.checks), waiting: wait, bytes: res?.bytes ?? undefined, name: source.name, into: `للشاشة ${cairoDay(new Date())}` },
                { key: 'dated', label: 'ملف الشاشة بالتاريخ', ext, note: 'نسخة للحفظ عندك.', blocked: !!res && !res.bytes && stop(res.checks), waiting: wait, bytes: res?.bytes ?? undefined, name: dated(source.name, ext) },
              ]} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** اسم الملف الناتج: يقترح وصفًا لمحتواه، ويمكن تعديله. */
function useFileName(db: ChannelDb, device: DeviceProfile) {
  const names = fileNamesOf(device);
  const [picked, setPicked] = useState<string | null>(null);
  const model = picked && names.includes(picked) ? picked : names[0];
  const [typed, setTyped] = useState<string | null>(null);
  const [stamp, setStamp] = useState(() => fileStamp());
  const [held, setHeld] = useState(false);
  // الوقت في الاسم هو وقت الحفظ؛ يتوقف أثناء الكتابة في الخانة
  useEffect(() => {
    if (typed !== null || held) return;
    const id = setInterval(() => setStamp(fileStamp()), 1000);
    return () => clearInterval(id);
  }, [typed, held]);
  const base = useMemo(() => describeFile(db, { device: model, stamp: '' }), [db, model]);
  const auto = `${base}_${stamp}`;
  const stem = cleanFileName((typed ?? auto).replace(/\.bin$/i, '')) || auto;
  const field = (
    <div>
      {names.length > 1 && <div className="mb-3"><Field label="تسمية الناتج"><select className="field" dir="ltr" value={model} onChange={(e) => { setPicked(e.target.value); setTyped(null); }}>{names.map((n) => <option key={n}>{n}</option>)}</select></Field></div>}
      <Field label="اسم الملف"><input className="field" dir="auto" value={typed ?? auto} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} onChange={(e) => setTyped(e.target.value)} /></Field>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-muted"><span>الجهاز، ثم القمر، ثم التاريخ والوقت. يُضاف امتداد كل صيغة تلقائيًا.</span>{typed !== null && <button type="button" className="min-h-8 text-petrol-ink underline underline-offset-4" onClick={() => setTyped(null)}>الاسم المقترح</button>}</div>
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
  const device = pickDevice(devices, deviceId, source.binary ?? source.merged?.original.source.binary);
  const [target, setTarget] = useState(NONE);
  const [same, setSame] = useState(false);
  const [origin, setOrigin] = useState(NONE);
  const [custom, setCustom] = useState<ReferenceFile | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [typed, setTyped] = useState('');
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
  const reference = useMemo<ReferenceFile | null>(() => custom ?? (refAt === null ? undefined : refs[refAt]) ?? refs.find((r) => acceptsBinary(device, { template: r.bytes, profile: r.profile })) ?? refs[0] ?? null, [custom, refs, refAt, device]);
  const file = useFileName(db, device);
  const changes = useMemo(() => summarizeChanges(baseline, db), [baseline, db]);
  const gate = useMemo(() => runSafetyGate({ db, device, target, origin: same ? target : origin, reference }), [db, device, target, origin, same, reference]);
  // أي تغيير في المدخلات يلغي الإقرار السابق: لا يُقبل إقرار على فحص قديم
  const [seen, setSeen] = useState(gate);
  if (seen !== gate) { setSeen(gate); setAck(false); setTyped(''); }

  // القائمة من نوع والجهاز من نوع آخر: يلزم ملف من الجهاز تُكتب القائمة داخله
  const needsOwn = !!device.group && !!reference && !acceptsBinary(device, { template: reference.bytes, profile: reference.profile });
  const [picking, setPicking] = useState(false);
  const ready = canDownload(gate, ack, typed, device.model);
  const pickRef = async (f?: File) => { if (f) applyRef(f.name, await readFile(f)); };
  const applyRef = (name: string, bytes: Uint8Array) => {
    setPicking(false);
    try {
      const r = importFile(name, bytes, allBinaries(binaries), source.encoding);
      if (!r.binary) throw new Error('الملف المرجعي يجب أن يكون ملف القنوات الثنائي المستخرج من الجهاز.');
      setCustom({ name, bytes: r.binary.template, profile: r.binary.profile }); setRefError(null); setSame(false);
    } catch (e) { setRefError((e as Error).message); }
  };

  return (
    <div className="space-y-5">
      {picking && <Modal title={device.group ? `اختر ملف ${device.group.format} من جهازك` : 'اختر الملف المرجعي'} onClose={() => setPicking(false)} footer={<Button onClick={() => input.current?.click()}>اختيار من الكمبيوتر</Button>}>
        <div className="space-y-4">
          <p className="text-muted">تُكتب قائمتك داخل نسخة منه، والملف نفسه لا يتغير.</p>
          <FolderFiles action="استخدام" onPick={(f) => applyRef(f.name, f.bytes)} />
        </div>
      </Modal>}
      <PageHead title="بوابة التصدير">يُحقن التعديل داخل ملف مستخرج من جهازك، ثم يُعاد قراءة الناتج والتحقق منه قبل إتاحة التحميل.</PageHead>
      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 space-y-5">
          <Card title="الجهاز المستهدف" action={<StatusBadge status={device.adapter.status} />}>
            <div className="space-y-4">
              <Field label="الجهاز أو الإعداد الجاهز" hint={device.adapter.note}><select className="field" value={device.id} onChange={(e) => { setDeviceId(e.target.value); setTarget(NONE); setOrigin(NONE); setSame(false); setRefAt(null); }}>{devices.map((d) => <option key={d.id} value={d.id}>{deviceLabel(d)}</option>)}</select></Field>
              {device.group ? <Notice tone="petrol" title="كل الإعدادات محددة">
                <p>{device.group.chipsets.length > 1 ? 'المعالجات' : 'المعالج'}: <Ltr>{device.group.chipsets.join(' - ')}</Ltr>{device.group.suffixes.length > 0 && <>، بأنواعها <Ltr>{device.group.suffixes.join(' - ')}</Ltr></>}. الصيغة: <Ltr>{device.group.format}</Ltr>.</p>
                <p className="text-muted">لا يلزم معالج ولا فلاش ولا رقم هاردوير؛ يُفحص تركيب الملف نفسه.</p>
              </Notice> : <>
                <Identity id="target" value={target} onChange={setTarget} device={device} />
                <p className="text-muted">تجد هذه البيانات في الجهاز من: الإعدادات، ثم الإصدار أو معلومات الجهاز.</p>
              </>}
            </div>
          </Card>
          <Card title="الملف المرجعي" action={<><Button size="sm" onClick={() => setPicking(true)}>{reference ? 'ملف مرجعي آخر' : 'رفع ملف مرجعي'}</Button><input ref={input} type="file" accept=".bin,.sdx,.abs,.fdu,.udf" className="hidden" onChange={(e) => { void pickRef(e.target.files?.[0]); e.target.value = ''; }} /></>}>
            {reference ? (
              <div className="space-y-4">
                {!custom && refs.length > 1 && <Field label="اكتب المدمج داخل نسخة من" hint={device.group ? 'يحدد الملف الذي يُكتب داخل نسخة منه. الأصلي مناسب.' : 'اختر الملف المستخرج من الجهاز المستهدف.'}><select className="field" value={refs.indexOf(reference)} onChange={(e) => { setRefAt(Number(e.target.value)); setSame(false); setOrigin(NONE); }}>{refs.map((r, i) => <option key={i} value={i}>{r.name}</option>)}</select></Field>}
                <p><Ltr className="break-all">{reference.name}</Ltr> <span className="text-muted">({num(reference.bytes.length)} بايت{custom || source.merged ? '' : '، هو الملف المفتوح في المحرر'})</span>{custom && <button type="button" className="ms-2 text-petrol-ink underline underline-offset-4" onClick={() => setCustom(null)}>إلغاء</button>}</p>
                {!device.group && <label className="flex items-start gap-2 font-medium"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={same} onChange={(e) => setSame(e.target.checked)} />استخرجتُ هذا الملف من الجهاز المستهدف نفسه</label>}
                {!device.group && !same && <div className="border-t pt-4"><p className="mb-3 text-muted">بيانات الجهاز الذي استُخرج منه الملف:</p><Identity id="origin" value={origin} onChange={setOrigin} /></div>}
              </div>
            ) : <p className="text-muted">القائمة المفتوحة جاءت من {source.label}، وهي صيغة لا تحمل بنية الجهاز. ارفع ملف القنوات المستخرج من جهازك ليتم الحقن داخله.</p>}
            {refError && <div className="mt-4"><Notice tone="bad" title="تعذّر قبول الملف المرجعي">{refError}</Notice></div>}
          </Card>
          <Checks checks={gate.checks} />
          <ConvertCard db={db} source={source} />
        </div>

        <div className="space-y-5 xl:sticky xl:top-6">
          <Card title="التعديلات على الأصل"><Changes c={changes} /></Card>
          <Card title="التصدير">
            <div className="space-y-4">
              {gate.level === 'block' && (needsOwn ? <Notice tone="warn" title={`باقي خطوة: اختر ملف ${device.group!.format} من جهازك`}>
                <p>القائمة المفتوحة من نوع {kindOf(reference)}، وهذا الجهاز يستخدم {device.group!.format}. اختر أي ملف قنوات {device.group!.format} يعمل على جهازك، وتُكتب قائمتك داخل نسخة منه. ملفك نفسه لا يتغير.</p>
                <Button className="mt-2" variant="primary" onClick={() => setPicking(true)}>اختيار ملف {device.group!.format}</Button>
              </Notice> : <Notice tone="bad" title="التصدير متوقف">{stop(gate.checks)}. التفاصيل في نتيجة الفحص.</Notice>)}
              {gate.level === 'confirm' && <Notice tone="bad" title="بيانات الجهازين غير متطابقة أو ناقصة">تحميل ملف من جهاز مختلف قد يُفقد القنوات أو يوقف الجهاز عن الإقلاع. الأسلم استخدام ملف مستخرج من جهازك نفسه.</Notice>}
              {gate.result && gate.level !== 'pass' && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1.5 size-4 accent-petrol-ink" checked={ack} onChange={(e) => setAck(e.target.checked)} />قرأت التنبيهات، ومعي نسخة من الملف الأصلي.</label>}
              {gate.result && gate.level === 'confirm' && <Field label={`اكتب ${device.model} للمتابعة`}><input className="field" dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>}
              {file.field}
              <ExportFormats db={db} source={source} stem={stemOf(file.name)} device={[{
                key: 'device', label: `ملف الجهاز (${device.model})`, ext: 'bin', note: 'للتحميل على الريسيفر', blocked: !gate.result && stop(gate.checks), waiting: ready ? undefined : 'ملف الجهاز ينتظر تأكيدك أعلاه.',
                bytes: gate.result?.bytes, name: `${source.synthetic || reference?.synthetic ? 'DEMO_NOT_FOR_DEVICE_' : ''}${file.name}`,
              }]} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
