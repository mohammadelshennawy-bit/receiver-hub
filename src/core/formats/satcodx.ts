import { concatBytes } from '../bytes';
import { decodeBytes, encodeText, truncateToBytes } from '../encoding';
import { emptyDb, newChannel, newId, type Channel, type ChannelDb, type Polarization } from '../schema';

/**
 * SatcoDX (.sdx) النصية: سطر لكل قناة، 128 بايت على الأقل، بمواضع ثابتة.
 * الكتابة تعدّل الاسم فقط داخل السطر الأصلي؛ باقي السطر يُنقل كما هو.
 */
const LINE = 128;
const NAME_A = [43, 51] as const;
const NAME_B = [115, 128] as const;
export const SATCODX_NAME_MAX = NAME_A[1] - NAME_A[0] + NAME_B[1] - NAME_B[0];

export const isSatcoDx = (b: Uint8Array) => decodeBytes(b.subarray(0, 7), 'latin1') === 'SATCODX';

const POL: Record<string, Polarization> = { '0': 'V', '1': 'H', '2': 'L', '3': 'R' };
const FEC: Record<string, string> = { '1': '1/2', '2': '2/3', '3': '3/4', '4': '5/6', '5': '7/8' };
const nameOf = (l: string) => (l.slice(...NAME_A) + l.slice(...NAME_B)).replace(/_/g, ' ').trimEnd();

export function parseSatcoDx(data: Uint8Array): ChannelDb {
  const db = emptyDb();
  const sats = new Map<string, string>();
  const tps = new Map<string, string>();
  for (let start = 0; start < data.length;) {
    let end = data.indexOf(10, start);
    end = end < 0 ? data.length : end + 1;
    const bytes = data.slice(start, end);
    start = end;
    const l = decodeBytes(bytes, 'latin1');
    if (!l.startsWith('SATCODX')) { if (l.trim()) throw new Error('سطر غير معروف داخل ملف SatcoDX.'); continue; }
    if (l.replace(/[\r\n]+$/, '').length < LINE - NAME_B[1] + NAME_B[0]) throw new Error('سطر SatcoDX أقصر من المتوقع.');
    const num = (a: number, b: number) => parseInt(l.slice(a, b), 10) || 0;
    const satName = l.slice(10, 28).trim();
    const pos = num(51, 55) / 10;
    let satId = sats.get(satName);
    if (!satId) {
      satId = newId('s');
      sats.set(satName, satId);
      db.satellites.push({ id: satId, name: satName, position: pos > 180 ? pos - 360 : pos });
    }
    const freq = Math.round(num(33, 42) / 1000);
    const pol = POL[l[42]] ?? 'H';
    const sr = num(69, 74);
    const key = `${satId}|${freq}|${pol}|${sr}`;
    let tpId = tps.get(key);
    if (!tpId) {
      tpId = newId('t');
      tps.set(key, tpId);
      db.transponders.push({ id: tpId, satId, freq, pol, sr, fec: FEC[l[74]] });
    }
    db.channels.push(newChannel({
      name: nameOf(l), kind: l[28] === 'R' ? 'radio' : 'tv', tpId,
      sid: num(87, 92), onid: num(92, 97), tsid: num(97, 102), raw: { format: 'satcodx', bytes },
    }));
  }
  return db;
}

export function writeSatcoDx(channels: Channel[]): { bytes: Uint8Array; truncated: { from: string; to: string }[] } {
  const truncated: { from: string; to: string }[] = [];
  const lines = channels.map((c) => {
    if (c.raw?.format !== 'satcodx') throw new Error(`القناة «${c.name}» لم تأتِ من ملف SatcoDX. هذه الصيغة تقبل إعادة التسمية والترتيب والحذف فقط.`);
    const line = c.raw.bytes.slice();
    if (nameOf(decodeBytes(line, 'latin1')) === c.name) return line;
    const { unmapped } = encodeText(c.name, 'latin1');
    if (unmapped.length) throw new Error(`الاسم «${c.name}» يحتوي حروفًا لا تدعمها SatcoDX (لاتينية فقط).`);
    const name = truncateToBytes(c.name, SATCODX_NAME_MAX, 'latin1');
    if (name !== c.name) truncated.push({ from: c.name, to: name });
    const padded = encodeText(name.padEnd(SATCODX_NAME_MAX, ' '), 'latin1').bytes;
    const split = NAME_A[1] - NAME_A[0];
    line.set(padded.subarray(0, split), NAME_A[0]);
    // لا نتجاوز نهاية السطر إن كان أقصر من 128
    const room = Math.max(0, Math.min(NAME_B[1], line.findIndex((b) => b === 10 || b === 13) < 0 ? line.length : line.findIndex((b) => b === 10 || b === 13)) - NAME_B[0]);
    line.set(padded.subarray(split, split + room), NAME_B[0]);
    return line;
  });
  return { bytes: concatBytes(lines), truncated };
}
