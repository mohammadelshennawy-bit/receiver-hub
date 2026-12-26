import { create } from 'zustand';
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { BinaryProfile } from '../core/binary/profile';
import type { ImportFormat, ImportResult } from '../core/formats/import';
import type { TextEncodingName } from '../core/encoding';
import type { SatScope } from '../core/ops/satellites';
import type { Channel, ChannelDb } from '../core/schema';

export interface SourceFile {
  name: string;
  format: ImportFormat;
  label: string;
  encoding?: TextEncodingName;
  synthetic: boolean;
  binary?: { template: Uint8Array; profile: BinaryProfile };
  tv?: ImportResult['tv'];
}
export type StudioTab = 'channels' | 'tps' | 'merge';
interface Saved { source: SourceFile; baseline: ChannelDb; db: ChannelDb; savedAt: string }

interface StudioState {
  ready: boolean;
  source: SourceFile | null;
  /** القائمة كما استُوردت، لمعاينة الفروق قبل التصدير */
  baseline: ChannelDb | null;
  db: ChannelDb | null;
  past: { db: ChannelDb; label: string }[];
  future: { db: ChannelDb; label: string }[];
  selected: Set<string>;
  tab: StudioTab;
  /** اعرض القنوات المحددة وحدها عند فتح تبويب القنوات */
  onlySelected: boolean;
  /** ملف أحدث اختير من صفحة الملفات وينتظر المقارنة */
  compare: { name: string; bytes: Uint8Array } | null;
  /** القمر المعروض: يُحفظ بين الجلسات */
  satScope: SatScope;
  setSatScope(s: SatScope): void;
  setTab(tab: StudioTab, onlySelected?: boolean): void;
  setCompare(c: { name: string; bytes: Uint8Array } | null): void;
  open(name: string, r: ImportResult, synthetic?: boolean): void;
  close(): void;
  commit(label: string, next: ChannelDb): void;
  patchChannels(label: string, ids: Set<string>, patch: Partial<Channel> | ((c: Channel) => Partial<Channel>)): void;
  undo(): void;
  redo(): void;
  select(ids: Set<string>): void;
  restore(): Promise<void>;
}

const KEY = 'receiver-hub/session';
const SCOPE_KEY = 'receiver-hub/sat';
const savedScope = (): SatScope => { try { return localStorage.getItem(SCOPE_KEY) || 'auto'; } catch { return 'auto'; } };
const HISTORY = 100;
let timer: ReturnType<typeof setTimeout> | undefined;

export const useStudio = create<StudioState>((set, get) => {
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { source, baseline, db } = get();
      if (source && baseline && db) void idbSet(KEY, { source, baseline, db, savedAt: new Date().toISOString() } satisfies Saved).catch(() => undefined);
    }, 400);
  };
  const prune = (db: ChannelDb) => {
    const alive = new Set(db.channels.map((c) => c.id));
    return new Set([...get().selected].filter((id) => alive.has(id)));
  };
  return {
    ready: false, source: null, baseline: null, db: null, past: [], future: [], selected: new Set(), tab: 'channels', onlySelected: false, compare: null, satScope: savedScope(),
    setSatScope(satScope) { set({ satScope }); try { localStorage.setItem(SCOPE_KEY, satScope); } catch { /* تصفح خاص */ } },
    setTab: (tab, onlySelected = false) => set({ tab, onlySelected }),
    setCompare: (compare) => set(compare ? { compare, tab: 'merge' } : { compare }),
    open(name, r, synthetic = false) {
      set({
        source: { name, format: r.format, label: r.formatLabel, encoding: r.encoding, synthetic, binary: r.binary && { template: r.binary.template, profile: r.binary.profile }, tv: r.tv },
        baseline: r.db, db: r.db, past: [], future: [], selected: new Set(), tab: 'channels', onlySelected: false,
      });
      persist();
    },
    close() {
      clearTimeout(timer);
      set({ source: null, baseline: null, db: null, past: [], future: [], selected: new Set() });
      void idbDel(KEY).catch(() => undefined);
    },
    commit(label, next) {
      const { db, past } = get();
      if (!db || next === db) return;
      set({ db: next, past: [...past.slice(-HISTORY + 1), { db, label }], future: [], selected: prune(next) });
      persist();
    },
    patchChannels(label, ids, patch) {
      const { db, commit } = get();
      if (!db) return;
      let changed = false;
      const channels = db.channels.map((c) => {
        if (!ids.has(c.id)) return c;
        const p = typeof patch === 'function' ? patch(c) : patch;
        if (!Object.entries(p).some(([k, v]) => c[k as keyof Channel] !== v)) return c;
        changed = true;
        return { ...c, ...p };
      });
      if (changed) commit(label, { ...db, channels });
    },
    undo() {
      const { past, future, db } = get();
      const last = past.at(-1);
      if (!last || !db) return;
      set({ db: last.db, past: past.slice(0, -1), future: [{ db, label: last.label }, ...future], selected: prune(last.db) });
      persist();
    },
    redo() {
      const { past, future, db } = get();
      const next = future[0];
      if (!next || !db) return;
      set({ db: next.db, past: [...past, { db, label: next.label }], future: future.slice(1), selected: prune(next.db) });
      persist();
    },
    select(ids) { set({ selected: ids }); },
    async restore() {
      try {
        const s = await idbGet<Saved>(KEY);
        // ملف فُتح أثناء التحميل له الأولوية على الجلسة المحفوظة
        if (s?.db?.channels && !get().db) set({ source: s.source, baseline: s.baseline, db: s.db });
      } catch { /* IndexedDB غير متاح (تصفح خاص): نبدأ بلا جلسة محفوظة */ }
      set({ ready: true });
    },
  };
});
