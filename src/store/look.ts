import { create } from 'zustand';

/** مظهر التطبيق: اختيار المستخدم، محفوظ في متصفحه. */
export const FONTS = [
  { id: 'plex', name: 'IBM Plex', family: "'IBM Plex Sans Arabic'", note: 'الافتراضي' },
  { id: 'cairo', name: 'القاهرة (Cairo)', family: "'Cairo'", note: 'عريض وواضح' },
  { id: 'tajawal', name: 'تجوال (Tajawal)', family: "'Tajawal'", note: 'خفيف ومضغوط' },
  { id: 'almarai', name: 'المراعي (Almarai)', family: "'Almarai'", note: 'بسيط ومستدير' },
  { id: 'kufi', name: 'نوتو كوفي', family: "'Noto Kufi Arabic'", note: 'هندسي' },
  { id: 'naskh', name: 'نوتو نسخ', family: "'Noto Naskh Arabic'", note: 'مثل الكتب' },
  { id: 'system', name: 'خط الجهاز', family: "'Segoe UI', Tahoma", note: 'المثبت على جهازك' },
] as const;
export const PALETTES = [
  { id: 'petrol', name: 'بترولي' }, { id: 'blue', name: 'أزرق' }, { id: 'violet', name: 'بنفسجي' }, { id: 'graphite', name: 'رمادي' }, { id: 'contrast', name: 'تباين عالٍ' },
] as const;
export const MODES = [{ id: 'auto', name: 'مثل الجهاز' }, { id: 'light', name: 'فاتح' }, { id: 'dark', name: 'داكن' }] as const;
export const SIZE = { min: 80, max: 150, step: 10, normal: 100 };

export interface Look { font: (typeof FONTS)[number]['id']; palette: (typeof PALETTES)[number]['id']; mode: (typeof MODES)[number]['id']; size: number; bold: boolean }
export const DEFAULT_LOOK: Look = { font: 'plex', palette: 'petrol', mode: 'auto', size: SIZE.normal, bold: false };

/** قيمة محفوظة تالفة أو من نسخة أخرى تعود إلى الافتراضي. */
export function sanitizeLook(x: unknown): Look {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const pick = <T extends string>(list: readonly { id: T }[], v: unknown, d: T) => list.find((i) => i.id === v)?.id ?? d;
  const n = Number(o.size);
  return {
    font: pick(FONTS, o.font, DEFAULT_LOOK.font), palette: pick(PALETTES, o.palette, DEFAULT_LOOK.palette), mode: pick(MODES, o.mode, DEFAULT_LOOK.mode),
    size: n ? Math.min(SIZE.max, Math.max(SIZE.min, Math.round(n / SIZE.step) * SIZE.step)) : SIZE.normal, bold: o.bold === true,
  };
}
export const familyOf = (id: Look['font']) => `${FONTS.find((f) => f.id === id)!.family}, 'Segoe UI', Tahoma, sans-serif`;

const KEY = 'receiver-hub/look';
const load = () => { try { return sanitizeLook(JSON.parse(localStorage.getItem(KEY) ?? '')); } catch { return DEFAULT_LOOK; } };

/** كل المقاسات بوحدة rem، فتغيير حجم الجذر يكبّر النص والمسافات معًا. */
export function applyLook(l: Look, root = document.documentElement) {
  root.dataset.theme = l.mode;
  root.dataset.palette = l.palette;
  root.dataset.bold = String(l.bold);
  root.style.setProperty('--c-font', familyOf(l.font));
  root.style.fontSize = l.size === 100 ? '' : `${l.size}%`;
}

export const useLook = create<Look & { change(p: Partial<Look>): void }>((set, get) => ({
  ...load(),
  change(p) {
    const { font, palette, mode, size, bold } = { ...get(), ...p };
    const next = sanitizeLook({ font, palette, mode, size, bold });
    set(next);
    applyLook(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* تصفح خاص: يسري حتى إغلاق الصفحة */ }
  },
}));
/** ارتفاع صف في الجداول الطويلة، يتبع حجم الخط. اللمس يحتاج صفًا أعلى. */
export function useRowHeight(px: number) {
  const size = useLook((s) => s.size);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return Math.round(((touch ? Math.max(40, px) : px) * size) / 100);
}
