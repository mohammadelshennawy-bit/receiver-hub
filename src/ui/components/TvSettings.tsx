import { useState } from 'react';
import { TV_GUIDE } from '../../data/tv';
import type { TvFormatId } from '../../core/tv';
import { Notice } from './ui';

export const guideOf = (f: TvFormatId) => TV_GUIDE.find((g) => g.formats.includes(f));

/** تنبيه بإعدادات الشاشة عند فتح ملفها. يُطوى بعد قراءته ويبقى متاحًا. */
export function TvSettings({ format }: { format: TvFormatId }) {
  const key = `receiver-hub/tv-seen/${format}`;
  const [open] = useState(() => { try { return !localStorage.getItem(key); } catch { return true; } });
  const g = guideOf(format);
  if (!g) return null;
  return (
    <Notice tone="warn" title="اضبط هذه الإعدادات في الشاشة حتى يعمل ملفها">
      <details open={open} onToggle={(e) => { if (!e.currentTarget.open) try { localStorage.setItem(key, '1'); } catch { /* تصفح خاص */ } }}>
        <summary className="font-medium">{g.brand}: {g.settings.length} إعدادات</summary>
        <ul className="mt-2 space-y-2">{g.settings.map((s) => <li key={s.do}><span className="font-medium">{s.do}</span><span className="block text-muted">{s.why}</span></li>)}</ul>
      </details>
    </Notice>
  );
}
