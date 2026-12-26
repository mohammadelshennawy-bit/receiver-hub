import { create } from 'zustand';
import { binaryProfileSchema, type BinaryProfile } from '../core/binary/profile';
import type { LibraryFile, StatusFile, UpdatesFile } from '../core/updates';
import { deviceProfileSchema, type DeviceProfile } from '../profiles/device';
import { BUILTIN_BINARY, BUILTIN_DEVICES, type ParsedProfile } from '../profiles/registry';

export interface WatchRule { chipsets: string[]; brands: string[] }
interface Local { devices: DeviceProfile[]; binaries: BinaryProfile[]; watch: WatchRule; seenAt: string | null }

const KEY = 'receiver-hub/settings';
const EMPTY: Local = { devices: [], binaries: [], watch: { chipsets: [], brands: [] }, seenAt: null };

/** كل ما يُقرأ من التخزين المحلي أو نسخة احتياطية يمر على التحقق؛ والتالف منه يُتجاهل. */
export function sanitizeLocal(x: unknown): Local {
  const o = (x ?? {}) as Partial<Local>;
  const ok = <T,>(list: unknown, parse: (v: unknown) => { success: boolean; data?: T }) =>
    (Array.isArray(list) ? list : []).flatMap((v) => { const r = parse(v); return r.success ? [r.data as T] : []; });
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
  return {
    devices: ok<DeviceProfile>(o.devices, (v) => deviceProfileSchema.safeParse(v)),
    binaries: ok<BinaryProfile>(o.binaries, (v) => binaryProfileSchema.safeParse(v)),
    watch: { chipsets: strings(o.watch?.chipsets), brands: strings(o.watch?.brands) },
    seenAt: typeof o.seenAt === 'string' ? o.seenAt : null,
  };
}
const load = (): Local => { try { return sanitizeLocal(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return EMPTY; } };

interface AppState extends Local {
  updates: UpdatesFile | null;
  status: StatusFile | null;
  library: LibraryFile | null;
  updatesError: string | null;
  saveProfile(p: ParsedProfile): void;
  removeProfile(kind: 'device' | 'binary', id: string): void;
  setWatch(w: WatchRule): void;
  markSeen(): void;
  importLocal(x: unknown): void;
  exportLocal(): Local;
  fetchUpdates(): Promise<void>;
}

export const useApp = create<AppState>((set, get) => {
  const exportLocal = (): Local => { const { devices, binaries, watch, seenAt } = get(); return { devices, binaries, watch, seenAt }; };
  const update = (p: Partial<Local>) => {
    set(p);
    try { localStorage.setItem(KEY, JSON.stringify(exportLocal())); } catch { /* التخزين ممتلئ أو محظور */ }
  };
  return {
    ...load(), updates: null, status: null, library: null, updatesError: null, exportLocal,
    saveProfile(p) {
      if (p.kind === 'device') update({ devices: [...get().devices.filter((d) => d.id !== p.profile.id), p.profile] });
      else update({ binaries: [...get().binaries.filter((d) => d.id !== p.profile.id), p.profile] });
    },
    removeProfile(kind, id) {
      if (kind === 'device') update({ devices: get().devices.filter((d) => d.id !== id) });
      else update({ binaries: get().binaries.filter((d) => d.id !== id) });
    },
    setWatch: (watch) => update({ watch }),
    markSeen: () => update({ seenAt: new Date().toISOString() }),
    importLocal: (x) => update(sanitizeLocal(x)),
    async fetchUpdates() {
      try {
        const read = async <T,>(f: string) => {
          const r = await fetch(`${import.meta.env.BASE_URL}data/${f}`, { cache: 'no-cache' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return (await r.json()) as T;
        };
        const [updates, status, library] = await Promise.all([read<UpdatesFile>('updates.json'), read<StatusFile>('status.json'), read<LibraryFile>('library.json')]);
        set({ updates, status, library, updatesError: null });
      } catch (e) { set({ updatesError: (e as Error).message }); }
    },
  };
});

/** ملف التعريف المخصص يحل محل المدمج إن حمل المعرّف نفسه. */
const overlay = <T extends { id: string }>(base: T[], custom: T[]) => [...base.filter((b) => !custom.some((c) => c.id === b.id)), ...custom];
export const allDevices = (custom: DeviceProfile[]) => overlay(BUILTIN_DEVICES, custom).sort((a, b) => a.priority - b.priority || a.model.localeCompare(b.model));
export const allBinaries = (custom: BinaryProfile[]) => overlay(BUILTIN_BINARY, custom);

/** exact: النص يذكر الموديل نفسه. near: نفس الماركة أو العائلة، وقد يخص موديلًا آخر. */
export function matchesDevice(d: Pick<DeviceProfile, 'manufacturer' | 'model' | 'matchTerms' | 'relatedTerms'>, text: string): 'exact' | 'near' | null {
  const t = text.toLowerCase().replace(/_/g, ' ');
  const has = (terms: string[]) => terms.some((w) => t.includes(w.toLowerCase()));
  return has([...d.matchTerms, `${d.manufacturer} ${d.model}`]) ? 'exact' : has(d.relatedTerms) ? 'near' : null;
}
