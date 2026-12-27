import { create } from 'zustand';
import { del, get as idbGet, set as idbSet } from 'idb-keyval';
import { listFolder, readFrom, writeNew, type FolderFile } from '../core/folder';
import { download } from '../ui/util';

/** مجلد العمل: يختاره المستخدم مرة، فتُقرأ منه ملفاته ويُحفظ فيه الناتج. لا يُرفع منه شيء. */
type Handle = FileSystemDirectoryHandle & {
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Picker = (o: { id: string; mode: 'readwrite'; startIn: string }) => Promise<Handle>;
const picker = () => (globalThis as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;

const KEY = 'receiver-hub/folder';
const LATER = 'receiver-hub/folder-later';
const RW = { mode: 'readwrite' } as const;

/** ‎locked‎: المجلد محفوظ لكن المتصفح ينتظر تأكيد الإذن بضغطة. */
export type FolderStatus = 'loading' | 'unsupported' | 'none' | 'locked' | 'ready';
export interface Saved { name: string; folder: string | null; problem?: string }

interface FolderState {
  status: FolderStatus; name: string; files: FolderFile[]; more: boolean; error: string | null; ask: boolean;
  load(): Promise<void>;
  pick(): Promise<boolean>;
  unlock(): Promise<boolean>;
  refresh(): Promise<void>;
  forget(): Promise<void>;
  later(): void;
  read(path: string): Promise<Uint8Array | null>;
  /** يحفظ في المجلد إن كان متاحًا، وإلا فتنزيل عادي. */
  save(content: Uint8Array | string, name: string, o?: { mime?: string; into?: string }): Promise<Saved>;
}

let handle: Handle | null = null;
const remember = (v: boolean) => { try { if (v) localStorage.setItem(LATER, '1'); else localStorage.removeItem(LATER); } catch { /* تصفح خاص */ } };
const postponed = () => { try { return !!localStorage.getItem(LATER); } catch { return false; } };

export const useFolder = create<FolderState>((set, state) => {
  const use = async () => { set({ status: 'ready', name: handle!.name, error: null, ask: false }); await state().refresh(); };
  return {
    status: 'loading', name: '', files: [], more: false, error: null, ask: false,
    async load() {
      if (handle) return;
      if (!picker()) { set({ status: 'unsupported' }); return; }
      try { handle = (await idbGet<Handle>(KEY)) ?? null; } catch { /* تصفح خاص */ }
      if (!handle) { set({ status: 'none', ask: !postponed() }); return; }
      if ((await handle.queryPermission?.(RW)) === 'granted') await use(); else set({ status: 'locked', name: handle.name });
    },
    async pick() {
      try {
        const h = await picker()!({ id: 'receiver-hub', mode: 'readwrite', startIn: 'documents' });
        handle = h;
        try { await idbSet(KEY, h); } catch { /* يسري حتى إغلاق الصفحة */ }
        await use();
        return true;
      } catch (e) {
        if ((e as DOMException).name !== 'AbortError') set({ error: 'لم يسمح المتصفح بهذا المجلد. جرّب مجلدًا آخر.' });
        return false;
      }
    },
    async unlock() {
      if (!handle) return false;
      try { if ((await handle.requestPermission?.(RW)) === 'granted') { await use(); return true; } } catch { /* أُغلق طلب الإذن */ }
      return false;
    },
    async refresh() {
      if (!handle || state().status !== 'ready') return;
      try { set({ ...(await listFolder(handle)), error: null }); } catch (e) {
        if ((e as DOMException).name === 'NotAllowedError') set({ status: 'locked', files: [] });
        else set({ files: [], error: 'تعذّرت قراءة المجلد. ربما نُقل أو حُذف، أو فُصلت الفلاشة. اختره من جديد.' });
      }
    },
    async forget() { handle = null; remember(true); set({ status: 'none', name: '', files: [], more: false, error: null, ask: false }); try { await del(KEY); } catch { /* لا شيء */ } },
    later() { remember(true); set({ ask: false }); },
    async read(path) { try { return handle && (await readFrom(handle, path)); } catch { void state().refresh(); return null; } },
    async save(content, name, o = {}) {
      const { status } = state();
      const can = status === 'ready' || (status === 'locked' && (await state().unlock()));
      if (can && handle) {
        try {
          const written = await writeNew(handle, name, content, o.into);
          void state().refresh();
          return { name: written, folder: handle.name };
        } catch { download(content, name, o.mime); return { name, folder: null, problem: `تعذّر الحفظ في مجلد «${handle.name}»، فنُزّل الملف في مجلد التنزيلات.` }; }
      }
      download(content, name, o.mime);
      return { name, folder: null };
    },
  };
});
