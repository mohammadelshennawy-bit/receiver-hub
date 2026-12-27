import { useRef, useState } from 'react';
import { ACCEPTED } from '../../core/formats/import';
import type { ChannelDb } from '../../core/schema';
import { useFiles } from '../../store/files';
import { useStudio, type SourceFile } from '../../store/studio';
import { useOpenFile } from '../useOpenFile';
import { fmtDate, readFile } from '../util';
import { FolderFiles } from './Folder';
import { Button, Card, Notice } from './ui';

/** نقل القائمة المفتوحة إلى جهاز من نوع آخر: تُكتب داخل نسخة من ملفه هو. */
export function ConvertCard({ db, source }: { db: ChannelDb; source: SourceFile }) {
  const { load } = useOpenFile();
  const { files, read } = useFiles();
  const openPair = useStudio((s) => s.openPair);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const use = async (name: string, bytes: Uint8Array) => {
    try {
      const { file } = await load(name, bytes);
      if (!file.source.tv && !file.source.binary) throw new Error(`«${file.source.name}» ليس ملف جهاز (${file.source.label}). اختر ملف القنوات الذي صدّره الجهاز نفسه.`);
      // الإضافة إلى ملفات الشاشات لم تُجرَّب على أجهزة، فيختارها المستخدم بنفسه
      openPair({ source: { ...source, merged: undefined }, db }, file, file.source.tv ? 'order' : 'orderadd');
      location.hash = '#studio';
    } catch (e) { setError((e as Error).message); }
  };
  const past = files.filter((f) => f.name !== source.name);
  return (
    <Card title="تصدير بصيغة جهاز آخر">
      <p className="mb-3 max-w-[70ch] text-muted">اختر ملف قنوات من الجهاز الذي تريد النقل إليه، ريسيفر أو شاشة. تُطابَق قنواته بقنواتك ويُطبَّق عليه ترتيبك، مع إضافة القنوات الناقصة إن أردت، ثم يُصدَّر بصيغته.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => input.current?.click()}>اختيار ملف الجهاز الآخر</Button>
        <input ref={input} type="file" className="hidden" aria-label="ملف الجهاز الآخر" accept={ACCEPTED} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await use(f.name, await readFile(f)); }} />
        {past.length > 0 && <select aria-label="ملف فتحته من قبل" className="field max-w-72" value="" onChange={async (e) => { const f = files.find((x) => x.id === e.target.value); const b = f && await read(f.id); if (f && b) await use(f.name, b); else setError('لم يعد الملف محفوظًا في المتصفح. اختره من جهازك.'); }}>
          <option value="">أو ملف فتحته من قبل</option>{past.map((f) => <option key={f.id} value={f.id}>{f.name} ({fmtDate(f.savedAt)})</option>)}</select>}
      </div>
      <div className="mt-3"><FolderFiles action="نقل إليه" hide={source.name} onPick={(f) => void use(f.name, f.bytes)} /></div>
      {error && <div className="mt-3"><Notice tone="bad" title="تعذّر استخدام هذا الملف">{error}</Notice></div>}
    </Card>
  );
}
