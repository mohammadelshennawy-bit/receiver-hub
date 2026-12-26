import { createClient } from '@supabase/supabase-js';
import type { StatusFile, UpdateItem } from '../../src/core/updates';

export async function pushToSupabase(items: UpdateItem[], status: StatusFile) {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
  if (!url || !key) return;
  const db = createClient(url, key, { auth: { persistSession: false } });
  const run = await db.from('scan_runs').insert({ ran_at: status.lastRun, ok: status.ok, added: status.added, duration_ms: status.durationMs, sources: status.sources });
  if (run.error) throw new Error(run.error.message);
  if (!items.length) return;
  const { error } = await db.from('updates').upsert(items.map((i) => ({
    id: i.id, title: i.title, brand: i.brand, model: i.model, chipset: i.chipset, version: i.version, previous_version: i.previousVersion, kind: i.kind, status: i.status,
    confidence: i.confidence, detected_at: i.detectedAt, published_at: i.publishedAt, url: i.url, source_id: i.sourceId, source_name: i.sourceName, size: i.size, sha256: i.sha256, notes: i.notes, classified_by: i.classifiedBy,
  })), { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

/** إشعار اختياري للأجهزة المذكورة في WATCH_CHIPSETS (مثل ‎1506TV,2507L‎)، أو لكل جديد إن تُركت فارغة. */
export async function sendTelegram(items: UpdateItem[]) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat, WATCH_CHIPSETS } = process.env;
  const want = (WATCH_CHIPSETS ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const hits = items.filter((i) => !want.length || (i.chipset && want.includes(i.chipset)));
  if (!token || !chat || !hits.length) return;
  const text = [`رُصد ${hits.length} تحديث جديد`, ...hits.slice(0, 15).map((i) => `• ${i.title}\n${i.url}`)].join('\n\n').slice(0, 4000);
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}
