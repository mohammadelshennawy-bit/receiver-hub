import type { InjectionReport } from '../binary/engine';
import type { BinaryProfile } from '../binary/profile';
import type { ChannelDb } from '../schema';
import type { DeviceProfile } from '../../profiles/device';

export interface DeviceIdentity { chipset: string; flashMB: number | null; hardwareId: string }

export interface ReferenceFile {
  name: string;
  bytes: Uint8Array;
  profile: BinaryProfile;
  /** ملف تجريبي مولَّد، لا يخص أي جهاز */
  synthetic?: boolean;
}

export interface ExportContext {
  db: ChannelDb;
  device: DeviceProfile;
  target: DeviceIdentity;
  /** بيانات الجهاز الذي استُخرج منه الملف المرجعي */
  origin: DeviceIdentity;
  reference: ReferenceFile | null;
}

/**
 * pass: سليم — warn: يحتاج اطلاعًا — confirm: يحتاج كتابة اسم الموديل للمتابعة — block: لا يمكن تجاوزه.
 */
export type Severity = 'pass' | 'warn' | 'confirm' | 'block';
export interface Check { id: string; severity: Severity; title: string; detail: string }

export interface ExportResult { bytes: Uint8Array; report: InjectionReport }

/** محول التصدير: يترجم المخطط الموحد إلى صيغة جهاز. لكل معالج/موديل محول مستقل. */
export interface DeviceAdapter {
  id: string;
  label: string;
  /** فحوص خاصة بهذا المعالج فوق فحوص بوابة الأمان العامة */
  checks(ctx: ExportContext): Check[];
  /** يرمي خطأ إن تعذّر الحقن */
  export(ctx: ExportContext & { reference: ReferenceFile }): ExportResult;
}
