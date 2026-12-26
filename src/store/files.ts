import { create } from 'zustand';
import { del, get, set as put } from 'idb-keyval';
import { newId } from '../core/schema';
import { sha256Hex } from '../core/bytes';

/** الملفات التي فتحها المستخدم، محفوظة في متصفحه فقط ليعيد فتحها أو يقارن بها. */
export interface LocalFile { id: string; name: string; label: string; size: number; channels: number; sha256: string; savedAt: string; itemId?: string; tv: boolean }

const INDEX = 'receiver-hub/files';
const body = (id: string) => `receiver-hub/file/${id}`;
const KEEP = 40;

interface FilesState {
  files: LocalFile[];
  load(): Promise<void>;
  add(f: Pick<LocalFile, 'name' | 'label' | 'channels' | 'itemId' | 'tv'>, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
}
export const useFiles = create<FilesState>((set, state) => ({
  files: [],
  async load() { try { set({ files: (await get<LocalFile[]>(INDEX)) ?? [] }); } catch { /* تصفح خاص */ } },
  async add(f, bytes) {
    try {
      const sha256 = await sha256Hex(bytes);
      const old = state().files.find((x) => x.sha256 === sha256);
      const entry: LocalFile = { ...f, itemId: f.itemId ?? old?.itemId, id: old?.id ?? newId('f'), sha256, size: bytes.length, savedAt: new Date().toISOString() };
      if (!old) await put(body(entry.id), bytes);
      const all = [entry, ...state().files.filter((x) => x.id !== entry.id)];
      await Promise.all(all.slice(KEEP).map((x) => del(body(x.id))));
      set({ files: all.slice(0, KEEP) });
      await put(INDEX, state().files);
    } catch { /* المساحة ممتلئة أو التخزين محظور: الفتح نفسه لا يتأثر */ }
  },
  async read(id) { try { return (await get<Uint8Array>(body(id))) ?? null; } catch { return null; } },
  async remove(id) { set({ files: state().files.filter((x) => x.id !== id) }); try { await del(body(id)); await put(INDEX, state().files); } catch { /* لا شيء */ } },
}));
