import { useEffect, useState } from 'react';
import { sha256Hex } from '../../core/bytes';
import { toCsv, toJson, toM3u, toXml } from '../../core/formats/generic';
import { writeSatcoDx } from '../../core/formats/satcodx';
import type { ChannelDb } from '../../core/schema';
import { useFolder, type Saved } from '../../store/folder';
import type { SourceFile } from '../../store/studio';
import { channelsText, num } from '../util';
import { SavedNotice } from './Folder';
import { Button, Ltr, Notice, cx } from './ui';

/** ملف الجهاز: لا يُصدَّر إلا بعد اجتياز الفحص والإقرار. */
export interface DeviceFormat { key: string; label: string; ext: string; note: string; blocked: string | false; waiting?: string; bytes?: Uint8Array; name: string; into?: string }
interface Plain { key: string; label: string; ext: string; note: string; mime?: string; make: () => string | Uint8Array }

const plain = (db: ChannelDb, source: SourceFile): Plain[] => [
  { key: 'json', label: 'JSON', ext: 'json', note: 'نسخة عمل كاملة، تعيد فتحها هنا وتكمل', mime: 'application/json', make: () => toJson(db) },
  { key: 'csv', label: 'CSV', ext: 'csv', note: 'جدول يفتحه Excel', mime: 'text/csv', make: () => toCsv(db) },
  { key: 'xml', label: 'XML', ext: 'xml', note: 'نقل إلى برامج أخرى', mime: 'application/xml', make: () => toXml(db) },
  { key: 'm3u', label: 'M3U', ext: 'm3u', note: 'قائمة تشغيل SAT>IP', mime: 'audio/x-mpegurl', make: () => toM3u(db) },
  ...(source.format === 'satcodx' ? [{ key: 'sdx', label: 'SatcoDX', ext: 'sdx', note: 'نفس صيغة الملف المفتوح', make: () => writeSatcoDx(db.channels).bytes }] : []),
];

/** اختيار صيغة أو أكثر وتصديرها معًا. */
export function ExportFormats({ db, source, stem, device }: { db: ChannelDb; source: SourceFile; stem: string; device: DeviceFormat[] }) {
  const { status, name: folder, save } = useFolder();
  const [on, setOn] = useState<Set<string>>(() => new Set([device[0].key]));
  const [done, setDone] = useState<(Saved & { sha?: string })[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const others = plain(db, source);
  const picked = [...device.filter((d) => !d.blocked), ...others].filter((x) => on.has(x.key));
  const waiting = device.find((d) => on.has(d.key) && !d.blocked && d.waiting)?.waiting;
  // نتيجة تصدير سابق لا تخص القائمة بعد تعديلها
  useEffect(() => { setDone([]); setErrors([]); }, [db]);
  const run = async () => {
    setBusy(true);
    const ok: (Saved & { sha?: string })[] = [], bad: string[] = [];
    for (const f of picked) {
      try {
        if ('make' in f) ok.push(await save(f.make(), `${stem}${device.some((d) => d.ext === f.ext) ? '_list' : ''}.${f.ext}`, { mime: f.mime }));
        else if (f.bytes) ok.push({ ...(await save(f.bytes, f.name, { into: f.into })), sha: await sha256Hex(f.bytes) });
      } catch (e) { bad.push(`${f.label}: ${(e as Error).message}`); }
    }
    setDone(ok); setErrors(bad); setBusy(false);
  };
  const row = (x: DeviceFormat | Plain, blocked: string | false = false) => (
    <li key={x.key}><label className={cx('flex items-start gap-2 rounded-md border px-3 py-2', blocked ? 'opacity-55' : on.has(x.key) ? 'border-petrol-ink bg-petrol-soft' : 'hover:bg-petrol-soft/50')}>
      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-petrol-ink" disabled={!!blocked} checked={!blocked && on.has(x.key)} onChange={() => setOn((s) => { const n = new Set(s); if (!n.delete(x.key)) n.add(x.key); return n; })} />
      <span className="min-w-0"><span className="font-medium">{x.label} <Ltr className="text-muted">.{x.ext}</Ltr></span><span className="block text-[0.8125rem] text-muted">{blocked ? `متوقف: ${blocked}` : x.note}</span></span>
    </label></li>
  );
  const n = picked.length;
  return (
    <div className="space-y-3">
      <fieldset><legend className="mb-2 font-medium">الصيغ المطلوبة</legend>
        <ul className="space-y-1.5">{device.map((d) => row(d, d.blocked))}{others.map((x) => row(x))}</ul>
      </fieldset>
      <p className="text-[0.8125rem] text-muted">{device.length > 1 ? 'ملف الشاشة وحده' : 'ملف الجهاز وحده'} يُحمَّل على الجهاز، والباقي للنسخ والنقل. {channelsText(db.channels.length)} في كل ملف.</p>
      {waiting && <p className="text-warn">{waiting}{n > 1 && ' أو ألغِ اختياره لتصدير الباقي.'}</p>}
      <Button variant="primary" className="w-full" disabled={!n || !!waiting || busy} onClick={() => void run()}>{busy ? 'يجري الحفظ…' : `${status === 'ready' ? 'حفظ' : 'تحميل'} ${n > 1 ? `${num(n)} ${n === 2 ? 'ملفين' : n <= 10 ? 'ملفات' : 'ملفًا'}`.replace('2 ملفين', 'ملفين') : 'الملف'}`}</Button>
      <p className="text-[0.8125rem] text-muted wrap-anywhere">{status === 'ready' ? <>في مجلد «<bdi>{folder}</bdi>»، ولا يُستبدل ملف موجود.</> : n > 1 ? 'في مجلد التنزيلات. قد يطلب المتصفح السماح بتنزيل عدة ملفات.' : 'في مجلد التنزيلات.'}</p>
      {errors.map((e) => <Notice key={e} tone="bad" title="لم تُصدَّر هذه الصيغة">{e}</Notice>)}
      {done.map((s) => <SavedNotice key={s.name} saved={s} sha={s.sha} />)}
    </div>
  );
}
