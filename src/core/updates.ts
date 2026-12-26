/** شكل بيانات الرصد اليومي، مشترك بين سكربت الفحص والواجهة. */
export type UpdateKind = 'channels' | 'tv' | 'firmware' | 'flash-dump' | 'unknown';
export type Compat = 'verified' | 'review' | 'flash-warning';

export interface UpdateItem {
  id: string;
  title: string;
  brand?: string;
  model?: string;
  chipset?: string;
  version?: string;
  previousVersion?: string;
  kind: UpdateKind;
  status: Compat;
  /** 0–1 */
  confidence: number;
  detectedAt: string;
  publishedAt?: string;
  url: string;
  sourceId: string;
  sourceName: string;
  size?: number;
  flashMB?: number;
  /** مسار المجلد في مكتبة المصدر */
  folder?: string;
  sha256?: string;
  notes?: string;
  classifiedBy: 'rules' | 'gemini' | 'manual';
}
export interface UpdatesFile { generatedAt: string | null; items: UpdateItem[] }

/** ملف متاح دائمًا في صفحة المصدر ويُجدَّد في مكانه (أحدث قالب لكل جهاز). */
export interface LibraryItem {
  id: string;
  title: string;
  /** كلمات بحث يضعها المصدر: أسماء أجهزة أخرى تقبل الملف نفسه */
  aliases: string;
  /** عائلة المعالج كما يكتبها المصدر، أو tv للشاشات */
  group: string;
  url: string;
  sourceId: string;
  sourceName: string;
  /** تاريخ التحديث كما يعلنه المصدر */
  updatedAt?: string;
  firstSeen: string;
}
export interface LibraryFile { generatedAt: string | null; items: LibraryItem[] }
export const itemDate = (i: Pick<UpdateItem, 'publishedAt' | 'detectedAt'>) => i.publishedAt ?? i.detectedAt;

export interface SourceStatus { id: string; name: string; ok: boolean; found: number; added: number; error?: string }
export interface StatusFile {
  lastRun: string | null;
  ok: boolean;
  added: number;
  durationMs: number;
  sources: SourceStatus[];
}

export const KIND_LABEL: Record<UpdateKind, string> = { channels: 'ملف قنوات', tv: 'قنوات شاشة', firmware: 'سوفت وير', 'flash-dump': 'فلاشة كاملة', unknown: 'غير محدد' };
export const COMPAT_LABEL: Record<Compat, string> = { verified: 'موثق', review: 'يحتاج مراجعة', 'flash-warning': 'تحذير فلاشة' };
