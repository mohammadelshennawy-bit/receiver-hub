import { useRef, useState, type DragEvent } from 'react';
import { ArrowLeftRight, FileUp } from 'lucide-react';
import { ACCEPTED } from '../../core/formats/import';
import { demoFile, DEMO_FILE_NAME, demoNewerFile } from '../../data/demo';
import { useFiles } from '../../store/files';
import { useFolder } from '../../store/folder';
import { pairProblem, useStudio } from '../../store/studio';
import { useOpenFile } from '../useOpenFile';
import { fmtDate, readFile } from '../util';
import { Button, Ltr, Notice, cx } from './ui';

export interface PickedFile { name: string; bytes: Uint8Array }

function Slot({ title, hint, value, onPick, onDropMany }: { title: string; hint: string; value: PickedFile | null; onPick: (f: PickedFile) => void; onDropMany: (f: File[]) => void }) {
  const { files, read } = useFiles();
  const folder = useFolder();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [lost, setLost] = useState(false);
  const take = async (list: File[]) => { if (list.length > 1) onDropMany(list); else if (list[0]) { setLost(false); onPick({ name: list[0].name, bytes: await readFile(list[0]) }); } };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); };
  return (
    <section aria-label={title} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      className={cx('flex min-w-0 flex-col items-center gap-2.5 rounded-lg border-2 px-4 py-6 text-center', over ? 'border-dashed border-coral bg-petrol-soft' : value ? 'border-petrol-ink bg-surface' : 'border-dashed bg-sunken')}>
      <h3 className="text-lg font-semibold">{title}</h3>
      {value ? <p className="font-medium wrap-anywhere"><Ltr mono={false}>{value.name}</Ltr></p> : <p className="max-w-[36ch] text-muted">{hint}</p>}
      <Button onClick={() => input.current?.click()}><FileUp className="size-4" aria-hidden />{value ? 'تغيير الملف' : 'اختيار ملف'}</Button>
      <input ref={input} type="file" multiple className="hidden" aria-label={title} accept={ACCEPTED} onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {folder.files.length > 0 && <select aria-label={`${title}: ملف من مجلد العمل`} className="field max-w-72" value="" onChange={async (e) => { const f = folder.files.find((x) => x.path === e.target.value); const bytes = f && await folder.read(f.path); if (f && bytes) { setLost(false); onPick({ name: f.name, bytes }); } else setLost(true); }}>
        <option value="">من مجلد {folder.name}</option>{folder.files.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}</select>}
      {files.length > 0 && <select aria-label={`${title}: ملف فتحته من قبل`} className="field max-w-72" value="" onChange={async (e) => { const f = files.find((x) => x.id === e.target.value); const bytes = f && await read(f.id); if (f && bytes) { setLost(false); onPick({ name: f.name, bytes }); } else setLost(true); }}>
        <option value="">أو ملف فتحته من قبل</option>{files.map((f) => <option key={f.id} value={f.id}>{f.name} ({fmtDate(f.savedAt)})</option>)}</select>}
      {lost && <p className="text-bad">لم يعد الملف موجودًا. اختره من جهازك.</p>}
    </section>
  );
}

/** فتح ملفين معًا: الأصلي والجديد. */
export function PairPicker({ initial, onDone }: { initial?: PickedFile[]; onDone?: () => void }) {
  const { load } = useOpenFile();
  const openPair = useStudio((s) => s.openPair);
  const [a, setA] = useState<PickedFile | null>(initial?.[0] ?? null);
  const [b, setB] = useState<PickedFile | null>(initial?.[1] ?? null);
  const [error, setError] = useState<string | null>(null);
  const both = async (list: File[]) => { const [x, y] = await Promise.all(list.slice(0, 2).map(async (f) => ({ name: f.name, bytes: await readFile(f) }))); setA(x); setB(y); };
  const go = async (x: PickedFile, y: PickedFile, synthetic = false) => {
    const one = async (title: string, f: PickedFile) => { try { return (await load(f.name, f.bytes, { synthetic })).file; } catch (e) { throw new Error(`${title}: ${(e as Error).message}`); } };
    try {
      const original = await one('الملف الأصلي', x), latest = await one('الملف الجديد', y);
      const problem = pairProblem(original.source, latest.source);
      if (problem) throw new Error(problem);
      openPair(original, latest);
      onDone?.();
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="space-y-4">
      <div className="grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Slot title="الأصلي" hint="ملفك المرتب الذي تعمل به الآن." value={a} onPick={setA} onDropMany={(f) => void both(f)} />
        <Button variant="ghost" className="self-center justify-self-center" disabled={!a && !b} onClick={() => { setA(b); setB(a); }}><ArrowLeftRight className="size-4" aria-hidden />تبديل</Button>
        <Slot title="الجديد" hint="الملف الأحدث الذي نزّلته أو أخرجته من جهاز آخر." value={b} onPick={setB} onDropMany={(f) => void both(f)} />
      </div>
      {error && <Notice tone="bad" title="تعذّر فتح الملفين">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={!a || !b} onClick={() => void go(a!, b!)}>فتح الملفين ومقارنتهما</Button>
        <Button onClick={() => void go({ name: DEMO_FILE_NAME, bytes: demoFile() }, { name: 'DEMO_newer_nilesat.bin', bytes: demoNewerFile() }, true)}>تجربة بملفين نموذجيين</Button>
      </div>
    </div>
  );
}
