import { injectBinary } from '../../binary/engine';
import type { Check, DeviceAdapter, ExportContext } from '../types';

/** أساس كل المحولات الثنائية: حقن داخل ملف مرجعي مستخرج من الجهاز. */
export function templateAdapter(id: string, label: string, checks: (ctx: ExportContext) => Check[] = () => []): DeviceAdapter {
  return { id, label, checks, export: (ctx) => injectBinary(ctx.reference.profile, ctx.reference.bytes, ctx.db) };
}
