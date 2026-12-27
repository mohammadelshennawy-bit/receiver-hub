import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Search, ShieldAlert, ShieldX, X } from 'lucide-react';
import type { AdapterStatus } from '../../profiles/device';
import { STATUS_LABEL } from '../../profiles/device';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** المصطلحات التقنية والترددات وأسماء الملفات: دائمًا من اليسار لليمين داخل النص العربي. */
export const Ltr = ({ children, className, mono = true }: { children: ReactNode; className?: string; mono?: boolean }) => (
  <bdi dir="ltr" className={cx(mono && 'font-mono text-[0.93em]', 'tabular-nums', className)}>{children}</bdi>
);

type Variant = 'primary' | 'default' | 'ghost' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-coral-fill text-white border-transparent hover:brightness-110',
  default: 'bg-surface text-ink border-line hover:bg-petrol-soft',
  ghost: 'bg-transparent text-ink border-transparent hover:bg-petrol-soft',
  danger: 'bg-surface text-bad border-line hover:bg-bad-soft',
};
export function Button({ variant = 'default', className, size = 'md', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button type="button" {...p} className={cx(
      'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap tiny:shrink tiny:whitespace-normal transition-colors disabled:opacity-45 disabled:hover:bg-transparent',
      size === 'sm' ? 'min-h-8 px-2.5 text-[0.8125rem] pointer-coarse:min-h-10' : 'min-h-10 px-4', VARIANT[variant], className)} />
  );
}
export const IconButton = ({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => (
  <button type="button" aria-label={label} title={label} {...p}
    className={cx('inline-grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-petrol-soft hover:text-ink disabled:opacity-35 pointer-coarse:size-10', className)} />
);

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'petrol';
const TONE: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted ring-1 ring-inset ring-line', good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', petrol: 'bg-petrol-soft text-petrol-ink',
};
export const Badge = ({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) => (
  <span className={cx('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.8125rem] leading-5 font-medium whitespace-nowrap tiny:whitespace-normal', TONE[tone], className)}>{children}</span>
);

const STATUS_TONE: Record<AdapterStatus, Tone> = { full: 'good', experimental: 'warn', 'needs-template': 'petrol' };
export const StatusBadge = ({ status }: { status: AdapterStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="block cursor-auto">
    <span className="mb-1 block text-[0.8125rem] font-medium text-muted">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[0.8125rem] text-muted">{hint}</span>}
  </label>
);

/** خانة بحث بزر يمسح النص. Escape يمسحه أيضًا. */
export function SearchInput({ value, onChange, className, ...p }: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; 'aria-label'?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className={cx('relative block', className)}>
      <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input {...p} ref={ref} className="field ps-8! pe-10!" value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }} />
      {value && <IconButton label="مسح البحث" className="absolute end-0.5 top-1/2 -translate-y-1/2" onClick={(e) => { e.preventDefault(); onChange(''); ref.current?.focus(); }}><X className="size-4" /></IconButton>}
    </span>
  );
}

export const Card = ({ title, action, children, className, pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) => (
  <section className={cx('min-w-0 rounded-lg border bg-surface', className)}>
    {title && (
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-base font-semibold">{title}</h2>{action}
      </header>
    )}
    <div className={pad ? 'p-4' : ''}>{children}</div>
  </section>
);

export const PageHead = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div className="max-w-[68ch]">
      <h1 className="text-2xl font-semibold leading-tight">{title}</h1>
      {children && <p className="mt-1 text-muted">{children}</p>}
    </div>
    {action}
  </div>
);

const NOTICE = { good: CircleCheck, warn: ShieldAlert, bad: ShieldX, petrol: CircleAlert, neutral: CircleAlert } as const;
export function Notice({ tone, title, children }: { tone: Tone; title?: ReactNode; children?: ReactNode }) {
  const Icon = NOTICE[tone];
  return (
    <div role={tone === 'bad' ? 'alert' : undefined} className={cx('flex gap-2.5 rounded-md p-3', TONE[tone])}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 break-words">{title && <p className="font-semibold">{title}</p>}{children && <div className="text-ink">{children}</div>}</div>
    </div>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="px-4 py-10 text-center"><p className="font-medium">{title}</p>{children && <div className="mx-auto mt-1 max-w-[52ch] text-muted">{children}</div>}</div>
);

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className={cx('m-auto max-h-[90dvh] overflow-hidden w-[calc(100%-2rem)] rounded-lg border bg-surface p-0 text-ink backdrop:bg-black/55', wide ? 'max-w-4xl' : 'max-w-lg')}>
      <div className="flex max-h-[calc(90dvh-2px)] flex-col">
        <header className="flex items-center justify-between border-b px-4 py-2.5"><h2 className="text-lg font-semibold">{title}</h2><IconButton label="إغلاق" onClick={onClose}><X className="size-5" /></IconButton></header>
        <div className="overflow-auto p-4">{children}</div>
        {footer && <footer className="flex flex-wrap gap-2 border-t p-3">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b">
      {items.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cx('-mb-px min-h-10 border-b-2 px-3 font-medium whitespace-nowrap', value === k ? 'border-coral text-ink' : 'border-transparent text-muted hover:text-ink')}>{label}</button>
      ))}
    </div>
  );
}
