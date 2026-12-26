import { z } from 'zod';

/**
 * ملف التعريف الثنائي (Binary Profile): وصف تصريحي لبنية ملف قنوات ثنائي.
 * إضافة جهاز جديد = إضافة JSON يطابق هذا المخطط، دون كتابة كود.
 */
const int = z.enum(['u8', 'u16', 'u32']);

const numField = z.object({
  offset: z.number().int().min(0),
  type: int,
  /** يعزل البتات المعنية؛ باقي بتات الكلمة تُحفظ كما هي عند الكتابة */
  mask: z.number().int().positive().optional(),
  /** القيمة المخزنة = القيمة الفعلية × scale */
  scale: z.number().positive().optional(),
  /** ترجمة القيم المخزنة إلى قيم المخطط الموحد، مثل {"0":"V","1":"H"} */
  map: z.record(z.string(), z.string()).optional(),
}).strict();
const textField = z.object({ offset: z.number().int().min(0), size: z.number().int().min(2) }).strict();
const initBytes = z.array(z.tuple([z.number().int().min(0), z.number().int().min(0).max(255)])).default([]);

export const binaryProfileSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  description: z.string().default(''),
  /** من أين عُرفت البنية */
  evidence: z.array(z.string()).min(1),
  extensions: z.array(z.string().startsWith('.')).min(1),
  endian: z.enum(['little', 'big']),
  magic: z.object({ offset: z.number().int().min(0), hex: z.string().regex(/^([0-9a-f]{2})+$/i) }).strict(),
  headerSize: z.number().int().positive(),
  versionField: z.object({ offset: z.number().int().min(0), type: int }).strict().optional(),
  counts: z.object({
    satellites: numField, transponders: numField, tv: numField, radio: numField,
  }).strict(),
  tableOrder: z.array(z.enum(['satellites', 'transponders', 'tv', 'radio'])).length(4),
  footerSize: z.number().int().min(0).default(0),
  /** none: الحجم يتبع عدد السجلات. template: الحجم ثابت ويساوي حجم الملف المرجعي ويُملأ الفراغ. */
  padding: z.object({ mode: z.enum(['none', 'template']), fill: z.number().int().min(0).max(255).default(255) }).strict(),
  checksum: z.object({
    algo: z.enum(['none', 'crc32', 'crc32-mpeg2', 'crc16-ccitt', 'sum8', 'sum16', 'sum32', 'xor8']),
    /** سالب = من نهاية الملف */
    offset: z.number().int().optional(),
    type: int.optional(),
    start: z.number().int().min(0).default(0),
    /** سالب أو صفر = من نهاية الملف؛ بايتات الـ Checksum نفسها تُعامل كأصفار إن وقعت داخل المدى */
    end: z.number().int().default(0),
  }).strict().refine((c) => c.algo === 'none' || (c.offset !== undefined && c.type), 'checksum يحتاج offset وtype'),
  satellite: z.object({
    size: z.number().int().positive(), init: initBytes,
    fields: z.object({
      name: textField, position: numField, west: numField.optional(),
      lnbLow: numField.optional(), lnbHigh: numField.optional(),
    }).strict(),
  }).strict(),
  transponder: z.object({
    size: z.number().int().positive(), init: initBytes,
    fields: z.object({
      name: textField.optional(), freq: numField, sr: numField, satIndex: numField, pol: numField,
    }).strict(),
  }).strict(),
  channel: z.object({
    /** أحجام السجل المعروفة. تُستنتج النسخة من حجم الملف. */
    sizes: z.array(z.object({ size: z.number().int().positive(), label: z.string() }).strict()).min(1),
    /** أقصى حجم سجل غير معروف نقبل قراءته كنسخة غير موثقة */
    maxUnknownSize: z.number().int().positive().optional(),
    /** البايتات الأولى المشتركة بين كل النسخ */
    sharedPrefix: z.number().int().positive(),
    init: initBytes,
    fields: z.object({
      name: textField, tpIndex: numField, sid: numField, kind: numField.optional(),
      tsid: numField.optional(), onid: numField.optional(), favs: numField.optional(),
      scrambled: numField.optional(), vpid: numField.optional(), apid: numField.optional(),
      pcr: numField.optional(), pmt: numField.optional(), codec: numField.optional(),
      hdFlag: numField.optional(), lock: numField.optional(), skip: numField.optional(),
    }).strict(),
  }).strict(),
  favorites: z.object({
    count: z.number().int().min(0).max(16),
    names: z.array(z.string()).default([]),
    /** true: الصيغة موثقة بمجموعة واحدة فقط لكل قناة */
    exclusive: z.boolean().default(false),
  }).strict(),
  defaultEncoding: z.enum(['latin1', 'windows-1256', 'iso-8859-6', 'utf-8']).default('latin1'),
  limits: z.object({
    satellites: z.number().int().positive(), transponders: z.number().int().positive(), channels: z.number().int().positive(),
  }).strict(),
}).strict();

export type BinaryProfile = z.infer<typeof binaryProfileSchema>;
export type NumField = z.infer<typeof numField>;
