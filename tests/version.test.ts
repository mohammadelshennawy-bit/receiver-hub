import { describe, expect, it } from 'vitest';
import { buildOf, isNewer } from '../src/core/version';

const page = (js: string, css = 'index-Cc.css') => `<html><head><script type="module" crossorigin src="./assets/${js}"></script><link rel="stylesheet" crossorigin href="./assets/${css}"></head></html>`;

describe('تحديث الموقع لنفسه', () => {
  it('ملف كود أو تنسيق جديد يعني نسخة جديدة', () => {
    const now = buildOf(page('index-Aa1_-.js'));
    expect(now).toBe('assets/index-Aa1_-.js|assets/index-Cc.css');
    expect(isNewer(now, buildOf(page('index-Bb2.js')))).toBe(true);
    expect(isNewer(now, buildOf(page('index-Aa1_-.js', 'index-Dd.css')))).toBe(true);
    expect(isNewer(now, buildOf(page('index-Aa1_-.js')))).toBe(false);
  });
  it('صفحة خطأ أو نسخة تطوير لا تُحسب تحديثًا', () => {
    expect(isNewer(buildOf(page('index-Aa.js')), buildOf('<html>502</html>'))).toBe(false);
    expect(isNewer(buildOf('<script src="/src/main.tsx">'), buildOf(page('index-Aa.js')))).toBe(false);
  });
});
