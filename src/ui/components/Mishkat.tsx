import { useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { desktopVersion, useUpdate } from '../../store/update';
import { Button, Ltr, cx } from './ui';

/** هوية مشكاة: الشعار والاسم والعبارة. ثابتة في كل التطبيقات. */
export const Mishkat = ({ className }: { className?: string }) => (
  <a href="https://mishkatapps.github.io" target="_blank" rel="noreferrer noopener" className={cx('flex items-center gap-2.5 rounded-md', className)}>
    <img src="./mishkat.svg" alt="شعار مشكاة" className="size-11 shrink-0" />
    <span className="min-w-0 leading-tight">
      <span className="block font-semibold">مشكاة <Ltr mono={false} className="text-[0.6875rem] font-medium tracking-wide">MISHKAT APPS</Ltr></span>
      <span className="mt-1 block text-[0.75rem] opacity-85">برمجيات نافعة للهاتف والحاسب</span>
      {desktopVersion && <span className="block text-[0.6875rem] opacity-70">الإصدار <Ltr mono={false}>{desktopVersion}</Ltr></span>}
    </span>
  </a>
);

/** شريط النسخة الجديدة. يظهر فقط عندما يكون المستخدم وسط عمل لا يصح قطعه. */
export function UpdateBar() {
  const { ready, hidden, later, apply, start } = useUpdate();
  useEffect(() => start(), [start]);
  if (!ready || hidden) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-xl flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-surface p-3 text-ink shadow-lg">
      <RefreshCw className="size-5 shrink-0 text-petrol-ink" aria-hidden />
      <p className="min-w-0 flex-1 basis-56"><span className="block font-semibold">نسخة جديدة من التطبيق جاهزة</span><span className="block text-[0.8125rem] text-muted">قائمتك المفتوحة محفوظة وتعود كما هي، لكن خطوات التراجع تُمسح.</span></p>
      <span className="flex gap-2"><Button variant="primary" onClick={apply}>تحديث الآن</Button><Button onClick={later}>لاحقًا</Button></span>
    </div>
  );
}
