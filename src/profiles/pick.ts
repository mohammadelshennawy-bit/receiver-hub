import { parseBinary } from '../core/binary/engine';
import type { BinaryProfile } from '../core/binary/profile';
import type { DeviceProfile } from './device';

export const deviceLabel = (d: Pick<DeviceProfile, 'manufacturer' | 'model' | 'group'>) => d.group?.label ?? `${d.manufacturer} ${d.model}`;

/** أسماء الجهاز المتاحة لاسم الملف، والأول هو المقترح. */
export const fileNamesOf = (d: DeviceProfile) => (d.group?.fileNames.length ? d.group.fileNames : [`${d.manufacturer} ${d.model}`]);

/** هل يُكتب للجهاز بصيغة هذا الملف؟ المجموعة يلزمها أيضًا تركيب السجل نفسه. */
export function acceptsBinary(d: DeviceProfile, b?: { template: Uint8Array; profile: BinaryProfile }): boolean {
  if (!b || (d.adapter.binaryProfiles.length && !d.adapter.binaryProfiles.includes(b.profile.id))) return false;
  if (!d.group) return true;
  try { return d.group.recordSizes.includes(parseBinary(b.profile, b.template).info.recordSize); } catch { return false; }
}

/** اختيار المستخدم أولًا، ثم الإعداد الجاهز المناسب للملف المفتوح، ثم أول جهاز يناسبه. */
export const pickDevice = (devices: DeviceProfile[], chosen: string | null, b?: { template: Uint8Array; profile: BinaryProfile }): DeviceProfile =>
  devices.find((d) => d.id === chosen) ?? devices.find((d) => d.group && acceptsBinary(d, b)) ?? devices.find((d) => acceptsBinary(d, b)) ?? devices[0];
