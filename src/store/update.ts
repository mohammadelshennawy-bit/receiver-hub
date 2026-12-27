import { create } from 'zustand';
import { buildOf, isNewer } from '../core/version';
import { useStudio } from './studio';

/** يضيفه برنامج ويندوز (desktop/preload.cjs). غير موجود في المتصفح. */
interface Desktop { version: string; onUpdate(cb: (version: string) => void): void; install(): void }
const desktop = (globalThis as unknown as { receiverHub?: Desktop }).receiverHub;
export const desktopVersion = desktop?.version ?? null;

const EVERY = 30 * 60_000;
const TRIED = 'receiver-hub/updated-to';
/** حفظ الجلسة مؤجل 400ms بعد كل تعديل */
const SAVE_GAP = 600;

interface UpdateState { ready: boolean; hidden: boolean; later(): void; apply(): void; start(): () => void }

export const useUpdate = create<UpdateState>((set, get) => ({
  ready: false, hidden: false,
  later: () => set({ hidden: true }),
  apply() { setTimeout(() => (desktop ? desktop.install() : location.reload()), SAVE_GAP); },
  start() {
    if (desktop) { desktop.onUpdate(() => set({ ready: true, hidden: false })); return () => undefined; }
    const running = buildOf(document.documentElement.outerHTML);
    let last = 0, found = '';
    // تعديلات يمكن التراجع عنها، أو نص يُكتب في ملفات التعريف: لا تُقطع، ويظهر الشريط بدلًا منها
    const busy = () => { const s = useStudio.getState(); return s.past.length > 0 || s.future.length > 0 || location.hash.includes('profiles') || !!document.querySelector('dialog[open]'); };
    /** التطبيق في الخلفية ولا عمل مفتوح: يتحدث وحده، مرة واحدة لكل نسخة */
    const quietly = () => {
      if (!found || !document.hidden || busy()) return;
      try { if (sessionStorage.getItem(TRIED) === found) return; sessionStorage.setItem(TRIED, found); } catch { return; }
      get().apply();
    };
    const check = async () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const r = await fetch('./', { cache: 'no-store' });
        const published = r.ok ? buildOf(await r.text()) : '';
        if (!isNewer(running, published)) return;
        if (published !== found) { found = published; set({ ready: true, hidden: false }); }
        quietly();
      } catch { /* لا إنترنت: يُعاد الفحص لاحقًا */ }
    };
    const seen = () => { if (document.hidden) quietly(); else void check(); };
    const id = setInterval(() => void check(), EVERY);
    document.addEventListener('visibilitychange', seen);
    void check();
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', seen); };
  },
}));
