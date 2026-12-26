import { hasPid, indexDb, type Channel, type ChannelDb, type Polarization, type Transponder } from '../schema';

export type Issue = 'duplicate' | 'placeholder' | 'no-streams' | 'no-transponder';
export const ISSUE_LABEL: Record<Issue, string> = {
  duplicate: 'مكررة', placeholder: 'بلا اسم حقيقي', 'no-streams': 'بلا صوت أو صورة', 'no-transponder': 'بلا تردد',
};

const PLACEHOLDER = /^(|[-_.\s]+|(sid|service|ch|channel|prog(ram)?|new|no name|unknown|test|قناة|بدون اسم)[\s_\-:#]*\d*)$/i;

/** الهوية الفعلية للقناة على القمر: الموقع + التردد + الاستقطاب + SID. */
export function serviceKey(c: Channel, tp: Transponder | undefined, position: number | undefined): string {
  return `${c.kind}|${position?.toFixed(1)}|${tp?.freq}|${tp?.pol}|${c.sid}`;
}

export function findIssues(db: ChannelDb): Map<string, Issue[]> {
  const ix = indexDb(db);
  const seen = new Set<string>();
  const out = new Map<string, Issue[]>();
  for (const c of db.channels) {
    const issues: Issue[] = [];
    const tp = c.tpId ? ix.tp.get(c.tpId) : undefined;
    if (!tp) issues.push('no-transponder');
    // SID = 0 يعني أن المصدر لم يذكره، فلا يصلح للمقارنة وحده
    const key = serviceKey(c, tp, tp && ix.sat.get(tp.satId)?.position) + (c.sid ? '' : `|${c.name.trim().toLowerCase()}`);
    if (tp && seen.has(key)) issues.push('duplicate');
    seen.add(key);
    if (PLACEHOLDER.test(c.name.trim())) issues.push('placeholder');
    // لا نحكم إلا إذا كان المصدر يحمل معلومات PID أصلًا (سجل ثنائي)
    if (c.raw && c.raw.format !== 'satcodx' && !hasPid(c.apid) && (c.kind === 'radio' || !hasPid(c.vpid))) issues.push('no-streams');
    if (issues.length) out.set(c.id, issues);
  }
  return out;
}

/** يحذف التكرار ويُبقي النسخة الأولى، مع ضم مفضلات النسخ المحذوفة إليها. */
export function removeDuplicates(db: ChannelDb): { db: ChannelDb; removed: number } {
  const ix = indexDb(db);
  const first = new Map<string, number>();
  const out: Channel[] = [];
  for (const c of db.channels) {
    const tp = c.tpId ? ix.tp.get(c.tpId) : undefined;
    const key = serviceKey(c, tp, tp && ix.sat.get(tp.satId)?.position) + (c.sid ? '' : `|${c.name.trim().toLowerCase()}`);
    const at = tp ? first.get(key) : undefined;
    if (at === undefined) { if (tp) first.set(key, out.length); out.push(c); continue; }
    if (c.favs & ~out[at].favs) out[at] = { ...out[at], favs: out[at].favs | c.favs };
  }
  return { db: { ...db, channels: out }, removed: db.channels.length - out.length };
}

export function emptyTransponders(db: ChannelDb): Transponder[] {
  const used = new Set(db.channels.map((c) => c.tpId));
  return db.transponders.filter((t) => !used.has(t.id));
}

export function removeTransponders(db: ChannelDb, ids: Set<string>): ChannelDb {
  return {
    ...db,
    transponders: db.transponders.filter((t) => !ids.has(t.id)),
    channels: db.channels.filter((c) => !c.tpId || !ids.has(c.tpId)),
  };
}

export interface TpChange { from: { freq: number; pol: Polarization }; to: { freq: number; pol: Polarization; sr?: number } }

/** سطر لكل تغيير: ‎"11843 H -> 11861 V 27500"‎ */
export function parseTpChanges(text: string): { changes: TpChange[]; errors: string[] } {
  const changes: TpChange[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const m = /^\s*(\d{4,5})\s*([HVLR])\s*(?:->|=>|→|←|,|;|=)\s*(\d{4,5})\s*([HVLR])(?:\s*[,;]?\s*(\d{3,5}))?\s*$/i.exec(line);
    if (!m) { errors.push(`السطر ${i + 1}: ${line.trim()}`); return; }
    changes.push({
      from: { freq: +m[1], pol: m[2].toUpperCase() as Polarization },
      to: { freq: +m[3], pol: m[4].toUpperCase() as Polarization, sr: m[5] ? +m[5] : undefined },
    });
  });
  return { changes, errors };
}

export function applyTpChanges(db: ChannelDb, changes: TpChange[], satId?: string): { db: ChannelDb; updated: number; notFound: TpChange[] } {
  const hits = new Set<TpChange>();
  let updated = 0;
  const transponders = db.transponders.map((t) => {
    if (satId && t.satId !== satId) return t;
    const ch = changes.find((c) => c.from.pol === t.pol && Math.abs(c.from.freq - t.freq) <= 1);
    if (!ch) return t;
    hits.add(ch);
    updated++;
    return { ...t, freq: ch.to.freq, pol: ch.to.pol, sr: ch.to.sr ?? t.sr };
  });
  return { db: { ...db, transponders }, updated, notFound: changes.filter((c) => !hits.has(c)) };
}
