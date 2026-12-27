import { z } from 'zod';

/** ملف تعريف الجهاز (Device Profile). JSON فقط؛ لا يحتاج تعديلًا في الكود. */
export const adapterStatus = z.enum(['full', 'experimental', 'needs-template']);
export type AdapterStatus = z.infer<typeof adapterStatus>;

export const deviceProfileSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/, 'أحرف إنجليزية صغيرة وأرقام وشرطات فقط'),
  /** الأصغر يظهر أولًا في القوائم */
  priority: z.number().int().default(50),
  manufacturer: z.string().min(1),
  model: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  /** كلمات تعني هذا الموديل بعينه في عناوين الملفات المرصودة */
  matchTerms: z.array(z.string().min(3)).default([]),
  /** كلمات تعني نسخة أخرى من الموديل، مثل Plus، فلا يُنسب الملف إلى هذا الموديل */
  excludeTerms: z.array(z.string().min(3)).default([]),
  /** أسماء ملفات القنوات المشتركة بين أجهزة نفس المعالج، مثل «صن بلص داكي». لملفات القنوات فقط، ولا تُستخدم للسوفت أبدًا */
  channelTerms: z.array(z.string().min(3)).default([]),
  /** كلمات الماركة أو العائلة: ملفات قريبة قد تخص موديلًا آخر، وتُعرض منفصلة بتنبيه */
  relatedTerms: z.array(z.string().min(3)).default([]),
  /** النسخ التي بيع بها الموديل. كل نسخة مزيج محدد من معالج وفلاش. */
  variants: z.array(z.object({
    chipset: z.string().min(1),
    flashMB: z.union([z.literal(4), z.literal(8), z.literal(16)]),
    note: z.string().optional(),
  }).strict()).default([]),
  /**
   * إعداد جاهز لمجموعة أجهزة تتشارك ملف القنوات نفسه، يُختار دفعة واحدة.
   * التوافق يُفحص من تركيب الملف (حجم السجل)، فلا يُطلب معالج ولا فلاش ولا رقم هاردوير.
   */
  group: z.object({
    label: z.string().min(1),
    /** نوع الملف كما يظهر للمستخدم، مثل Normal DK-OTP */
    format: z.string().min(1),
    /** أسماء يختار المستخدم منها لتسمية الناتج، والأول هو المقترح. فارغة = اسم الموديل */
    fileNames: z.array(z.string().min(1)).default([]),
    chipsets: z.array(z.string()).min(1), suffixes: z.array(z.string()).default([]),
    recordSizes: z.array(z.number().int().positive()).min(1), testedOn: z.string().optional(),
  }).strict().optional(),
  /** أرقام البوردة/الهاردوير المؤكدة. فارغة = يجب أن يدخلها المستخدم من شاشة «معلومات الجهاز». */
  hardwareIds: z.array(z.string()).default([]),
  /** قراءات فعلية من شاشة «الإصدار» لأجهزة حقيقية */
  knownUnits: z.array(z.object({
    hardwareId: z.string(), software: z.string().optional(), firmware: z.string().optional(),
    buildDate: z.string().optional(), source: z.string(),
  }).strict()).default([]),
  /** نوع السوفت / الواجهة، مثل HSP V2 أو Vanilla أو DaVinci */
  softwareFamilies: z.array(z.string()).default([]),
  server: z.string().default('غير محدد'),
  remote: z.string().default('غير محدد'),
  channelExtensions: z.array(z.string().startsWith('.')).min(1),
  hevc: z.boolean().default(false),
  adapter: z.object({
    id: z.string(),
    status: adapterStatus,
    /** معرّفات الصيغ الثنائية المقبولة. فارغة = أي صيغة مسجلة تطابق الملف المرجعي. */
    binaryProfiles: z.array(z.string()).default([]),
    hardwareTested: z.boolean().default(false),
    note: z.string().default(''),
  }).strict(),
  safety: z.object({
    requireChipsetMatch: z.boolean().default(true),
    requireFlashMatch: z.boolean().default(true),
    requireHardwareId: z.boolean().default(true),
    maxChannels: z.number().int().positive().optional(),
    maxTransponders: z.number().int().positive().optional(),
  }).strict(),
  notes: z.array(z.string()).default([]),
  sources: z.array(z.string()).default([]),
}).strict();

export type DeviceProfile = z.infer<typeof deviceProfileSchema>;

export const STATUS_LABEL: Record<AdapterStatus, string> = {
  full: 'مدعوم بالكامل',
  experimental: 'تجريبي',
  'needs-template': 'يتطلب ملفًا مرجعيًا من الجهاز',
};
