import { readFileSync } from 'node:fs';
import { z } from 'zod';

const source = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  type: z.enum(['rss', 'github-releases', 'json', 'msf-templates', 'msf-library', 'msf-receivers']),
  url: z.string(),
  trust: z.enum(['official', 'community']),
  enabled: z.boolean().default(true),
  /** تنزيل الملفات المرتبطة مباشرة لحساب SHA-256 والحجم فقط. لا تُحفظ ولا يُعاد نشرها. */
  hashFiles: z.boolean().default(false),
  /** نوع كل ما في هذا المصدر عندما يكون قسمًا متخصصًا */
  kind: z.enum(['channels', 'tv', 'firmware']).optional(),
  /** لنوع msf-library: مجلدات المكتبة. depth = 1 يفحص المجلدات الفرعية أيضًا */
  folders: z.array(z.object({ id: z.number().int(), kind: z.enum(['channels', 'tv', 'firmware']), brand: z.string().optional(), depth: z.number().int().min(0).max(2).default(0) }).strict()).optional(),
  /** لنوع msf-receivers: أرقام صفحات الأجهزة في الموسوعة */
  receivers: z.array(z.number().int().positive()).optional(),
  maxPages: z.number().int().positive().default(30),
  /** لنوع json: أسماء الحقول داخل كل عنصر */
  fields: z.object({ list: z.string().default('items'), title: z.string().default('title'), url: z.string().default('url'), date: z.string().default('date') }).optional(),
}).strict().refine((s) => s.type === 'github-releases' ? /^[\w.-]+\/[\w.-]+$/.test(s.url) : s.url.startsWith('https://'), 'رابط https، أو owner/repo لنوع github-releases');

export type Source = z.infer<typeof source>;
export const loadSources = (path = 'config/sources.json'): Source[] => {
  const { sources } = z.object({ sources: z.array(source) }).parse(JSON.parse(readFileSync(path, 'utf8')));
  if (new Set(sources.map((s) => s.id)).size !== sources.length) throw new Error('معرّف مصدر مكرر في sources.json');
  if (sources.some((s) => s.type === 'msf-library' && !s.folders?.length)) throw new Error('msf-library يحتاج folders');
  if (sources.some((s) => s.type === 'msf-receivers' && !s.receivers?.length)) throw new Error('msf-receivers يحتاج receivers');
  return sources.filter((s) => s.enabled);
};
