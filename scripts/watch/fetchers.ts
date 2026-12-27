import { createHash } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import type { LibraryItem, UpdateKind } from '../../src/core/updates';
import type { Source } from './config';

export interface RawItem { title: string; context?: string; folder?: string; kind?: UpdateKind; brand?: string; url: string; publishedAt?: string; fileUrl?: string; size?: number; sha256?: string }

export const USER_AGENT = 'ReceiverHubWatcher/1.0';
const MAX_FILE = 40 * 1024 * 1024;

export async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(30_000), redirect: 'follow' });
      if (r.ok) return r;
      if (attempt >= 2 || (r.status < 500 && r.status !== 429)) throw Object.assign(new Error(`HTTP ${r.status}`), { final: true });
    } catch (e) { if (attempt >= 2 || (e as { final?: boolean }).final) throw e; }
    await new Promise((ok) => setTimeout(ok, 2000 * 2 ** attempt));
  }
}

/** robots.txt مبسّط: مجموعة User-agent: * مع أطول قاعدة مطابقة. */
export function robotsAllows(txt: string, path: string): boolean {
  let applies = false;
  let inAgents = false;
  let best = { len: -1, allow: true };
  for (const line of txt.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const [key, val] = [m[1].toLowerCase(), m[2].trim()];
    if (key === 'user-agent') { applies = (inAgents && applies) || val === '*' || USER_AGENT.toLowerCase().startsWith(val.toLowerCase()); inAgents = true; continue; }
    inAgents = false;
    if (!applies || !val) continue;
    const re = new RegExp('^' + val.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$$/, '\u0000').replace(/\$/g, '\\$').replace('\u0000', '$'));
    if (re.test(path) && (val.length > best.len || (val.length === best.len && key === 'allow'))) best = { len: val.length, allow: key === 'allow' };
  }
  return best.allow;
}
/** Crawl-delay للمجموعة العامة بالثواني، بحد أقصى دقيقة. */
export function crawlDelay(txt: string): number {
  let applies = false;
  let inAgents = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') { applies = (inAgents && applies) || m[2].trim() === '*'; inAgents = true; continue; }
    inAgents = false;
    if (applies && key === 'crawl-delay') return Math.min(60, Number(m[2]) || 0);
  }
  return 0;
}
/** يحوّل البايتات إلى نص حسب ترويسة HTTP ثم إعلان XML أو HTML. المنتديات العربية القديمة تستخدم windows-1256. */
export function decodeBody(b: Uint8Array, contentType = ''): string {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 1024));
  const label = /<\?xml[^>]*encoding=["']([\w-]+)/i.exec(head)?.[1] ?? /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try { return new TextDecoder(label).decode(b); } catch { return new TextDecoder().decode(b); }
}
const nextSlot = new Map<string, number>();
/** طلب صفحة مع احترام robots.txt والمهلة التي يحددها الموقع بين الطلبات. */
async function page(url: string): Promise<string> {
  await assertAllowed(url);
  const { origin } = new URL(url);
  const delay = crawlDelay(await robots.get(origin)!) * 1000;
  const wait = (nextSlot.get(origin) ?? Date.now() + delay) - Date.now();
  if (delay && wait > 0) await new Promise((ok) => setTimeout(ok, wait));
  try { const r = await get(url); return decodeBody(new Uint8Array(await r.arrayBuffer()), r.headers.get('content-type') ?? ''); } finally { nextSlot.set(origin, Date.now() + delay); }
}
const robots = new Map<string, Promise<string>>();
async function assertAllowed(url: string) {
  const u = new URL(url);
  // غياب robots.txt (404) يعني السماح؛ وتعذّر الوصول إليه يُعامل كذلك لأن الطلب التالي سيفشل بنفسه
  if (!robots.has(u.origin)) robots.set(u.origin, get(`${u.origin}/robots.txt`).then((r) => r.text()).catch(() => ''));
  if (!robotsAllows(await robots.get(u.origin)!, u.pathname + u.search)) throw new Error('robots.txt لا يسمح بفحص هذا المسار');
}

const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const text = (x: unknown): string => (typeof x === 'object' && x ? String((x as Record<string, unknown>)['#text'] ?? '') : String(x ?? '')).trim();
const iso = (x: unknown) => { const t = Date.parse(text(x)); return Number.isNaN(t) ? undefined : new Date(t).toISOString(); };
const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; } };

export function parseFeed(xml: string): RawItem[] {
  const d = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', processEntities: true, htmlEntities: true }).parse(xml) as Record<string, any>;
  const rss = d.rss?.channel ?? d['rdf:RDF'];
  if (!rss && !d.feed) throw new Error('الرد ليس RSS أو Atom');
  const items: RawItem[] = rss
    ? arr<any>(rss.item).map((i) => ({ title: text(i.title), url: safeUrl(text(i.link) || text(i.guid)), publishedAt: iso(i.pubDate ?? i['dc:date']), context: arr<any>(i.category).map(text).join(' '), fileUrl: safeUrl(i.enclosure?.['@url'] ?? '') || undefined }))
    : arr<any>(d.feed.entry).map((e) => ({ title: text(e.title), url: safeUrl(arr<any>(e.link).find((l) => !l['@rel'] || l['@rel'] === 'alternate')?.['@href'] ?? ''), publishedAt: iso(e.published ?? e.updated) }));
  return items.filter((i) => i.title && i.url);
}

const strip = (h: string) => new XMLParser({ htmlEntities: true, processEntities: true, ignoreAttributes: true }).parse(`<x>${h.replace(/<[^>]+>/g, ' ').replace(/</g, '&lt;')}</x>`).x;
const plain = (h: string) => String(strip(h) ?? '').replace(/\s+/g, ' ').trim();

/** صفحة «أحدث ملفات القنوات»: بطاقة لكل جهاز يُجدَّد ملفها في مكانه. */
export function parseTemplates(html: string, base: string): Pick<LibraryItem, 'title' | 'aliases' | 'group' | 'url' | 'updatedAt'>[] {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  return [...html.matchAll(/<a class="fcard" href="([^"]+)" data-s="([^"]*)" data-chip="([^"]*)">[\s\S]*?<b>([\s\S]*?)<\/b><span class="meta">([\s\S]*?)<\/span>/g)].map((m) => {
    const title = plain(m[4]);
    const aliases = plain(m[2]);
    const at = /(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(m[5]);
    return {
      title, aliases, url: new URL(plain(m[1]), base).href,
      group: /^\s*شاش(?:[ةه]|ات)(?=\s|$)/.test(title) || /^(toshiba|samsung|lg|sony|tornado)$/i.test(m[3]) ? 'tv' : m[3] || 'other-hd',
      updatedAt: /بتاريخ اليوم/.test(m[5]) ? today : at ? `${at[1]}-${at[2].padStart(2, '0')}-${at[3].padStart(2, '0')}` : undefined,
    };
  });
}
export async function fetchTemplates(s: Source) {
  const items = parseTemplates(await page(s.url), s.url);
  if (!items.length) throw new Error('تغيّر شكل الصفحة ولم تُقرأ أي بطاقة');
  return items;
}

const UNIT: Record<string, number> = { بايت: 1, كيلوبايت: 1024, كيلو: 1024, KB: 1024, ميجا: 1048576, ميجابايت: 1048576, MB: 1048576, جيجا: 1073741824, GB: 1073741824 };
export function parseFolder(html: string, base: string): { title: string; folders: { id: number; name: string }[]; files: RawItem[] } {
  const folders: { id: number; name: string }[] = [];
  const files: RawItem[] = [];
  for (const m of html.matchAll(/<a class="msf-name[^"]*" href="([^"]+)">([\s\S]*?)<\/a>([\s\S]*?)(?=<a class="msf-name|$)/g)) {
    const url = new URL(plain(m[1]), base);
    const name = plain(m[2]);
    const sub = url.searchParams.get('f');
    if (sub) { folders.push({ id: Number(sub), name }); continue; }
    if (!url.pathname.endsWith('/file.php')) continue;
    const meta = plain(/<div class="msf-meta">([\s\S]*?)<\/div>/.exec(m[3])?.[1] ?? '');
    const size = /([\d.]+)\s*(بايت|كيلوبايت|كيلو|ميجابايت|ميجا|جيجا|KB|MB|GB)/.exec(meta);
    const at = /(20\d\d)\/(\d\d)\/(\d\d)/.exec(meta);
    files.push({ title: name, url: url.href, size: size ? Math.round(Number(size[1]) * UNIT[size[2]]) : undefined, publishedAt: at ? `${at[1]}-${at[2]}-${at[3]}T00:00:00.000Z` : undefined });
  }
  return { title: plain(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '').split(' — ')[0], folders, files };
}
type LibraryEntry = Pick<LibraryItem, 'title' | 'aliases' | 'group' | 'url' | 'updatedAt'>;
const day = (s: string) => { const m = /(20\d\d)\/(\d\d)\/(\d\d)/.exec(s); return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined; };
const FILE_THREAD = /^\s*(?:[اأ]حدث\s+)?(?:ملف|ملفات|سوفت|سوفتات)\s/;

/**
 * صفحة جهاز في موسوعة الريسيفرات: ملف القنوات المتجدد، والسوفتات، والفلاشات، ومواضيع المنتدى.
 * الصفحة تعرض أيضًا فلاشات ماركات أخرى «نفس البوردة»، وتُستبعد لأنها ليست لهذا الجهاز.
 */
export function parseReceiver(html: string, base: string): { library: LibraryEntry | null; items: RawItem[] } {
  // منشور العضو نص حر بداخله أي HTML
  const t = html.replace(/<details class="dv-post">[\s\S]*?<\/details>/g, '');
  const name = plain(/<h1>([\s\S]*?)<\/h1>/.exec(t)?.[1] ?? '').replace(/^ريسيفر\s+/, '');
  if (!name || !t.includes('class="dv"')) throw new Error('تغيّر شكل صفحة الجهاز');
  const url = new URL(plain(/<link rel="canonical" href="([^"]+)"/.exec(t)?.[1] ?? base), base).href;
  const chips = plain(/<div class="dv-chips">([\s\S]*?)<\/div>/.exec(t)?.[1] ?? '');
  const latest = [...t.matchAll(/<article class="dv-th[\s\S]*?<\/small>/g)].map((m) => day(plain(m[0]))).filter((d) => d !== undefined).sort().at(-1);
  const library = latest ? { title: `ملفات قنوات ${name}`, aliases: chips, group: /sunplus/i.test(chips) ? 'sunplus-hd' : 'other-hd', url, updatedAt: latest } : null;

  const items: RawItem[] = [];
  const context = `${name} ${chips}`;
  const software = /<section class="dv-box" id="software">([\s\S]*?)<\/section>/.exec(t)?.[1] ?? '';
  for (const m of [...software.matchAll(/<b>([\s\S]*?)<\/b><small>([\s\S]*?)<\/small>/g)]) {
    const title = plain(m[1]);
    const at = day(m[2]);
    // التنزيل يتطلب دخول العضو، فالرابط لقسم السوفت في الصفحة. المعامل يميز الملفات عن بعضها فقط
    const u = new URL(url);
    u.searchParams.set('soft', title);
    u.hash = 'software';
    items.push({ title, url: u.href, publishedAt: at && `${at}T00:00:00.000Z`, kind: 'firmware', folder: `موسوعة الريسيفرات / ${name}`, context });
  }
  for (const m of t.matchAll(/<a class="dv-r" href="([^"]+)">([\s\S]*?)<\/a>/g)) {
    const u = new URL(plain(m[1]), base);
    const title = plain(/<b>([\s\S]*?)<\/b>/.exec(m[2])?.[1] ?? '');
    if (u.pathname.startsWith('/dumps/') && !m[2].includes('نفس البوردة')) items.push({ title: `فلاشة ${title}`, url: u.href, kind: 'firmware', context });
    else if (u.pathname.endsWith('/showthread.php') && FILE_THREAD.test(title)) items.push({ title, url: u.href });
  }
  return { library, items };
}
export async function fetchReceivers(s: Source): Promise<{ library: LibraryEntry[]; items: RawItem[] }> {
  const pages = [];
  for (const id of s.receivers!) pages.push(parseReceiver(await page(`${s.url}${id}`), s.url));
  return { library: pages.flatMap((p) => p.library ?? []), items: pages.flatMap((p) => p.items) };
}
async function fetchLibrary(s: Source): Promise<RawItem[]> {
  const out: RawItem[] = [];
  const queue = s.folders!.map((f) => ({ ...f, path: '' }));
  const seen = new Set<number>();
  let read = 0;
  while (queue.length && read < s.maxPages) {
    const f = queue.shift()!;
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    read++;
    const p = parseFolder(await page(`${s.url}?f=${f.id}`), s.url);
    const path = [f.path, p.title].filter(Boolean).join(' / ');
    out.push(...p.files.map((x) => ({ ...x, kind: f.kind, brand: f.brand, folder: path, context: path })));
    if (f.depth > 0) queue.push(...p.folders.map((x) => ({ ...x, kind: f.kind, brand: f.brand, depth: f.depth - 1, path })));
  }
  if (queue.length) console.warn(`  ${s.id}: بقي ${queue.length} مجلد خارج حد ${s.maxPages} صفحة`);
  return out;
}

export async function fetchSource(s: Source): Promise<RawItem[]> {
  if (s.type === 'github-releases') {
    const token = process.env.GITHUB_TOKEN;
    const r = await get(`https://api.github.com/repos/${s.url}/releases?per_page=20`, { accept: 'application/vnd.github+json', ...(token && { authorization: `Bearer ${token}` }) });
    return ((await r.json()) as any[]).filter((x) => !x.draft).map((x) => ({
      title: `${s.name} ${x.name || x.tag_name}`, url: x.html_url, publishedAt: x.published_at, size: x.assets?.[0]?.size,
      sha256: /^sha256:([0-9a-f]{64})$/.exec(x.assets?.[0]?.digest ?? '')?.[1],
    }));
  }
  if (s.type === 'msf-library') return fetchLibrary(s);
  const body = await page(s.url);
  if (s.type === 'rss') return parseFeed(body).map((x) => ({ ...x, kind: s.kind }));
  const f = { list: 'items', title: 'title', url: 'url', date: 'date', ...s.fields };
  const j = JSON.parse(body);
  return arr<any>(Array.isArray(j) ? j : j[f.list]).map((x) => ({ title: text(x[f.title]), url: safeUrl(text(x[f.url])), publishedAt: iso(x[f.date]) })).filter((x) => x.title && x.url);
}

/** بصمة وحجم ملف عام مرتبط مباشرة. المحتوى يُهمل بعد حساب البصمة. */
export async function hashFile(url: string): Promise<{ size: number; sha256: string }> {
  await assertAllowed(url);
  const r = await get(url);
  if (Number(r.headers.get('content-length')) > MAX_FILE) throw new Error('الملف أكبر من الحد');
  const h = createHash('sha256');
  let size = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_FILE) throw new Error('الملف أكبر من الحد');
    h.update(chunk);
  }
  return { size, sha256: h.digest('hex') };
}
