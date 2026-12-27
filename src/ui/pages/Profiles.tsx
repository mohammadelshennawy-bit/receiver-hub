import { deviceLabel } from '../../profiles/pick';
import { useMemo, useRef, useState } from 'react';
import { importFile } from '../../core/formats/import';
import type { BinaryProfile } from '../../core/binary/profile';
import { BUILTIN_BINARY, BUILTIN_DEVICES, parseProfileJson } from '../../profiles/registry';
import { allBinaries, allDevices, useApp } from '../../store/app';
import { CloudCard } from '../components/CloudCard';
import { Badge, Button, Card, Ltr, Notice, PageHead, cx, type Tone } from '../components/ui';
import { download, readFile } from '../util';

const NEW_DEVICE = {
  id: 'nova-model', priority: 50, manufacturer: 'Nova', model: 'MODEL', aliases: [], variants: [{ chipset: '1506T', flashMB: 4 }], hardwareIds: [], knownUnits: [],
  softwareFamilies: [], server: 'غير محدد', remote: 'غير محدد', channelExtensions: ['.bin'], hevc: false,
  adapter: { id: 'template-injection', status: 'needs-template', binaryProfiles: ['sunplus-db15'], hardwareTested: false, note: '' },
  safety: { requireChipsetMatch: true, requireFlashMatch: true, requireHardwareId: true }, notes: [], sources: [],
};
const NEW_BINARY = { ...BUILTIN_BINARY[0], id: 'my-format', name: 'صيغة جديدة' };
const pretty = (x: unknown) => JSON.stringify(x, null, 2);

export function Profiles() {
  const app = useApp();
  const devices = useMemo(() => allDevices(app.devices), [app.devices]);
  const binaries = useMemo(() => allBinaries(app.binaries), [app.binaries]);
  const [text, setText] = useState(() => pretty(devices[0]));
  const [active, setActive] = useState(`device:${devices[0].id}`);
  const [msg, setMsg] = useState<{ tone: Tone; title: string; lines?: string[] } | null>(null);
  const testInput = useRef<HTMLInputElement>(null);
  const loadInput = useRef<HTMLInputElement>(null);
  const isCustom = (kind: 'device' | 'binary', id: string) => (kind === 'device' ? app.devices : app.binaries).some((x) => x.id === id);
  const pick = (kind: 'device' | 'binary', p: { id: string }) => { setActive(`${kind}:${p.id}`); setText(pretty(p)); setMsg(null); };
  const [kind, id] = active.split(':') as ['device' | 'binary', string];

  const save = () => {
    const r = parseProfileJson(text);
    if (!r.ok) { setMsg({ tone: 'bad', title: 'لم يُحفظ', lines: r.errors.slice(0, 8) }); return; }
    if (r.value.kind === 'device') {
      const missing = r.value.profile.adapter.binaryProfiles.filter((b) => !binaries.some((x) => x.id === b));
      if (missing.length) { setMsg({ tone: 'bad', title: 'لم يُحفظ', lines: [`صيغة ثنائية غير مسجلة: ${missing.join(', ')}`] }); return; }
    }
    app.saveProfile(r.value);
    setActive(`${r.value.kind}:${r.value.profile.id}`);
    setMsg({ tone: 'good', title: 'حُفظ ملف التعريف في هذا المتصفح' });
  };
  const test = async (f?: File) => {
    if (!f) return;
    const r = parseProfileJson(text);
    if (!r.ok || r.value.kind !== 'binary') { setMsg({ tone: 'bad', title: 'الاختبار متاح لملف تعريف ثنائي صالح', lines: r.ok ? [] : r.errors.slice(0, 8) }); return; }
    try {
      const res = importFile(f.name, await readFile(f), [r.value.profile as BinaryProfile]);
      if (!res.binary) throw new Error('لم يتطابق الملف مع هذه الصيغة.');
      const c = res.binary.info.counts;
      setMsg({ tone: 'good', title: `قُرئ الملف: ${c.tv} تلفزيون، ${c.radio} راديو، ${c.transponders} تردد`, lines: res.db.channels.slice(0, 6).map((x) => x.name) });
    } catch (e) { setMsg({ tone: 'bad', title: 'لم يُقرأ الملف', lines: [(e as Error).message] }); }
  };
  const restore = async (f?: File) => {
    if (!f) return;
    try { app.importLocal(JSON.parse(await f.text())); setMsg({ tone: 'good', title: 'استُعيدت الإعدادات' }); } catch { setMsg({ tone: 'bad', title: 'الملف ليس نسخة إعدادات صالحة' }); }
  };
  const item = (k: 'device' | 'binary', p: { id: string }, label: string) => (
    <li key={k + p.id}><button type="button" aria-pressed={active === `${k}:${p.id}`} onClick={() => pick(k, p)} className={cx('flex min-h-10 w-full items-center justify-between gap-2 rounded px-2.5 text-start', active === `${k}:${p.id}` ? 'bg-petrol-soft font-medium' : 'hover:bg-sunken')}><bdi className="truncate">{label}</bdi>{isCustom(k, p.id) && <Badge tone="petrol">مخصص</Badge>}</button></li>
  );
  return (
    <div className="space-y-5">
      <PageHead title="ملفات التعريف">أضف جهازًا أو صيغة جديدة بملف JSON. لإتاحتها لكل المستخدمين ضع الملف في <Ltr>src/profiles</Ltr> ثم انشر.</PageHead>
      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="space-y-5">
          <Card title="الأجهزة" pad={false} action={<Button size="sm" onClick={() => pick('device', NEW_DEVICE)}>جديد</Button>}><ul className="p-2">{devices.map((d) => item('device', d, deviceLabel(d)))}</ul></Card>
          <Card title="الصيغ الثنائية" pad={false} action={<Button size="sm" onClick={() => pick('binary', NEW_BINARY)}>جديد</Button>}><ul className="p-2">{binaries.map((b) => item('binary', b, b.name))}</ul></Card>
        </div>
        <div className="min-w-0 space-y-5">
          <Card title="محرر JSON" action={<Badge>{kind === 'device' ? 'ملف تعريف جهاز' : 'ملف تعريف ثنائي'}</Badge>}>
            <textarea aria-label="محتوى ملف التعريف" dir="ltr" spellCheck={false} className="field min-h-[28rem] font-mono text-[0.8125rem] leading-6" value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" onClick={save}>تحقق وحفظ</Button>
              {kind === 'binary' && <><Button onClick={() => testInput.current?.click()}>اختبار على ملف</Button><input ref={testInput} type="file" className="hidden" onChange={(e) => { void test(e.target.files?.[0]); e.target.value = ''; }} /></>}
              <Button onClick={() => download(text, `${id}.json`, 'application/json')}>تنزيل JSON</Button>
              {isCustom(kind, id) && <Button variant="danger" onClick={() => { app.removeProfile(kind, id); pick(kind, (kind === 'device' ? BUILTIN_DEVICES : BUILTIN_BINARY).find((x) => x.id === id) ?? (kind === 'device' ? BUILTIN_DEVICES[0] : BUILTIN_BINARY[0])); }}>{(kind === 'device' ? BUILTIN_DEVICES : BUILTIN_BINARY).some((x) => x.id === id) ? 'الرجوع للأصل المدمج' : 'حذف'}</Button>}
            </div>
            {msg && <div className="mt-3"><Notice tone={msg.tone} title={msg.title}>{!!msg.lines?.length && <ul>{msg.lines.map((l) => <li key={l}><bdi>{l}</bdi></li>)}</ul>}</Notice></div>}
          </Card>
          <Card title="نسخة احتياطية محلية"><p className="mb-3 text-muted">تشمل ملفات التعريف المخصصة وتنبيهات المتابعة. القوائم تُحفظ من بوابة التصدير بصيغة JSON.</p>
            <div className="flex flex-wrap gap-2"><Button onClick={() => download(pretty(app.exportLocal()), 'receiver-hub-settings.json', 'application/json')}>تصدير الإعدادات</Button><Button onClick={() => loadInput.current?.click()}>استعادة</Button><input ref={loadInput} type="file" accept=".json" className="hidden" onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = ''; }} /></div></Card>
          <CloudCard />
        </div>
      </div>
    </div>
  );
}
