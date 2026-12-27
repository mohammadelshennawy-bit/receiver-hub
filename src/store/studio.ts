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
  /** موجود للملف المدمج: الأصلي كما كان قبل الدمج، ليُعاد الدمج بطريقة أخرى */
  merged?: { original: OpenedFile; latest: string };
}
export interface OpenedFile { source: SourceFile; db: ChannelDb }
interface Step { db: ChannelDb; source: SourceFile; baseline: ChannelDb; label: string }

export const toSource = (name: string, r: ImportResult, synthetic = false): SourceFile => ({ name, format: r.format, label: r.formatLabel, encoding: r.encoding, synthetic, binary: r.binary && { template: r.binary.template, profile: r.binary.profile }, tv: r.tv });
/** سبب منع مقارنة الملفين، أو null */
export function pairProblem(a: SourceFile, b: SourceFile): string | null {
  if (!a.tv !== !b.tv) return 'أحد الملفين لشاشة والآخر لريسيفر. اختر ملفين من النوع نفسه.';
  return a.tv && b.tv && a.tv.format !== b.tv.format ? `الأصلي ${a.tv.label}، والجديد ${b.tv.label}. اختر ملفين من الشاشة نفسها.` : null;
}
export type StudioTab = 'channels' | 'tps' | 'merge';
interface Saved { source: SourceFile; baseline: ChannelDb; db: ChannelDb; latest?: OpenedFile | null; savedAt: string }

interface StudioState {
  ready: boolean;
  source: SourceFile | null;
  /** القائمة كما استُوردت، لمعاينة الفروق قبل التصدير */
  baseline: ChannelDb | null;
  db: ChannelDb | null;
  past: Step[];
  future: Step[];
  selected: Set<string>;
  tab: StudioTab;
  /** اعرض القنوات المحددة وحدها عند فتح تبويب القنوات */
  onlySelected: boolean;
  /** الملف «الجديد» المفتوح بجانب «الأصلي» */
  latest: OpenedFile | null;
  /** الجهاز المستهدف بالتصدير: يُحفظ بين الجلسات. null = الأنسب للملف */
  target: string | null;
  setTarget(id: string): void;
  /** القمر المعروض: يُحفظ بين الجلسات */
  satScope: SatScope;
  setSatScope(s: SatScope): void;
  setTab(tab: StudioTab, onlySelected?: boolean): void;
  setLatest(f: OpenedFile | null): void;
  openPair(original: OpenedFile, latest: OpenedFile): void;
  open(name: string, r: ImportResult, synthetic?: boolean): void;
  close(): void;
  /** as: الناتج ملف آخر (مدمج) له مصدره وأصله، ويعيده التراجع */
  commit(label: string, next: ChannelDb, as?: { source: SourceFile; baseline: ChannelDb }): void;
  /** خطوات متتابعة سريعة بالمفتاح نفسه تُحسب تراجعًا واحدًا */
  commitStep(label: string, next: ChannelDb, key: string): void;
  patchChannels(label: string, ids: Set<string>, patch: Partial<Channel> | ((c: Channel) => Partial<Channel>)): void;
  undo(): void;
  redo(): void;
  select(ids: Set<string>): void;
  restore(): Promise<void>;
}

const KEY = 'receiver-hub/session';
const SCOPE_KEY = 'receiver-hub/sat';
const savedScope = (): SatScope => { try { return localStorage.getItem(SCOPE_KEY) || 'auto'; } catch { return 'auto'; } };
const TARGET_KEY = 'receiver-hub/target';
const savedTarget = () => { try { return localStorage.getItem(TARGET_KEY); } catch { return null; } };
const HISTORY = 100;
/** آخر خطوة تحريك، لضم ما يتبعها مباشرة */
let step: { key: string; db: ChannelDb; at: number } | null = null;
const STEP_GAP = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;

export const useStudio = create<StudioState>((set, get) => {
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { source, baseline, db, latest } = get();
      if (source && baseline && db) void idbSet(KEY, { source, baseline, db, latest, savedAt: new Date().toISOString() } satisfies Saved).catch(() => undefined);
    }, 400);
  };
  const prune = (db: ChannelDb) => {
    const alive = new Set(db.channels.map((c) => c.id));
    return new Set([...get().selected].filter((id) => alive.has(id)));
  };
  const now = (label: string): Step => { const { db, source, baseline } = get(); return { db: db!, source: source!, baseline: baseline!, label }; };
  const show = (original: OpenedFile, latest: OpenedFile | null, tab: StudioTab) => {
    set({ source: original.source, baseline: original.db, db: original.db, latest, past: [], future: [], selected: new Set(), tab, onlySelected: false });
    persist();
  };
  return {
    ready: false, source: null, baseline: null, db: null, past: [], future: [], selected: new Set(), tab: 'channels', onlySelected: false, latest: null, target: savedTarget(), setTarget(target) { set({ target }); try { localStorage.setItem(TARGET_KEY, target); } catch { /* تصفح خاص */ } }, satScope: savedScope(),
    setSatScope(satScope) { set({ satScope }); try { localStorage.setItem(SCOPE_KEY, satScope); } catch { /* تصفح خاص */ } },
    setTab: (tab, onlySelected = false) => set({ tab, onlySelected }),
    setLatest(latest) { set(latest ? { latest, tab: 'merge' } : { latest }); persist(); },
    openPair: (original, latest) => show(original, latest, 'merge'),
    open: (name, r, synthetic = false) => show({ source: toSource(name, r, synthetic), db: r.db }, null, 'channels'),
    close() {
      clearTimeout(timer);
      set({ source: null, baseline: null, db: null, latest: null, past: [], future: [], selected: new Set() });
      void idbDel(KEY).catch(() => undefined);
    },
    commit(label, next, as) {
      const { db, past } = get();
      if (!db || next === db) return;
      set({ db: next, ...as, past: [...past.slice(-HISTORY + 1), now(label)], future: [], selected: prune(next) });
      persist();
    },
    commitStep(label, next, key) {
      const { db, commit } = get();
      if (!db || next === db) return;
      if (step?.key === key && step.db === db && Date.now() - step.at < STEP_GAP) { set({ db: next, future: [] }); persist(); } else commit(label, next);
      step = { key, db: next, at: Date.now() };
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
      set({ db: last.db, source: last.source, baseline: last.baseline, past: past.slice(0, -1), future: [now(last.label), ...future], selected: prune(last.db) });
      persist();
    },
    redo() {
      const { past, future, db } = get();
      const next = future[0];
      if (!next || !db) return;
      set({ db: next.db, source: next.source, baseline: next.baseline, past: [...past, now(next.label)], future: future.slice(1), selected: prune(next.db) });
      persist();
    },
    select(ids) { set({ selected: ids }); },
    async restore() {
      try {
        const s = await idbGet<Saved>(KEY);
        // ملف فُتح أثناء التحميل له الأولوية على الجلسة المحفوظة
        if (s?.db?.channels && !get().db) set({ source: s.source, baseline: s.baseline, db: s.db, latest: s.latest ?? null });
      } catch { /* IndexedDB غير متاح (تصفح خاص): نبدأ بلا جلسة محفوظة */ }
      set({ ready: true });
    },
  };
});
