import { createClient } from '@supabase/supabase-js';
import type { StatusFile, UpdateItem } from '../../src/core/updates';
import { focusFromEnv, loadDevices, pickFocused } from './focus';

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

/** إشعار اختياري: للأجهزة الأساسية والشاشات، أو لما يحدده WATCH_DEVICES وWATCH_CHIPSETS. */
export async function sendTelegram(items: UpdateItem[]) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat || !items.length) return;
  const hits = pickFocused(items, focusFromEnv(process.env, loadDevices()));
  if (!hits.length) return;
  const text = [`رُصد ${hits.length} جديد لأجهزتك`, ...hits.slice(0, 15).map(({ item, match }) => `• ${item.title}${match === 'near' ? '\n(موديل قريب، طابقه قبل التحميل)' : ''}\n${item.url}`)].join('\n\n').slice(0, 4000);
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }), signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}
