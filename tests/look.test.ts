import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, PALETTES, sanitizeLook } from '../src/store/look';

const css = readFileSync('src/index.css', 'utf8');
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--c-([\w-]+): light-dark\((#\w+), (#\w+)\)/g)].map((m) => [m[1], [m[2], m[3]]]));
const block = (sel: string) => vars(css.slice(css.indexOf(sel)).split('}')[0]);
const base = block(':root, [data-palette] {');
const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('المظهر', () => {
  it('قيمة تالفة تعود للافتراضي، والحجم داخل الحدود', () => {
    expect(sanitizeLook(null)).toEqual(DEFAULT_LOOK);
    expect(sanitizeLook({ font: 'x', palette: 'blue', size: 900 })).toEqual({ ...DEFAULT_LOOK, palette: 'blue', size: 150 });
    expect(sanitizeLook({ size: 10 }).size).toBe(80);
  });
  it.each(PALETTES.map((p) => p.id))('النص مقروء في ثيم %s فاتحًا وداكنًا', (id) => {
    const c = { ...base, ...(id === 'petrol' ? {} : block(`[data-palette='${id}'] {`)) };
    const weak: string[] = [];
    for (const m of [0, 1]) for (const [text, on] of [['ink', ['ground', 'surface', 'sunken', 'petrol-soft']], ['muted', ['ground', 'surface', 'sunken', 'petrol-soft', 'good-soft', 'bad-soft', 'warn-soft', 'info-soft']], ['petrol-ink', ['surface', 'petrol-soft']], ['good', ['surface', 'good-soft']], ['bad', ['surface', 'bad-soft']], ['warn', ['surface', 'warn-soft']], ['info', ['surface', 'info-soft']]] as const)
      for (const bg of on) { const r = ratio(c[text][m], c[bg][m]); if (r < 4.5) weak.push(`${text}/${bg}/${m ? 'dark' : 'light'} ${r.toFixed(2)}`); }
    expect(weak).toEqual([]);
  });
});
