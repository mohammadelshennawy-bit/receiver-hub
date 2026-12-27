import { deviceLabel } from '../../profiles/pick';
import { useMemo, useState } from 'react';
import { TV_BRANDS, TV_GUIDE, TV_UNSUPPORTED } from '../../data/tv';
import { itemText, matchesDevice } from '../../core/follow';
import { allDevices, useApp } from '../../store/app';
import { FollowBar } from '../components/Follow';
import type { DeviceProfile } from '../../profiles/device';
import { Badge, Card, Empty, Ltr, Notice, PageHead, StatusBadge, cx } from '../components/ui';

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (<><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{children}</dd></>);
const list = (xs: string[], empty = 'غير محدد') => (xs.length ? <Ltr>{xs.join(' / ')}</Ltr> : empty);

export function Devices() {
  const custom = useApp((s) => s.devices);
  const updates = useApp((s) => s.updates);
  const devices = useMemo(() => allDevices(custom), [custom]);
  const [q, setQ] = useState('');
  const [id, setId] = useState(devices[0].id);
  const shown = devices.filter((d) => [d.manufacturer, d.model, ...d.aliases, ...d.variants.map((v) => v.chipset), ...d.softwareFamilies].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const d = devices.find((x) => x.id === id) ?? devices[0];
  return (
    <div>
      <PageHead title="الأجهزة والشاشات">بيانات كل جهاز وحالة محوله. الحقول المكتوب فيها «غير محدد» لم يؤكدها مصدر، فتُدخلها أنت من شاشة معلومات الجهاز.</PageHead>
      <div className="mb-5"><FollowBar scope={false} /></div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="space-y-2">
          <input className="field" aria-label="بحث في الأجهزة" placeholder="بحث بالموديل أو المعالج" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="space-y-1.5">
            {shown.map((x) => (
              <li key={x.id}><button type="button" onClick={() => setId(x.id)} aria-pressed={x.id === d.id}
                className={cx('w-full rounded-md border p-3 text-start', x.id === d.id ? 'border-petrol-ink bg-petrol-soft' : 'bg-surface hover:bg-petrol-soft/50')}>
                <span className="block font-semibold"><bdi>{deviceLabel(x)}</bdi></span>
                <span className="mt-1 flex flex-wrap items-center gap-2"><StatusBadge status={x.adapter.status} />{x.variants.length > 0 && <Ltr className="text-muted">{[...new Set(x.variants.map((v) => v.chipset))].join(' ')}</Ltr>}</span>
              </button></li>
            ))}
          </ul>
          {!shown.length && <Empty title="لا جهاز بهذا الاسم"><a className="underline" href="#profiles">أضف ملف تعريف له</a></Empty>}
        </div>
        <DeviceDetail d={d} related={(['exact', 'near'] as const).flatMap((m) => (updates?.items ?? []).filter((u) => u.kind !== 'tv' && matchesDevice(d, itemText(u), u.kind === 'channels') === m).slice(0, 5).map((u) => ({ ...u, near: m === 'near' })))} />
      </div>
      <section className="mt-8 space-y-4">
        <h2 className="text-xl font-semibold">الشاشات</h2>
        <p className="max-w-[70ch] text-muted">تُحرَّر قنوات الشاشة بنفس المحرر: افتح الملف المُصدَّر منها، رتّبه، ثم أعده إليها. جُرّبت القراءة والكتابة على ملفات حقيقية من شاشات، ما عدا <Ltr>DVBS_Program.csv</Ltr> وبعض ملفات <Ltr>sdb.xml</Ltr> الحديثة. ولم يُجرَّب أي ملف معدّل على شاشة فعلية.</p>
        <Card title="هل شاشتي مدعومة؟" pad={false}>
          <p className="max-w-[75ch] px-4 pt-3 text-muted">الماركة وحدها لا تكفي، فموديلات الماركة الواحدة تختلف. صدّر ملف القنوات من شاشتك إلى فلاشة، وقارن اسمه بالقائمة، أو افتحه في المحرر مباشرة وسيتعرف عليه.</p>
          <ul className="mt-2 grid divide-y border-t md:grid-cols-2 md:divide-y-0 xl:grid-cols-3">{TV_BRANDS.map((b) => (
            <li key={b.name} className="border-b px-4 py-3">
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{b.ar} <Ltr mono={false} className="font-normal text-muted">{b.name}</Ltr></span>{b.formats.length ? <Badge tone="good">لها محرر</Badge> : <Badge>حسب ملف الموديل</Badge>}</div>
              {b.formats.length > 0 && <p className="flex flex-wrap gap-x-3">{[...new Set(b.formats.map((f) => TV_GUIDE.find((g) => g.formats.includes(f))!.file))].map((f) => <Ltr key={f}>{f}</Ltr>)}</p>}
              <p className="text-[0.8125rem] text-muted">{b.where}.{b.note && ` ${b.note}`}</p>
            </li>
          ))}</ul>
        </Card>
        <h3 className="pt-2 text-lg font-semibold">الصيغ وطريقة النقل</h3>
        <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {TV_GUIDE.map((g) => (
            <Card key={g.brand + g.range} title={<bdi>{g.brand}</bdi>}>
              <p className="font-medium">{g.range}</p>
              <dl className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1"><Row k="الملف"><Ltr className="break-all">{g.file}</Ltr></Row><Row k="التعديل">{g.edits}</Row></dl>
              <details className="mt-3"><summary className="font-medium text-petrol-ink">إخراج الملف من الشاشة</summary><ol className="mt-1 list-inside list-decimal space-y-1">{g.save.map((x) => <li key={x}>{x}</li>)}</ol></details>
              <details className="mt-1"><summary className="font-medium text-petrol-ink">إعادته إلى الشاشة</summary><ol className="mt-1 list-inside list-decimal space-y-1">{g.load.map((x) => <li key={x}>{x}</li>)}</ol></details>
              <details className="mt-1"><summary className="font-medium text-petrol-ink">إعدادات مطلوبة في الشاشة</summary><ul className="mt-1 list-inside list-disc space-y-1">{g.settings.map((x) => <li key={x.do}>{x.do}</li>)}</ul></details>
              {g.note && <p className="mt-3 text-muted">{g.note}</p>}
            </Card>
          ))}
        </div>
        <p className="text-muted">لا يوجد لها محرر بعد: {TV_UNSUPPORTED}</p>
      </section>
    </div>
  );
}

function DeviceDetail({ d, related }: { d: DeviceProfile; related: { id: string; title: string; url: string; near: boolean }[] }) {
  const s = d.safety;
  const chips = d.group ? [...d.group.chipsets, ...d.group.suffixes] : [...new Set(d.variants.map((v) => v.chipset))];
  return (
    <div className="space-y-5">
      <Card title={<bdi>{deviceLabel(d)}</bdi>} action={<StatusBadge status={d.adapter.status} />}>
        <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 max-sm:grid-cols-1 max-sm:gap-y-0 max-sm:[&_dd]:mb-2.5">
          <Row k="الشركة المصنعة"><Ltr mono={false}>{d.manufacturer}</Ltr></Row>
          <Row k="المعالج">{chips.length ? list(chips) : 'غير مؤكد من مصدر عام'}</Row>
          <Row k="حجم الفلاش">{d.variants.length ? list([...new Set(d.variants.map((v) => `${v.flashMB}MB`))]) : d.group ? 'غير مطلوب لملف القنوات' : 'غير محدد'}</Row>
          <Row k="رقم الهاردوير">{d.group && !d.hardwareIds.length ? 'غير مطلوب لملف القنوات' : list(d.hardwareIds, 'يُدخل من شاشة معلومات الجهاز')}</Row>
          <Row k="نوع السوفت">{list(d.softwareFamilies)}</Row>
          <Row k="السيرفر">{d.server}</Row>
          <Row k="الريموت">{d.remote}</Row>
          <Row k="امتدادات القنوات">{list(d.channelExtensions)}</Row>
          <Row k="H.265 / HEVC">{d.hevc ? 'مدعوم' : 'غير مدعوم أو غير مؤكد'}</Row>
          <Row k="المحول"><Ltr>{d.adapter.id}</Ltr><span className="block text-muted">{d.adapter.note}</span></Row>
        </dl>
      </Card>
      {d.variants.length > 0 && (
        <Card title="النسخ المعروفة" pad={false}>
          <div className="overflow-x-auto"><table className="w-full">
            <thead className="border-b"><tr><th className="th">المعالج</th><th className="th">الفلاش</th><th className="th">ملاحظة</th></tr></thead>
            <tbody className="divide-y">{d.variants.map((v) => <tr key={v.chipset + v.flashMB}><td className="td"><Ltr>{v.chipset}</Ltr></td><td className="td"><Ltr>{v.flashMB}MB</Ltr></td><td className="td text-muted">{v.note ? <bdi>{v.note}</bdi> : '—'}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}
      {d.knownUnits.length > 0 && (
        <Card title="قراءات من أجهزة فعلية" pad={false}>
          <div className="overflow-x-auto"><table className="w-full">
            <thead className="border-b"><tr><th className="th">H/W</th><th className="th">S/W</th><th className="th">F/W</th><th className="th">تاريخ البناء</th><th className="th">المصدر</th></tr></thead>
            <tbody className="divide-y">{d.knownUnits.map((u, i) => <tr key={i}>{[u.hardwareId, u.software, u.firmware, u.buildDate].map((v, k) => <td key={k} className="td whitespace-nowrap"><Ltr>{v ?? '—'}</Ltr></td>)}<td className="td text-muted">{u.source}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}
      <Card title="قواعد الأمان قبل التصدير">
        <ul className="list-disc space-y-1 ps-5">
          <li>{s.requireChipsetMatch ? 'يجب أن يطابق المعالج معالج الجهاز الذي استُخرج منه الملف المرجعي.' : 'اختلاف المعالج يظهر كتحذير فقط.'}</li>
          <li>{s.requireFlashMatch ? 'يجب أن يطابق حجم الفلاش.' : 'اختلاف الفلاش يظهر كتحذير فقط.'}</li>
          <li>{s.requireHardwareId ? 'غياب رقم الهاردوير أو اختلافه يتطلب كتابة اسم الموديل للمتابعة.' : 'رقم الهاردوير اختياري.'}</li>
          {s.maxChannels && <li>الحد الأقصى <Ltr>{s.maxChannels}</Ltr> قناة{s.maxTransponders && <> و<Ltr>{s.maxTransponders}</Ltr> تردد</>}.</li>}
        </ul>
        {d.notes.length > 0 && <div className="mt-4"><Notice tone="petrol">{d.notes.map((n) => <p key={n}>{n}</p>)}</Notice></div>}
        {d.sources.length > 0 && <p className="mt-3 text-muted">المصادر: {d.sources.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="me-2 underline" dir="ltr">[{i + 1}] {new URL(u).hostname}</a>)}</p>}
      </Card>
      {([[false, 'تحديثات هذا الموديل'], [true, 'من نفس الماركة أو العائلة']] as const).map(([near, title]) => {
        const list = related.filter((r) => r.near === near);
        return list.length > 0 && <Card key={title} title={title}>{near && <p className="mb-2 text-warn">لموديلات أخرى غالبًا. لا تحمّلها على جهازك قبل مطابقة الموديل والمعالج.</p>}<ul className="space-y-1.5">{list.map((r) => <li key={r.id}><a className="underline-offset-4 hover:underline" href={r.url} target="_blank" rel="noreferrer noopener"><bdi className="break-all">{r.title}</bdi></a></li>)}</ul></Card>;
      })}
    </div>
  );
}
