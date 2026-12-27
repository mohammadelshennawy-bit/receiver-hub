import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cloud, cloudEnabled, deleteBackup, listBackups, loadBackup, saveBackup, type Backup } from '../../cloud/supabase';
import { parseJson, toJson } from '../../core/formats/generic';
import { useApp } from '../../store/app';
import { useStudio } from '../../store/studio';
import { Button, Card, Field, Notice } from './ui';
import { fmtDateTime } from '../util';

export function CloudCard() {
  const [email, setEmail] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [list, setList] = useState<Backup[]>([]);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { db, source, open } = useStudio();
  const app = useApp();
  const run = useCallback(async (fn: () => Promise<string | void>) => {
    setBusy(true);
    try { const text = await fn(); setMsg(text ? { tone: 'good', text } : null); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); } finally { setBusy(false); }
  }, []);
  useEffect(() => {
    if (!cloudEnabled) return;
    let off = () => {};
    void cloud().then((c) => { const { data } = c.auth.onAuthStateChange((_e, s) => setEmail(s?.user.email ?? null)); off = () => data.subscription.unsubscribe(); });
    return () => off();
  }, []);
  useEffect(() => { if (email) void run(async () => { setList(await listBackups()); }); }, [email, run]);

  if (!cloudEnabled) return <Card title="النسخ السحابي"><p className="text-muted">غير مفعّل. أضف <code dir="ltr">VITE_SUPABASE_URL</code> و<code dir="ltr">VITE_SUPABASE_PUBLISHABLE_KEY</code> عند النشر لتفعيله. كل البيانات محفوظة الآن في هذا المتصفح فقط.</p></Card>;
  const signIn = (e: FormEvent) => { e.preventDefault(); void run(async () => { const { error } = await (await cloud()).auth.signInWithOtp({ email: draft, options: { emailRedirectTo: location.origin + location.pathname } }); if (error) throw error; return 'أرسلنا رابط الدخول إلى بريدك.'; }); };
  return (
    <Card title="النسخ السحابي" action={email && <Button size="sm" onClick={() => void run(async () => { await (await cloud()).auth.signOut(); setList([]); })}>خروج</Button>}>
      {!email ? <form onSubmit={signIn} className="flex items-end gap-2"><div className="flex-1"><Field label="البريد الإلكتروني"><input type="email" required dir="ltr" className="field" value={draft} onChange={(e) => setDraft(e.target.value)} /></Field></div><Button type="submit" disabled={busy}>إرسال رابط الدخول</Button></form> : (
        <div className="space-y-3">
          <Button disabled={busy} onClick={() => void run(async () => { await saveBackup(source?.name ?? 'الإعدادات', { settings: app.exportLocal(), channels: db ? JSON.parse(toJson(db)) : null }); setList(await listBackups()); return 'حُفظت النسخة.'; })}>حفظ نسخة الآن</Button>
          <ul className="divide-y">{list.map((b) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0"><bdi className="block truncate">{b.name}</bdi><span className="text-[0.8125rem] text-muted">{fmtDateTime(b.created_at)}</span></span><span className="flex gap-1.5">
            <Button size="sm" disabled={busy} onClick={() => void run(async () => {
              const p = (await loadBackup(b.id)) as { settings?: unknown; channels?: unknown };
              app.importLocal(p.settings);
              if (p.channels) open(b.name, { db: parseJson(JSON.stringify(p.channels)), format: 'json', formatLabel: 'نسخة سحابية' });
              return 'استُعيدت النسخة. للتصدير إلى الجهاز ارفع الملف المرجعي من بوابة التصدير.';
            })}>استعادة</Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void run(async () => { await deleteBackup(b.id); setList(await listBackups()); })}>حذف</Button></span></li>)}</ul>
        </div>
      )}
      {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
    </Card>
  );
}
