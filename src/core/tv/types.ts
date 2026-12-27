import type { ChannelDb, ChannelKind } from '../schema';

/**
 * ملفات قنوات الشاشات. كل محول يقرأ الملف إلى المخطط الموحد، ويكتب بتعديل الحقول
 * المطلوبة في مكانها داخل نسخة من الملف الأصلي. لا يُنشئ سجلات جديدة.
 */
export type TvFormatId = 'lg-xml' | 'lg-json' | 'samsung-zip' | 'samsung-scm' | 'sony-sdb' | 'mediatek-xml' | 'hisense-servicelist' | 'hisense-channel' | 'tcl-tar' | 'dvbs-csv';

/** رقم السجل في الملف. نصي في Samsung لأن srvId عدد 64 بت لا يتسع له number. */
export type Ref = number | string;
export interface TvCaps {
  rename: boolean;
  /** delete: تُعلَّم محذوفة أو تُزال. hide: تُنقل للنهاية وتُخفى. none: تُنقل للنهاية فقط. */
  remove: 'delete' | 'hide' | 'none';
  lock: boolean;
  skip: boolean;
  /** عدد مجموعات المفضلة القابلة للتعديل */
  favs: number;
  /** يقبل إضافة قناة بنسخ سجل على التردد نفسه. pids: الصيغة تخزن PID فيلزم أن يحمله المصدر */
  add?: { pids: boolean };
}
/** قناة جديدة: تُنسخ من سجل donor، والاسم والرقم يُكتبان بعدها كأي تعديل. */
export interface NewRecord { donor: Ref; kind: ChannelKind; sid: number; vpid: number; apid: number; pcr: number; pmt: number; scrambled: boolean }
export interface Inserted { data: Uint8Array; refs: Ref[] }
/** أول رقم خالٍ بعد كل قائمة، حتى لا يتزحزح ترقيم القنوات الموجودة */
export function nextNumbers(slots: Slot[]) {
  const top = { tv: 0, radio: 0 };
  for (const s of slots) top[s.kind] = Math.max(top[s.kind], s.number);
  return (kind: ChannelKind) => ++top[kind];
}
export interface TvParsed {
  format: TvFormatId;
  brand: string;
  label: string;
  /** الموديل المكتوب داخل الملف إن وُجد */
  model?: string;
  db: ChannelDb;
  caps: TvCaps;
  /** جُرّبت القراءة والكتابة على ملف حقيقي مُصدَّر من شاشة، لا على شاشة نفسها */
  sampleTested: boolean;
  notes: string[];
  /** لكل قمر قائمة ترقيم مستقلة، فالترتيب بين قناتين من قمرين لا معنى له */
  perSat?: boolean;
}
export interface Slot { ref: Ref; kind: ChannelKind; number: number }

/**
 * الترقيم: كل نوع يحتفظ بمجموعة الأرقام المستخدمة أصلًا، وتُوزع بالترتيب الجديد.
 * هكذا لا يتصادم رقم مع قائمة أخرى، ولا يتغير شيء إن لم يتغير الترتيب.
 */
export function renumber(original: Slot[], db: ChannelDb): { number: Map<Ref, number>; removed: Set<Ref> } {
  const byRef = new Map(original.map((s) => [s.ref, s]));
  const number = new Map<Ref, number>();
  const kept = new Set<Ref>();
  for (const c of db.channels) {
    if (c.ref === undefined || !byRef.has(c.ref)) throw new Error(`«${c.name}» ليست من هذا الملف. ملفات الشاشات لا تقبل إضافة قنوات من ملف آخر.`);
    if (kept.has(c.ref)) throw new Error(`«${c.name}» مكررة على السجل نفسه.`);
    kept.add(c.ref);
  }
  const removed = new Set(original.filter((s) => !kept.has(s.ref)).map((s) => s.ref));
  const kinds = ['tv', 'radio'] as const;
  const pool = (kind: ChannelKind) => original.filter((s) => s.kind === kind).sort((a, b) => a.number - b.number);
  for (const kind of kinds) {
    const mine = pool(kind);
    const order = [...db.channels.filter((c) => byRef.get(c.ref!)!.kind === kind).map((c) => c.ref!), ...mine.filter((s) => removed.has(s.ref)).map((s) => s.ref)];
    const slots = mine.map((s) => s.number);
    if (order.some((ref, i) => ref !== mine[i].ref)) {
      // أرقام مكررة في الأصل: نجعلها متتابعة حتى يصبح الترتيب الجديد محددًا
      const other = new Set(pool(kind === 'tv' ? 'radio' : 'tv').map((s) => s.number));
      const shared = !slots.some((n) => other.has(n));
      for (let i = 0; i < slots.length; i++) {
        if (i ? slots[i] <= slots[i - 1] : slots[i] < 1) slots[i] = i ? slots[i - 1] + 1 : 1;
        while (shared && other.has(slots[i])) slots[i]++;
      }
    }
    order.forEach((ref, i) => number.set(ref, slots[i]));
  }
  return { number, removed };
}

export const kindOfService = (type: number): ChannelKind | null => ([2, 10].includes(type) ? 'radio' : [1, 4, 5, 6, 11, 17, 22, 23, 24, 25, 26, 27, 28, 31, 32, 159, 211].includes(type) ? 'tv' : null);
export const codecOfService = (type: number) => (type === 31 || type === 32 ? 'hevc' : [22, 23, 24, 25, 26, 27, 28].includes(type) ? 'h264' : type === 1 ? 'mpeg2' : 'unknown') as 'hevc' | 'h264' | 'mpeg2' | 'unknown';
