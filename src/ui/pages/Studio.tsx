import { restamp } from '../../core/ops/filename';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { FileUp, Redo2, Save, Undo2, X } from 'lucide-react';
import { ACCEPTED } from '../../core/formats/import';
import type { TextEncodingName } from '../../core/encoding';
import { demoFile, DEMO_FILE_NAME, stressFile } from '../../data/demo';
import { toJson } from '../../core/formats/generic';
import { useFolder, type Saved } from '../../store/folder';
import { useFiles } from '../../store/files';
import { useStudio } from '../../store/studio';
import { Button, Card, Field, IconButton, Ltr, Modal, Notice, PageHead, Tabs, cx } from '../components/ui';
import { FolderFiles, SavedNotice } from '../components/Folder';
import { ChannelsTab } from '../components/ChannelsTab';
import { PairPicker, type PickedFile } from '../components/PairPicker';
import { MergeTab } from '../components/MergeTab';
import { SatSelect } from '../components/SatSelect';
import { TvSettings } from '../components/TvSettings';
import { TranspondersTab } from '../components/TranspondersTab';
import { useOpenFile } from '../useOpenFile';
import { channelsText, fileStamp, fmtDate, num, readFile } from '../util';

const ENCODINGS: [TextEncodingName | '', string][] = [['', 'تلقائي'], ['utf-8', 'UTF-8'], ['utf-16le', 'UTF-16'], ['windows-1256', 'Windows-1256'], ['iso-8859-6', 'ISO-8859-6'], ['latin1', 'Latin-1']];

type OpenMode = 'one' | 'pair';
/** ملف واحد للتعديل، أو ملفان معًا للمقارنة والدمج */
function ImportPanel({ onDone }: { onDone?: () => void }) {
  const [mode, setMode] = useState<OpenMode>('one');
  const [dropped, setDropped] = useState<PickedFile[]>();
  return (
    <div className="space-y-4">
      <Tabs value={mode} onChange={(m) => { setMode(m); setDropped(undefined); }} items={[['one', 'فتح ملف واحد'], ['pair', 'فتح ملفين: الأصلي والجديد']]} />
      {mode === 'one' ? <SingleImport onDone={onDone} onPair={(f) => { setDropped(f); setMode('pair'); }} /> : <PairPicker initial={dropped} onDone={onDone} />}
    </div>
  );
}

function SingleImport({ onDone, onPair }: { onDone?: () => void; onPair: (f: PickedFile[]) => void }) {
  const { run, error } = useOpenFile();
  const { files, read, remove } = useFiles();
  const [over, setOver] = useState(false);
  const [encoding, setEncoding] = useState<TextEncodingName | ''>('');
  const input = useRef<HTMLInputElement>(null);
  const take = async (list: File[]) => {
    if (list.length > 1) return onPair(await Promise.all(list.slice(0, 2).map(async (f) => ({ name: f.name, bytes: await readFile(f) }))));
    const f = list[0];
    if (f && await run(f.name, await readFile(f), { encoding: encoding || undefined })) onDone?.();
  };
  const demo = async (bytes: Uint8Array, name: string) => { if (await run(name, bytes, { synthetic: true })) onDone?.(); };
  const reopen = async (id: string, name: string) => { const b = await read(id); if (b ? await run(name, b) : (await remove(id), false)) onDone?.(); };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); };
  return (
    <div className="space-y-4">
      <FolderFiles action="فتح" onPick={async (f) => { if (await run(f.name, f.bytes, { encoding: encoding || undefined })) onDone?.(); }} />
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={cx('grid justify-items-center gap-3 rounded-lg border-2 border-dashed px-4 py-10 text-center', over ? 'border-coral bg-petrol-soft' : 'bg-sunken')}>
        <FileUp className="size-9 text-petrol-ink" aria-hidden />
        <p className="text-lg font-semibold">أسقط ملف القنوات هنا، أو ملفين للمقارنة</p>
        <Button variant="primary" onClick={() => input.current?.click()}>اختيار ملف</Button>
        <input ref={input} type="file" multiple className="hidden" accept={ACCEPTED} onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <p className="max-w-[62ch] text-muted">ريسيفر: <Ltr>.bin</Ltr> (Sunplus db15) و<Ltr>.sdx</Ltr> النصي. شاشات: LG <Ltr>.TLL</Ltr>، وSamsung <Ltr>.zip .scm</Ltr>، وSony <Ltr>sdb.xml</Ltr>، وToshiba وHisense <Ltr>servicelist.db channel.db</Ltr>، وTCL <Ltr>.tar</Ltr>، وTornado وUnionaire <Ltr>DVBS_Program.csv</Ltr>. نقل ونسخ: <Ltr>.csv .xml .json</Ltr>. الملف المضغوط <Ltr>.zip</Ltr> يُفتح مباشرة، و<Ltr>.rar</Ltr> يحتاج فك ضغطه أولًا.</p>
      </div>
      {error && <Notice tone="bad" title={<>تعذّر فتح <bdi>{error.name}</bdi></>}>{error.message}</Notice>}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44"><Field label="ترميز الأسماء"><select className="field" value={encoding} onChange={(e) => setEncoding(e.target.value as TextEncodingName | '')}>{ENCODINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field></div>
        <Button onClick={() => void demo(demoFile(), DEMO_FILE_NAME)}>تجربة بقائمة نموذجية</Button>
        <Button onClick={() => void demo(stressFile(), 'DEMO_4500_channels.bin')}>تجربة بـ 4500 قناة</Button>
      </div>
      {files.length > 0 && (
        <div>
          <h3 className="mb-1 font-semibold">ملفات فتحتها من قبل</h3>
          <p className="text-muted">محفوظة في هذا المتصفح فقط، ومنها تعيد فتح النسخة الأصلية قبل أي تعديل.</p>
          <ul className="mt-2 divide-y border-y">{files.slice(0, 10).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0"><Ltr className="break-all">{f.name}</Ltr><span className="block text-[0.8125rem] text-muted">{channelsText(f.channels)}، فُتح {fmtDate(f.savedAt)}</span></span>
              <span className="flex items-center gap-1"><Button size="sm" onClick={() => void reopen(f.id, f.name)}>فتح</Button><IconButton label={`حذف ${f.name} من المتصفح`} onClick={() => void remove(f.id)}><X className="size-4" /></IconButton></span>
            </li>
          ))}</ul>
        </div>
      )}
    </div>
  );
}

export function Studio() {
  const { db, source, past, future, undo, redo, close, ready, tab, setTab } = useStudio();
  const [importing, setImporting] = useState(false);
  const [closing, setClosing] = useState(false);
  const put = useFolder((s) => s.save);
  const [saved, setSaved] = useState<{ db: typeof db; file: Saved } | null>(null);
  // نسخة عمل كاملة، بألوان الدمج، يُعاد فتحها هنا. ملف الجهاز يخرج من بوابة التصدير وحدها.
  const saveCopy = async () => {
    if (!db || !source) return;
    const stem = source.name.replace(/\.[^.]+$/, '');
    setSaved({ db, file: await put(toJson(db), `${restamp(stem, fileStamp())}_work.json`, { mime: 'application/json' }) });
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, textarea, select, dialog')) return;
      const k = e.key.toLowerCase();
      if (e.code === 'KeyZ' || k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (e.code === 'KeyY' || k === 'y') { e.preventDefault(); redo(); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [undo, redo]);
  const tv = useMemo(() => db?.channels.filter((c) => c.kind === 'tv').length ?? 0, [db]);

  if (!db || !source) {
    return (
      <div>
        <PageHead title="محرر القنوات">افتح ملف القنوات المستخرج من الريسيفر أو الشاشة. الملف الأصلي لا يتغير، والتعديل يُحفظ في نسخة جديدة عند التصدير.</PageHead>
        {ready && <Card><ImportPanel /></Card>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="text-xl font-semibold wrap-anywhere"><bdi>{source.name}</bdi></h1>
          <p className="text-muted"><bdi>{source.label}</bdi>. تلفزيون <Ltr>{num(tv)}</Ltr>، راديو <Ltr>{num(db.channels.length - tv)}</Ltr>، ترددات <Ltr>{num(db.transponders.length)}</Ltr>{source.tv?.model && <>، موديل <Ltr>{source.tv.model}</Ltr></>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <IconButton label={past.length ? `تراجع عن: ${past.at(-1)!.label}` : 'لا شيء للتراجع عنه'} disabled={!past.length} onClick={undo}><Undo2 className="size-5" /></IconButton>
          <IconButton label={future.length ? `إعادة: ${future[0].label}` : 'لا شيء لإعادته'} disabled={!future.length} onClick={redo}><Redo2 className="size-5" /></IconButton>
          <Button onClick={() => void saveCopy()} title="نسخة عمل كاملة تعيد فتحها هنا وتكمل التعديل"><Save className="size-4" aria-hidden />حفظ</Button>
          <Button onClick={() => setImporting(true)}>فتح ملف آخر</Button>
          <a href="#export" className="inline-flex min-h-10 items-center rounded-md bg-coral-fill px-4 font-medium text-white hover:brightness-110">معاينة وتصدير</a>
          <IconButton label="إغلاق الملف" onClick={() => setClosing(true)}><X className="size-5" /></IconButton>
        </div>
      </div>
      {saved && saved.db === db && <div><SavedNotice saved={saved.file} /><p className="mt-1 text-[0.8125rem] text-muted">هذه نسخة عمل تفتحها هنا وتكمل عليها. لملف يُحمَّل على الجهاز استخدم «معاينة وتصدير».</p></div>}
      {source.synthetic && <Notice tone="warn">قائمة نموذجية للتجربة. توزيع القنوات على الترددات توضيحي، فلا تحمّل ملفها على جهاز.</Notice>}
      {source.tv?.notes.map((n) => <Notice key={n} tone="petrol">{n}</Notice>)}
      {source.tv && <TvSettings format={source.tv.format} />}
      <SatSelect />
      <Tabs value={tab} onChange={(t) => setTab(t)} items={[['channels', 'القنوات'], ['tps', 'الترددات'], ['merge', 'المقارنة والدمج']]} />
      {tab === 'channels' && <ChannelsTab />}
      {tab === 'tps' && <TranspondersTab />}
      {tab === 'merge' && <MergeTab />}
      {importing && <Modal wide title="فتح ملف آخر" onClose={() => setImporting(false)}>{past.length > 0 && <div className="mb-4"><Notice tone="warn">سيحل الملف الجديد محل القائمة الحالية وتعديلاتها. صدّرها أولًا إن كنت تحتاجها.</Notice></div>}<ImportPanel onDone={() => setImporting(false)} /></Modal>}
      {closing && (
        <Modal title="إغلاق الملف" onClose={() => setClosing(false)} footer={<><Button variant="danger" onClick={() => { close(); setClosing(false); }}>إغلاق وحذف الجلسة</Button><Button onClick={() => setClosing(false)}>رجوع</Button></>}>
          <p>ستُحذف القائمة المفتوحة وتعديلاتها ({num(past.length)}) من هذا المتصفح. ملفك الأصلي على الجهاز لا يتأثر.</p>
        </Modal>
      )}
    </div>
  );
}
