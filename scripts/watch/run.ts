import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { LibraryFile, LibraryItem, StatusFile, UpdateItem, UpdatesFile } from '../../src/core/updates';
import { classifyTitle, compatOf, isRelevant } from './classify';
import { loadSources } from './config';
import { detectNew, type Candidate } from './diff';
import { focusTable, loadDevices } from './focus';
import { fetchReceivers, fetchSource, fetchTemplates, hashFile, type RawItem } from './fetchers';
import { classifyWithGemini, geminiEnabled } from './gemini';
import { pushToSupabase, sendTelegram } from './publish';

const DIR = 'public/data';
const KEEP = 2000;
const GEMINI_BATCH = 25;
const dry = process.argv.includes('--dry-run');

const started = Date.now();
const now = new Date().toISOString();
const old = JSON.parse(readFileSync(`${DIR}/updates.json`, 'utf8')) as UpdatesFile;
const status: StatusFile = { lastRun: now, ok: true, added: 0, durationMs: 0, sources: [] };
const added: UpdateItem[] = [];
let library = JSON.parse(readFileSync(`${DIR}/library.json`, 'utf8')) as LibraryFile;
let libraryChanged = false;

for (const s of loadSources()) {
  const st = { id: s.id, name: s.name, ok: true, found: 0, added: 0 } as StatusFile['sources'][number];
  status.sources.push(st);
  try {
    let raw: RawItem[] | undefined;
    if (s.type === 'msf-templates' || s.type === 'msf-receivers') {
      const seen = new Map(library.items.filter((i) => i.sourceId === s.id).map((i) => [i.id, i.firstSeen]));
      let entries;
      if (s.type === 'msf-receivers') ({ library: entries, items: raw } = await fetchReceivers(s));
      else entries = await fetchTemplates(s);
      const items: LibraryItem[] = entries.map((i) => { const id = createHash('sha256').update(i.url).digest('hex').slice(0, 16); return { id, ...i, sourceId: s.id, sourceName: s.name, firstSeen: seen.get(id) ?? now }; });
      st.found = items.length;
      st.added = items.filter((i) => !seen.has(i.id)).length;
      library = { generatedAt: now, items: [...library.items.filter((i) => i.sourceId !== s.id), ...items] };
      libraryChanged = true;
      console.log(`✓ ${s.id}: ${st.found} ملف متاح، جديد ${st.added}`);
      if (!raw) continue;
    }
    raw ??= await fetchSource(s);
    const candidates: Candidate[] = [];
    for (const r of raw) {
      const c = classifyTitle(r.title, r);
      if (!isRelevant(r.title, c, !!r.kind)) continue;
      const cand: Candidate = { ...c, title: r.title.slice(0, 300), url: r.url, publishedAt: r.publishedAt, sourceId: s.id, sourceName: s.name, size: r.size, sha256: r.sha256, folder: r.folder, status: compatOf(c, s.trust), classifiedBy: 'rules' };
      if (s.hashFiles && r.fileUrl) try { Object.assign(cand, await hashFile(r.fileUrl)); } catch (e) { console.warn(`  تعذّر حساب بصمة ${r.fileUrl}: ${(e as Error).message}`); }
      candidates.push(cand);
    }
    st.found += candidates.length;
    const fresh = detectNew([...added, ...old.items], candidates, now);
    const unsure = fresh.filter((i) => i.confidence < 0.6).slice(0, GEMINI_BATCH);
    if (geminiEnabled() && unsure.length) {
      try {
        const res = await classifyWithGemini(unsure.map((i) => i.title));
        unsure.forEach((i, k) => {
          const g = res.get(k);
          // القواعد أدق فيما وجدته نصًا؛ النموذج يملأ الناقص فقط، ولا يخفّض تحذير الفلاشة
          if (!g || (g.confidence ?? 0) <= i.confidence) return;
          Object.assign(i, { brand: i.brand ?? g.brand, model: i.model ?? g.model, chipset: i.chipset ?? g.chipset, version: i.version ?? g.version, notes: i.notes ?? g.notes, confidence: g.confidence, classifiedBy: 'gemini' });
          if (i.kind !== 'flash-dump' && g.kind && g.kind !== 'unknown') i.kind = g.kind;
          i.status = compatOf(i, s.trust) === 'verified' ? 'review' : compatOf(i, s.trust);
        });
      } catch (e) { console.warn(`  Gemini: ${(e as Error).message}`); }
    }
    st.added += fresh.length;
    added.push(...fresh);
  } catch (e) {
    st.ok = false;
    st.error = (e as Error).cause ? `${(e as Error).message}: ${((e as Error).cause as Error).message ?? ''}` : (e as Error).message;
  }
  console.log(`${st.ok ? '✓' : '✗'} ${s.id}: وُجد ${st.found}، جديد ${st.added}${st.error ? ` — ${st.error}` : ''}`);
}

status.ok = status.sources.every((s) => s.ok);
status.added = status.sources.reduce((n, x) => n + x.added, 0);
status.durationMs = Date.now() - started;

const focus = focusTable(loadDevices(), added, [...added, ...old.items]);
console.log(focus);
if (dry) console.log(JSON.stringify(added.slice(0, 10), null, 2));
else {
  if (libraryChanged) writeFileSync(`${DIR}/library.json`, JSON.stringify(library, null, 1) + '\n');
  if (added.length) writeFileSync(`${DIR}/updates.json`, JSON.stringify({ generatedAt: now, items: [...added, ...old.items].slice(0, KEEP) } satisfies UpdatesFile, null, 1) + '\n');
  writeFileSync(`${DIR}/status.json`, JSON.stringify(status, null, 1) + '\n');
  for (const [name, job] of [['Supabase', () => pushToSupabase(added, status)], ['Telegram', () => sendTelegram(added)]] as const)
    try { await job(); } catch (e) { console.warn(`${name}: ${(e as Error).message}`); }
}
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### فحص ${now}\n\n${focus}\n\n| المصدر | الحالة | وُجد | جديد |\n|---|---|---|---|\n${status.sources.map((s) => `| ${s.name} | ${s.ok ? 'يعمل' : `فشل: ${s.error}`} | ${s.found} | ${s.added} |`).join('\n')}\n`);

// يفشل الـ workflow فقط إذا فشلت كل المصادر؛ فشل مصدر واحد يظهر في لوحة المتابعة
if (status.sources.length && status.sources.every((s) => !s.ok)) process.exitCode = 1;
