import { useState } from 'react';
import { FolderCog, FolderOpen, RefreshCw } from 'lucide-react';
import { normName } from '../../core/ops/classify';
import type { FolderFile } from '../../core/folder';
import { useFolder, type Saved } from '../../store/folder';
import { fmtDate, kb, num } from '../util';
import { Button, IconButton, Ltr, Modal, Notice, cx } from './ui';

const RULES = (
  <ul className="list-inside list-disc space-y-1 text-muted">
    <li>تظهر ملفات القنوات التي فيه داخل التطبيق، فتفتحها أو تقارنها مباشرة.</li>
    <li>يُحفظ فيه كل ملف تصدّره، باسم جديد دائمًا. لا يُحذف ملف من ملفاتك ولا يُستبدل.</li>
    <li>تبقى الملفات على جهازك، ولا تُرفع إلى أي مكان.</li>
  </ul>
);
const TIP = <p className="text-[0.8125rem] text-muted">يرفض المتصفح اختيار «التنزيلات» أو «المستندات» أو سطح المكتب نفسها. اختر مجلدًا بداخلها أو أنشئ واحدًا جديدًا.</p>;

/** يُطلب مرة عند أول فتح للتطبيق. */
export function FolderPrompt() {
  const { ask, pick, later, error } = useFolder();
  if (!ask) return null;
  return (
    <Modal title="حدد مجلد العمل" onClose={later} footer={<><Button variant="primary" onClick={() => void pick()}><FolderOpen className="size-4" aria-hidden />اختيار المجلد</Button><Button onClick={later}>لاحقًا</Button></>}>
      <div className="space-y-4">
        <p>اختر مجلدًا على جهازك لملفات القنوات. سيطلب المتصفح إذنك بعد اختياره.</p>
        {RULES}{TIP}
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </Modal>
  );
}

export function FolderSettings({ onClose }: { onClose: () => void }) {
  const { status, name, files, more, error, pick, unlock, forget } = useFolder();
  const has = status === 'ready' || status === 'locked';
  return (
    <Modal title="مجلد العمل" onClose={onClose} footer={status === 'unsupported' ? <Button onClick={onClose}>إغلاق</Button> : <>
      {status === 'locked' && <Button variant="primary" onClick={() => void unlock()}>السماح بفتح المجلد</Button>}
      <Button variant={has ? 'default' : 'primary'} onClick={() => void pick()}><FolderOpen className="size-4" aria-hidden />{has ? 'اختيار مجلد آخر' : 'اختيار المجلد'}</Button>
      {has && <Button variant="danger" onClick={() => void forget()}>إلغاء ربط المجلد</Button>}
    </>}>
      <div className="space-y-4">
        {status === 'unsupported' ? <Notice tone="petrol" title="متصفحك لا يدعم مجلد العمل">يعمل في Chrome وEdge على الكمبيوتر. هنا تفتح الملفات بالاختيار العادي، ويُنزّل الناتج في مجلد التنزيلات.</Notice> : <>
          {has && <p className="text-lg font-semibold wrap-anywhere"><bdi>{name}</bdi></p>}
          {status === 'ready' && !error && <p className="text-muted">ملفات القنوات فيه: {num(files.length)}{more && ' أو أكثر'}</p>}
          {status === 'locked' && <Notice tone="warn">ينتظر المتصفح إذنك لفتح هذا المجلد. لو ظهر اختيار «السماح في كل زيارة» فلن يُطلب منك مرة أخرى.</Notice>}
          {error && <Notice tone="bad">{error}</Notice>}
          {RULES}{TIP}
          {has && <p className="text-[0.8125rem] text-muted">إلغاء الربط لا يحذف المجلد ولا ملفاته.</p>}
        </>}
      </div>
    </Modal>
  );
}

/** زر المجلد في القائمة الجانبية والشريط العلوي. */
export function FolderButton({ className, compact, onClick }: { className: string; compact?: boolean; onClick: () => void }) {
  const { status, name } = useFolder();
  if (status === 'loading' || (compact && status === 'unsupported')) return null;
  const label = status === 'ready' ? name : status === 'locked' ? 'السماح بفتح المجلد' : 'مجلد العمل';
  return <button type="button" aria-label={`مجلد العمل${name ? `: ${name}` : ''}`} title={label} onClick={onClick} className={className}><FolderCog className="size-[1.125rem] shrink-0" aria-hidden /><span className={cx('truncate', compact && 'max-w-32 max-sm:hidden')}>{label}</span></button>;
}

/** ملفات المجلد مع زر لكل ملف. يعرض طلب المجلد أو الإذن إن لم يكن جاهزًا. */
export function FolderFiles({ action, onPick, hide }: { action: string; onPick: (f: { name: string; bytes: Uint8Array }) => void; hide?: string }) {
  const { status, name, files, more, error, pick, unlock, refresh, read } = useFolder();
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [lost, setLost] = useState<string | null>(null);
  if (status === 'loading' || status === 'unsupported') return null;
  if (status !== 'ready') return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-petrol-soft p-3">
      <p className="min-w-0">{status === 'locked' ? <>مجلد العمل «<bdi>{name}</bdi>» ينتظر إذنك.</> : 'حدد مجلد العمل لتظهر ملفاته هنا ويُحفظ فيه الناتج.'}</p>
      <Button onClick={() => void (status === 'locked' ? unlock() : pick())}><FolderOpen className="size-4" aria-hidden />{status === 'locked' ? 'السماح بفتحه' : 'اختيار المجلد'}</Button>
      {error && <p className="w-full text-bad">{error}</p>}
    </div>
  );
  const found = files.filter((f) => f.name !== hide && normName(f.path).includes(normName(q)));
  const open = async (f: FolderFile) => { const bytes = await read(f.path); setLost(bytes ? null : f.name); if (bytes) onPick({ name: f.name, bytes }); };
  return (
    <section aria-label="ملفات مجلد العمل">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 font-semibold wrap-anywhere">مجلد العمل: <bdi>{name}</bdi></h3>
        <IconButton label="تحديث الملفات" onClick={() => void refresh()}><RefreshCw className="size-4" /></IconButton>
        {files.length > 8 && <input type="search" className="field ms-auto max-w-60" placeholder="بحث في المجلد" aria-label="بحث في المجلد" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {error ? <Notice tone="bad">{error} <button type="button" className="underline underline-offset-4" onClick={() => void pick()}>اختيار المجلد</button></Notice>
        : !found.length ? <p className="text-muted">{q ? 'لا يوجد ملف بهذا الاسم.' : 'لا توجد ملفات قنوات أخرى في المجلد. ضع ملفاتك فيه ثم اضغط تحديث.'}</p>
          : <ul className="divide-y border-y">{found.slice(0, all ? undefined : 8).map((f) => (
            <li key={f.path} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0"><Ltr mono={false} className="wrap-anywhere">{f.path}</Ltr><span className="block text-[0.8125rem] text-muted">{fmtDate(new Date(f.modified).toISOString())}، <Ltr mono={false}>{kb(f.size)}</Ltr></span></span>
              <Button size="sm" aria-label={`${action}: ${f.name}`} onClick={() => void open(f)}>{action}</Button>
            </li>
          ))}</ul>}
      {!all && found.length > 8 && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setAll(true)}>عرض كل الملفات ({num(found.length)})</Button>}
      {more && <p className="mt-1 text-[0.8125rem] text-muted">المجلد كبير، فظهر أول 500 ملف فقط. الأفضل مجلد خاص بالقنوات.</p>}
      {lost && <p role="alert" className="mt-2 text-bad">تعذّرت قراءة <bdi>{lost}</bdi>. ربما نُقل أو حُذف.</p>}
    </section>
  );
}

export const SavedNotice = ({ saved, sha }: { saved: Saved; sha?: string }) => (
  <div role="status"><Notice tone={saved.problem ? 'warn' : 'good'} title={saved.problem ?? (saved.folder ? <>حُفظ في مجلد «<bdi>{saved.folder}</bdi>»</> : 'بدأ التنزيل')}>
    <Ltr className="block break-all">{saved.name}</Ltr>{sha && <span className="block text-[0.8125rem] break-all">SHA-256: <Ltr>{sha}</Ltr></span>}
  </Notice></div>
);
