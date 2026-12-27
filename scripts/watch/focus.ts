import { readdirSync, readFileSync } from 'node:fs';
import { RECEIVER_BRANDS } from '../../src/core/brands';
import { deviceLabel } from '../../src/profiles/pick';
import { followUpdate, isMain, matchesDevice, itemText, type Followed, type Match } from '../../src/core/follow';
import type { UpdateItem } from '../../src/core/updates';
import { TV_BRANDS } from '../../src/data/tv';
import { deviceProfileSchema, type DeviceProfile } from '../../src/profiles/device';

export const loadDevices = (dir = 'src/profiles/devices'): DeviceProfile[] =>
  readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => deviceProfileSchema.parse(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')))).sort((a, b) => a.priority - b.priority);

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * ما تُرسل عنه الإشعارات. بلا إعداد: الأجهزة الأساسية وملفات الشاشات.
 * WATCH_DEVICES: معرّفات أجهزة أو ماركات ريسيفر أو شاشات، أو all لكل جديد. WATCH_CHIPSETS: معالجات.
 */
export function focusFromEnv(env: Record<string, string | undefined>, devices: DeviceProfile[]): Followed | 'all' {
  const want = list(env.WATCH_DEVICES).map((s) => s.toLowerCase());
  const chipsets = list(env.WATCH_CHIPSETS).map((s) => s.toUpperCase());
  if (want.includes('all')) return 'all';
  if (!want.length && !chipsets.length) return { chosen: false, devices: devices.filter(isMain), brands: [], chipsets: [], tvs: TV_BRANDS };
  const named = (name: string) => want.includes(name.toLowerCase());
  const known = new Set([...devices.map((d) => d.id), ...RECEIVER_BRANDS.map((b) => b.name.toLowerCase()), ...TV_BRANDS.map((b) => b.name.toLowerCase())]);
  for (const w of want) if (!known.has(w)) console.warn(`WATCH_DEVICES: اسم غير معروف: ${w}`);
  return { chosen: true, devices: devices.filter((d) => named(d.id)), brands: RECEIVER_BRANDS.filter((b) => named(b.name)), chipsets, tvs: TV_BRANDS.filter((b) => named(b.name)) };
}

/** الموديل نفسه أولًا، ثم القريب منه. */
export function pickFocused(items: UpdateItem[], f: Followed | 'all'): { item: UpdateItem; match: Match }[] {
  if (f === 'all') return items.map((item) => ({ item, match: 'exact' }));
  return items.flatMap((item) => { const match = followUpdate(f, item); return match ? [{ item, match }] : []; }).sort((a, b) => Number(a.match === 'near') - Number(b.match === 'near'));
}

/** جدول ملخص الفحص للأجهزة الأساسية: الجديد اليوم وإجمالي المرصود. */
export const focusTable = (devices: DeviceProfile[], added: UpdateItem[], all: UpdateItem[]) => {
  const n = (d: DeviceProfile, xs: UpdateItem[], m: Match) => xs.filter((i) => i.kind !== 'tv' && matchesDevice(d, itemText(i), i.kind === 'channels') === m).length;
  return `| الجهاز | جديد للموديل | جديد قريب منه | إجمالي الموديل |\n|---|---|---|---|\n${devices.filter(isMain).map((d) => `| ${deviceLabel(d)} | ${n(d, added, 'exact')} | ${n(d, added, 'near')} | ${n(d, all, 'exact')} |`).join('\n')}`;
};
