import type { ReactNode } from 'react';
import { DEFAULT_LOOK, FONTS, familyOf, MODES, PALETTES, SIZE, useLook } from '../../store/look';
import { Button, Modal, cx } from './ui';

function Option({ name, checked, onPick, className, children }: { name: string; checked: boolean; onPick: () => void; className?: string; children: ReactNode }) {
  return (
    <label className={cx('relative flex min-h-10 items-center gap-2 rounded-md border px-3 py-1.5 has-focus-visible:outline-2 has-focus-visible:outline-petrol-ink', checked ? 'border-petrol-ink bg-petrol-soft font-medium' : 'bg-surface hover:bg-petrol-soft/50', className)}>
      <input type="radio" name={name} className="size-4 shrink-0 accent-petrol-ink" checked={checked} onChange={onPick} />{children}
    </label>
  );
}
const Group = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="min-w-0"><legend className="mb-2 font-semibold">{title}</legend>{children}</fieldset>;

export function LookSettings({ onClose }: { onClose: () => void }) {
  const { font, palette, mode, size, bold, change } = useLook();
  return (
    <Modal title="المظهر" onClose={onClose} footer={<><Button variant="primary" onClick={onClose}>تم</Button><Button onClick={() => change(DEFAULT_LOOK)}>استعادة الافتراضي</Button></>}>
      <div className="space-y-6">
        <p className="text-muted">يظهر التغيير فورًا، ويُحفظ على هذا الجهاز.</p>
        <Group title="حجم الخط">
          <div className="flex items-center gap-3 max-sm:flex-wrap max-sm:justify-between">
            <Button aria-label="تصغير الخط" disabled={size <= SIZE.min} onClick={() => change({ size: size - SIZE.step })}><span className="text-sm">أ−</span></Button>
            <input type="range" aria-label="حجم الخط" aria-valuetext={`${size}%`} className="min-w-0 flex-1 accent-petrol-ink max-sm:order-last max-sm:basis-full" min={SIZE.min} max={SIZE.max} step={SIZE.step} value={size} onChange={(e) => change({ size: Number(e.target.value) })} />
            <Button aria-label="تكبير الخط" disabled={size >= SIZE.max} onClick={() => change({ size: size + SIZE.step })}><span className="text-lg">أ+</span></Button>
            <output className="w-12 text-center font-semibold tabular-nums"><bdi dir="ltr">{size}%</bdi></output>
          </div>
          <label className="mt-2 flex min-h-9 w-fit items-center gap-2"><input type="checkbox" className="size-4 accent-petrol-ink" checked={bold} onChange={(e) => change({ bold: e.target.checked })} />خط أثقل لقراءة أوضح</label>
        </Group>
        <Group title="نوع الخط">
          <div className="grid gap-2 sm:grid-cols-2">{FONTS.map((f) => (
            <Option key={f.id} name="font" checked={font === f.id} onPick={() => change({ font: f.id })}>
              <span className="min-w-0" style={{ fontFamily: familyOf(f.id) }}><span className="block">{f.name}</span><span className="block text-[0.8125rem] font-normal text-muted">قناة النيل 11766، {f.note}</span></span>
            </Option>
          ))}</div>
        </Group>
        <Group title="الإضاءة"><div className="grid grid-cols-3 gap-2 tiny:grid-cols-1">{MODES.map((m) => <Option key={m.id} name="mode" checked={mode === m.id} onPick={() => change({ mode: m.id })}>{m.name}</Option>)}</div></Group>
        <Group title="الألوان">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 tiny:grid-cols-1">{PALETTES.map((p) => (
            <Option key={p.id} name="palette" checked={palette === p.id} onPick={() => change({ palette: p.id })}>
              <span data-palette={p.id} aria-hidden className="flex shrink-0 overflow-hidden rounded border"><span className="h-5 w-3 bg-petrol" /><span className="h-5 w-3 bg-petrol-ink" /><span className="h-5 w-3 bg-ground" /></span>{p.name}
            </Option>
          ))}</div>
        </Group>
      </div>
    </Modal>
  );
}
