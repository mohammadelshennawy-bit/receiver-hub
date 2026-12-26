import { createHash } from 'node:crypto';
import type { UpdateItem } from '../../src/core/updates';

export type Candidate = Omit<UpdateItem, 'id' | 'detectedAt' | 'previousVersion'>;

/** نفس الصفحة بروابط مختلفة شكلًا: نحذف معاملات التتبع والجلسة والجزء بعد #. */
export function canonicalUrl(url: string): string {
  const u = new URL(url);
  u.hash = '';
  u.protocol = 'https:';
  u.hostname = u.hostname.replace(/^www\./, '');
  for (const k of [...u.searchParams.keys()]) if (/^(utm_.*|s|sid|phpsessid|fbclid|m|ref|goto)$/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.href.replace(/\/$/, '');
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const deviceKey = (i: Pick<UpdateItem, 'brand' | 'model' | 'chipset' | 'kind' | 'sourceId'>) => (i.model || i.chipset ? [i.brand, i.model, i.chipset, i.kind, i.sourceId].join('|') : null);

/**
 * يعيد الجديد فقط. الصفحة المعروفة لا تُحسب جديدة إلا إذا تغيّرت بصمة الملف،
 * أو (عند غياب البصمة) تغيّر عنوانها أو إصدارها.
 */
export function detectNew(known: UpdateItem[], candidates: Candidate[], now: string): UpdateItem[] {
  const all = [...known].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
  const added: UpdateItem[] = [];
  for (const c of candidates) {
    const url = canonicalUrl(c.url);
    const pool = [...added, ...all];
    // الملف نفسه منشور في أكثر من صفحة
    if (c.sha256 && pool.some((k) => k.sha256 === c.sha256)) continue;
    const page = pool.find((k) => canonicalUrl(k.url) === url);
    if (page) {
      const changed = c.sha256 && page.sha256 ? c.sha256 !== page.sha256 : squash(c.title) !== squash(page.title) || (c.version ?? '') !== (page.version ?? '');
      if (!changed) continue;
    }
    // ملفات المكتبة لها أسماء مستقلة، فلا يُستنتج «إصدار سابق» من مجرد تشابه الجهاز
    const key = c.folder ? null : deviceKey(c);
    const prev = page ?? (key ? pool.find((k) => deviceKey(k) === key && k.version && k.version !== c.version) : undefined);
    added.push({ ...c, id: hash(`${url}|${c.sha256 ?? `${squash(c.title)}|${c.version ?? ''}`}`), detectedAt: now, previousVersion: prev?.version !== c.version ? prev?.version : undefined });
  }
  return added;
}
