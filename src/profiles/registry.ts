import { binaryProfileSchema, type BinaryProfile } from '../core/binary/profile';
import { deviceProfileSchema, type DeviceProfile } from './device';

/** أي JSON يوضع في devices/ أو binary/ يُسجَّل تلقائيًا وقت البناء. */
const devices = import.meta.glob<unknown>('./devices/*.json', { eager: true, import: 'default' });
const binaries = import.meta.glob<unknown>('./binary/*.json', { eager: true, import: 'default' });

export const BUILTIN_DEVICES: DeviceProfile[] = Object.values(devices).map((d) => deviceProfileSchema.parse(d));
export const BUILTIN_BINARY: BinaryProfile[] = Object.values(binaries).map((d) => binaryProfileSchema.parse(d));

export type ProfileKind = 'device' | 'binary';
export type ParsedProfile = { kind: 'device'; profile: DeviceProfile } | { kind: 'binary'; profile: BinaryProfile };

/** يقرأ JSON أدخله المستخدم ويحدد نوعه ويتحقق منه. */
export function parseProfileJson(text: string): { ok: true; value: ParsedProfile } | { ok: false; errors: string[] } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) { return { ok: false, errors: [`JSON غير صالح: ${(e as Error).message}`] }; }
  const isBinary = typeof raw === 'object' && raw !== null && 'magic' in raw;
  const res = isBinary ? binaryProfileSchema.safeParse(raw) : deviceProfileSchema.safeParse(raw);
  if (!res.success) return { ok: false, errors: res.error.issues.map((i) => `${i.path.join('.') || '(الجذر)'}: ${i.message}`) };
  return { ok: true, value: (isBinary ? { kind: 'binary', profile: res.data } : { kind: 'device', profile: res.data }) as ParsedProfile };
}
