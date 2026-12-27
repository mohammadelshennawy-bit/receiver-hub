import { emptyDb, newId, type Channel, type ChannelDb } from '../schema';
import { applyEdits, decodeDvb, element, elements, escapeXml, fromBin, readText, scanJson, toBin, unescapeXml, writeText, type Edit, type JsonNode, type Span } from './text';
import { codecOfService, kindOfService, nextNumbers, renumber, type Inserted, type NewRecord, type Slot, type TvParsed } from './types';

const RADIO = 0x4000;
const hexBytes = (h: string) => Uint8Array.from(h.trim().match(/../g) ?? [], (x) => parseInt(x, 16));

/** يبني الأقمار والترددات من حقول القنوات نفسها. */
export function tpBuilder(db: ChannelDb) {
  const sats = new Map<string, string>();
  const tps = new Map<string, string>();
  return {
    sat(key: string, name: string, position: number) { let id = sats.get(key); if (!id) { id = newId('s'); sats.set(key, id); db.satellites.push({ id, name, position }); } return id; },
    tp(satId: string, freq: number, pol: 'H' | 'V', sr: number) { const key = `${satId}|${freq}|${pol}`; let id = tps.get(key); if (!id) { id = newId('t'); tps.set(key, id); db.transponders.push({ id, satId, freq, pol, sr }); } return id; },
  };
}

/* ---------- GlobalClone XML: من 2012 حتى webOS 4 تقريبًا ---------- */

interface XmlItem { ref: number; span: Span; f: Map<string, Span> }
function xmlItems(s: string): XmlItem[] {
  const ch = element(s, 'CHANNEL');
  const dtv = ch && element(s, 'DTV', ch.start, ch.end);
  if (!dtv) return [];
  return [...elements(s, 'ITEM', dtv.start, dtv.end)].map((span, ref) => {
    const f = new Map<string, Span>();
    for (const m of s.slice(span.start, span.end).matchAll(/<([A-Za-z_]\w*)[^<>]*>([^<]*)<\/\1>/g)) {
      const end = span.start + m.index + m[0].length - m[1].length - 3;
      f.set(m[1], { start: end - m[2].length, end });
    }
    return { ref, span, f };
  });
}
function xmlLive(s: string) {
  const val = (x: XmlItem, k: string) => { const p = x.f.get(k); return p ? s.slice(p.start, p.end) : ''; };
  const n = (x: XmlItem, k: string) => Number(val(x, k)) || 0;
  const all = xmlItems(s).filter((x) => n(x, 'isDeleted') === 0 && x.f.has('prNum') && n(x, 'prNum') > 0);
  const sat = all.filter((x) => n(x, 'sourceIndex') === 7);
  // القائمة المعدّلة: الأقمار إن وُجدت، وإلا الأرضي والكابل. القوائم الأخرى تبقى كما هي
  const isSat = sat.some((x) => kindOfService(n(x, 'serviceType')) === 'tv') || sat.length === all.length;
  const items = (isSat ? sat : all.filter((x) => n(x, 'sourceIndex') !== 7)).flatMap((x) => {
    const kind = kindOfService(n(x, 'serviceType')) ?? (n(x, 'prNum') & RADIO ? 'radio' as const : null);
    return kind ? [{ ...x, kind, number: n(x, 'prNum') & 0x3fff }] : [];
  });
  return { items, val, n, isSat };
}
const envelope = (name: string) => /[\u3000-\u9fff\ue000-\uf8ff]/.test(name);

export function parseLgXml(data: Uint8Array): TvParsed {
  const s = toBin(data);
  const { items, val, n, isSat } = xmlLive(s);
  const db = emptyDb();
  const b = tpBuilder(db);
  const num = (from: number, to: number, tag: string) => { const e = element(s, tag, from, to); return e ? Number(s.slice(e.start, e.end)) || 0 : 0; };
  const satInfo: { name: string; pos: number }[] = [];
  const recs = element(s, 'SatRecordInfo');
  if (recs) for (let i = 0; i < 256; i++) {
    const r = element(s, `idx${i}`, recs.start, recs.end);
    if (!r) break;
    const h = element(s, 'SatelliteNameHex', r.start, r.end);
    const pos = (num(r.start, r.end, 'Angle') + num(r.start, r.end, 'AnglePrec') / 10) * (num(r.start, r.end, 'DirEastWest') ? 1 : -1);
    satInfo.push({ name: h ? decodeDvb(hexBytes(s.slice(h.start, h.end))) : '', pos });
  }
  // الاستقطاب ومعدل الترميز في قائمة منفصلة: 0 = رأسي و1 = أفقي (تأكد بمقارنة ترددات Astra 19.2E المعروفة)
  const tuned: { id: number; freq: number; pol: 'H' | 'V'; sr: number }[] = [];
  const tpl = element(s, 'TPList');
  if (tpl) for (const m of s.slice(tpl.start, tpl.end).matchAll(/<TransponderId[^>]*>(\d+)<[\s\S]*?<Frequency[^>]*>(\d+)<[\s\S]*?<Polarisation[^>]*>(\d+)<[\s\S]*?<SymbolRate[^>]*>(\d+)</g)) tuned.push({ id: Number(m[1]), freq: Number(m[2]), pol: m[3] === '0' ? 'V' : 'H', sr: Number(m[4]) });
  let opaque = false;
  let favs = 4;
  const rows = items.map((x) => {
    const hex = val(x, 'hexVchName');
    let name = hex.trim() ? decodeDvb(hexBytes(hex)) : unescapeXml(readText(val(x, 'vchName'))).trim();
    if (!hex && envelope(name)) {
      opaque = true;
      // نسخ قديمة تضع بايتات DVB داخل غلاف UTF-16
      name = decodeDvb(Uint8Array.from([...name].flatMap((c) => { const u = c.codePointAt(0)!; return u > 0xff ? [u & 0xff, u >> 8] : [u]; })));
    }
    if (x.f.has('favoriteIdxE')) favs = 8;
    const h = val(x, 'usSatelliteHandle');
    const si = satInfo[Number(h)];
    const satId = b.sat(isSat ? h : 'other', isSat ? si?.name || `Sat ${h}` : 'أرضي وكابل', (isSat && si?.pos) || 0);
    const freq = n(x, 'frequency');
    const near = isSat ? tuned.filter((t) => Math.abs(t.freq - freq) <= 1) : [];
    const t = near.find((y) => y.id === n(x, 'physicalNum')) ?? near[0];
    const type = n(x, 'serviceType');
    return { number: x.number, c: {
      id: newId('c'), kind: x.kind, name, ref: x.ref, tpId: b.tp(satId, isSat ? freq : Math.round(freq / 1000), t?.pol ?? 'H', t?.sr ?? 0),
      sid: n(x, 'service_id'), tsid: n(x, 'transport_id'), onid: n(x, 'original_network_id'), vpid: n(x, 'videoPid'), apid: n(x, 'audioPid'), pcr: n(x, 'pcrPid'), pmt: 0,
      scrambled: n(x, 'isScrambled') === 1, codec: codecOfService(type), lock: n(x, 'isBlocked') === 1, skip: n(x, 'isSkipped') === 1, favs: n(x, 'mapType') === 1 ? n(x, 'mapAttr') & 0xff : 0,
    } satisfies Channel };
  });
  if (!rows.length) throw new Error('ملف LG لا يحتوي قنوات. يحدث هذا إذا اختير مزود خدمة جاهز عند ضبط الشاشة.');
  db.channels = rows.sort((a, b2) => a.number - b2.number).map((r) => r.c).sort((a, b2) => (a.kind === b2.kind ? 0 : a.kind === 'tv' ? -1 : 1));
  const model = element(s, 'ModelName');
  return {
    format: 'lg-xml', brand: 'LG', label: 'LG GlobalClone (.TLL XML)', model: model ? s.slice(model.start, model.end) : undefined, db, sampleTested: true,
    caps: { rename: !opaque, remove: 'delete', lock: true, skip: true, favs, ...(isSat && !opaque && { add: { pids: items.some((x) => x.f.has('videoPid')) } }) },
    notes: opaque ? ['أسماء هذا الملف مخزنة بترميز قديم لا يُعاد كتابته بأمان، فتعديل الأسماء متوقف.'] : [],
  };
}

export function insertLgXml(data: Uint8Array, list: NewRecord[]): Inserted {
  const s = toBin(data);
  const { items, n } = xmlLive(s);
  const next = nextNumbers(items);
  const last = xmlItems(s).at(-1)!;
  const close = s.indexOf('</ITEM>', last.span.end) + '</ITEM>'.length;
  const nl = s.slice(close).match(/^\r?\n/)?.[0] ?? '';
  const blocks = list.map((r) => {
    const x = items.find((i) => i.ref === r.donor);
    if (!x) throw new Error('السجل المطلوب نسخه غير موجود في الملف.');
    const values: Record<string, number> = { prNum: next(r.kind) | (n(x, 'prNum') & ~0x3fff), service_id: r.sid, programNo: r.sid, videoPid: r.vpid, audioPid: r.apid, pcrPid: r.pcr || r.vpid || r.apid, isScrambled: r.scrambled ? 1 : 0, isBlocked: 0, isSkipped: 0, isUserSelCHNo: 1, mapAttr: n(x, 'mapAttr') & ~0xff };
    for (const [k] of x.f) if (k.startsWith('favoriteIdx')) values[k] = 250;
    const edits = Object.entries(values).flatMap(([k, v]): Edit[] => { const p = x.f.get(k); return p ? [{ start: p.start - x.span.start, end: p.end - x.span.start, text: String(v) }] : []; });
    return `<ITEM>${applyEdits(s.slice(x.span.start, x.span.end), edits)}</ITEM>`;
  });
  return { data: fromBin(s.slice(0, close) + blocks.map((b) => nl + b).join('') + s.slice(close)), refs: list.map((_, i) => last.ref + 1 + i) };
}
export function writeLgXml(data: Uint8Array, db: ChannelDb): Uint8Array {
  const s = toBin(data);
  const { items, val, n } = xmlLive(s);
  const { number, removed } = renumber(items as Slot[], db);
  const byRef = new Map(db.channels.map((c) => [c.ref!, c]));
  const orig = new Map(parseLgXml(data).db.channels.map((c) => [c.ref!, c]));
  const edits: Edit[] = [];
  const topFav = new Map<string, number>();
  for (const x of items) for (const [k] of x.f) if (k.startsWith('favoriteIdx') && n(x, k) !== 250) topFav.set(k, Math.max(topFav.get(k) ?? -1, n(x, k)));
  for (const x of items) {
    const set = (k: string, v: string) => { const p = x.f.get(k); if (p && s.slice(p.start, p.end) !== v) edits.push({ ...p, text: v }); };
    const nr = number.get(x.ref)!;
    const flags = n(x, 'prNum') & ~0x3fff;
    if (removed.has(x.ref)) { set('isDeleted', '1'); set('isUserSelCHNo', '0'); set('mapType', String(n(x, 'mapType') | 2)); set('prNum', String(nr | flags)); continue; }
    if (nr !== x.number) { set('prNum', String(nr | flags)); set('isUserSelCHNo', '1'); }
    const c = byRef.get(x.ref)!;
    const o = orig.get(x.ref)!;
    if (c.lock !== o.lock) set('isBlocked', c.lock ? '1' : '0');
    if (c.skip !== o.skip) set('isSkipped', c.skip ? '1' : '0');
    if (c.name !== o.name) {
      const ascii = /^[\x20-\x7e]*$/.test(c.name);
      const bytes = new TextEncoder().encode(c.name);
      const hex = Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
      set('vchName', ascii ? escapeXml(c.name) : x.f.has('hexVchName') ? ' ' : writeText(escapeXml(c.name)));
      set('hexVchName', /[A-F]/.test(val(x, 'hexVchName')) ? ((ascii ? '' : '15') + hex).toUpperCase() : (ascii ? '' : '15') + hex);
      set('notConvertedLengthOfVchName', String(c.name.length + (ascii ? 0 : 1)));
    }
    if (c.favs !== o.favs && (n(x, 'mapType') === 1)) {
      set('mapAttr', String((n(x, 'mapAttr') & ~0xff) | (c.favs & 0xff)));
      for (const [k] of x.f) if (k.startsWith('favoriteIdx')) {
        const bit = 1 << (k.charCodeAt(11) - 65);
        if ((c.favs & bit) === (o.favs & bit)) continue;
        const top = (topFav.get(k) ?? 0) + 1;
        if (c.favs & bit) topFav.set(k, top);
        set(k, c.favs & bit ? String(top) : '250');
      }
    }
  }
  return fromBin(applyEdits(s, edits));
}

/* ---------- GlobalClone JSON: ‏webOS 5 وما بعده ---------- */

const OPEN = '<legacybroadcast>';
function legacy(data: Uint8Array) {
  const s = toBin(data);
  const start = s.indexOf(OPEN) + OPEN.length;
  const end = s.indexOf('</legacybroadcast>', start);
  if (start < OPEN.length || end < 0) throw new Error('ملف LG لا يحتوي قسم legacybroadcast.');
  const json = unescapeXml(readText(s.slice(start, end)));
  const root = scanJson(json);
  const get = (o: JsonNode, k: string): unknown => { const p = o.kind === 'object' ? o.props.get(k) : undefined; return p ? JSON.parse(json.slice(p.start, p.end)) : undefined; };
  const list = root.kind === 'object' ? root.props.get('channelList') : undefined;
  if (list?.kind !== 'array') throw new Error('ملف LG لا يحتوي قائمة قنوات.');
  const all = list.items.map((node, ref) => ({ node, ref, source: String(get(node, 'sourceIndex') ?? '') })).filter((x) => get(x.node, 'deleted') !== true);
  const sat = all.filter((x) => x.source === 'SATELLITE DIGITAL');
  const items = (sat.length ? sat : all.filter((x) => x.source.includes('DIGITAL'))).flatMap((x) => {
    const major = Number(get(x.node, 'majorNumber'));
    const kind = major & RADIO ? 'radio' as const : kindOfService(Number(get(x.node, 'serviceType')));
    return kind ? [{ ...x, kind, number: major & 0x3fff }] : [];
  });
  return { s, start, end, json, root, items, get, isSat: sat.length > 0 };
}

export function parseLgJson(data: Uint8Array): TvParsed {
  const { s, root, items, get, isSat } = legacy(data);
  const db = emptyDb();
  const b = tpBuilder(db);
  const satInfo = new Map<string, { name: string; pos: number }>();
  const tpInfo = new Map<string, { pol: 'H' | 'V'; sr: number }>();
  for (const x of ((get(root, 'satelliteList') as Record<string, any>[] | undefined) ?? [])) {
    const m = /([\d.]+)\s*°?\s*([EW])/i.exec(`${x.satLocation ?? ''} ${x.satelliteName ?? ''}`);
    satInfo.set(String(x.satelliteId), { name: String(x.satelliteName ?? x.satelliteId), pos: m ? Number(m[1]) * (/w/i.test(m[2]) ? -1 : 1) : 0 });
    for (const t of x.TransponderList ?? []) tpInfo.set(`${x.satelliteId}|${t.frequency}|${t.TSID}`, { pol: /^v/i.test(t.polarization) ? 'V' : 'H', sr: Number(t.symbolRate) || 0 });
  }
  const rows = items.map(({ node, ref, kind, number }) => {
    const v = (k: string) => Number(get(node, k)) || 0;
    const sid = String(get(node, 'satelliteId') ?? '');
    const info = satInfo.get(sid);
    const satId = b.sat(isSat ? sid : 'other', isSat ? info?.name ?? `Sat ${sid}` : 'أرضي وكابل', info?.pos ?? 0);
    const t = tpInfo.get(`${sid}|${v('frequency')}|${v('TSID')}`);
    const b64 = String(get(node, 'chNameBase64') ?? '');
    const type = v('serviceType');
    return { number, c: {
      id: newId('c'), kind, ref, name: String(get(node, 'channelName') ?? '').trim() || (b64 ? decodeDvb(fromBin(atob(b64))) : ''), tpId: b.tp(satId, v('frequency') >= 100000 ? Math.round(v('frequency') / 1000) : v('frequency'), t?.pol ?? 'H', t?.sr ?? 0),
      sid: v('SVCID') || v('programNum'), tsid: v('TSID'), onid: v('ONID'), vpid: v('videoPid') & 0x1fff, apid: v('audioPid') & 0x1fff, pcr: v('pcrPid') & 0x1fff, pmt: 0,
      scrambled: get(node, 'scrambled') === true, codec: codecOfService(type), lock: get(node, 'locked') === true, skip: get(node, 'skipped') === true, favs: 0,
    } satisfies Channel };
  });
  if (!rows.length) throw new Error('ملف LG لا يحتوي قنوات.');
  db.channels = rows.sort((x, y) => x.number - y.number).map((r) => r.c).sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'tv' ? -1 : 1));
  const model = element(s, 'modelName') ?? element(s, 'ModelName');
  return {
    format: 'lg-json', brand: 'LG', label: 'LG webOS 5+ (.TLL JSON)', model: model ? s.slice(model.start, model.end) : undefined, db, sampleTested: true,
    caps: { rename: true, remove: 'hide', lock: true, skip: true, favs: 0, ...(isSat && { add: { pids: true } }) },
    notes: ['بعض إصدارات webOS 5 وما بعدها ترفض استيراد القوائم المعدّلة أو تتجاهل ترتيبها. القنوات المحذوفة تُنقل للنهاية وتُخفى.'],
  };
}

export function insertLgJson(data: Uint8Array, list: NewRecord[]): Inserted {
  const { s, start, end, json, root, items, get } = legacy(data);
  const next = nextNumbers(items);
  const all = root.kind === 'object' ? root.props.get('channelList') : undefined;
  if (all?.kind !== 'array') throw new Error('ملف LG لا يحتوي قائمة قنوات.');
  const blocks = list.map((r) => {
    const x = items.find((i) => i.ref === r.donor);
    if (!x) throw new Error('السجل المطلوب نسخه غير موجود في الملف.');
    const values: Record<string, unknown> = { majorNumber: next(r.kind) | (Number(get(x.node, 'majorNumber')) & ~0x3fff), SVCID: r.sid, programNum: r.sid, videoPid: r.vpid || 0x1fff, audioPid: r.apid || 0x1fff, pcrPid: r.pcr || r.vpid || r.apid, scrambled: r.scrambled, locked: false, skipped: false, Invisible: false };
    const at = x.node.start;
    const edits = Object.entries(values).flatMap(([k, v]): Edit[] => { const p = x.node.kind === 'object' ? x.node.props.get(k) : undefined; return p ? [{ start: p.start - at, end: p.end - at, text: JSON.stringify(v) }] : []; });
    return applyEdits(json.slice(at, x.node.end), edits);
  });
  if (writeText(escapeXml(json)) !== s.slice(start, end)) throw new Error('ترميز XML في هذا الملف مختلف عن المتوقع، فلا يمكن ضمان بقاء باقي بياناته كما هي.');
  const at = all.items.at(-1)!.end;
  return { data: fromBin(s.slice(0, start) + writeText(escapeXml(json.slice(0, at) + blocks.map((b) => ',' + b).join('') + json.slice(at))) + s.slice(end)), refs: list.map((_, i) => all.items.length + i) };
}
export function writeLgJson(data: Uint8Array, db: ChannelDb): Uint8Array {
  const { s, start, end, json, items, get } = legacy(data);
  const { number, removed } = renumber(items as Slot[], db);
  const byRef = new Map(db.channels.map((c) => [c.ref!, c]));
  const orig = new Map(parseLgJson(data).db.channels.map((c) => [c.ref!, c]));
  const edits: Edit[] = [];
  for (const x of items) {
    const set = (k: string, v: unknown) => { const p = x.node.kind === 'object' ? x.node.props.get(k) : undefined; if (p && JSON.stringify(get(x.node, k)) !== JSON.stringify(v)) edits.push({ start: p.start, end: p.end, text: JSON.stringify(v) }); };
    if (number.get(x.ref) !== x.number) set('majorNumber', number.get(x.ref)! | (Number(get(x.node, 'majorNumber')) & ~0x3fff));
    if (removed.has(x.ref)) { set('Invisible', true); set('skipped', true); continue; }
    const c = byRef.get(x.ref)!;
    const o = orig.get(x.ref)!;
    if (c.lock !== o.lock) set('locked', c.lock);
    if (c.skip !== o.skip) set('skipped', c.skip);
    if (c.name !== o.name) { set('channelName', c.name); set('chNameBase64', btoa(writeText(c.name))); }
  }
  if (!edits.length) return data.slice();
  // خارج القسم المعدّل تبقى البايتات كما هي؛ والقسم نفسه يُعاد تهريبه بقواعد XML نفسها
  if (writeText(escapeXml(json)) !== s.slice(start, end)) throw new Error('ترميز XML في هذا الملف مختلف عن المتوقع، فلا يمكن ضمان بقاء باقي بياناته كما هي.');
  return fromBin(s.slice(0, start) + writeText(escapeXml(applyEdits(json, edits))) + s.slice(end));
}
