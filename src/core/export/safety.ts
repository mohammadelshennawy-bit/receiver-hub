import { equalBytes } from '../bytes';
import { injectBinary, parseBinary, verifyChecksum } from '../binary/engine';
import { normalizeArabic } from '../encoding';
import { indexDb, type ChannelDb } from '../schema';
import { adapterFor } from './adapters';
import type { Check, ExportContext, ExportResult, Severity } from './types';

const norm = (s: string) => s.trim().toUpperCase().replace(/[\s_\-.]+/g, '');

function identityChecks(ctx: ExportContext): Check[] {
  const { device, target, origin } = ctx;
  const s = device.safety;
  const out: Check[] = [];
  const add = (id: string, severity: Severity, title: string, detail: string) => out.push({ id, severity, title, detail });

  if (!target.chipset) add('chipset', s.requireChipsetMatch ? 'block' : 'warn', 'المعالج غير محدد', 'اختر معالج الجهاز المستهدف كما يظهر في شاشة المعلومات.');
  else if (norm(target.chipset) !== norm(origin.chipset))
    add('chipset', s.requireChipsetMatch ? 'confirm' : 'warn', 'اختلاف المعالج', `الملف المرجعي من ${origin.chipset || 'معالج غير محدد'} والجهاز المستهدف ${target.chipset}.`);
  else if (device.variants.length && !device.variants.some((v) => norm(v.chipset) === norm(target.chipset)))
    add('chipset', 'confirm', 'معالج غير مسجل لهذا الموديل', `${target.chipset} ليس ضمن نسخ ${device.model} المعروفة.`);
  else add('chipset', 'pass', 'المعالج مطابق', target.chipset);

  if (!target.flashMB) add('flash', s.requireFlashMatch ? 'block' : 'warn', 'حجم الفلاش غير محدد', 'اختر حجم الفلاش كما يظهر في شاشة المعلومات.');
  else if (target.flashMB !== origin.flashMB)
    add('flash', s.requireFlashMatch ? 'confirm' : 'warn', 'اختلاف حجم الفلاش', `الملف المرجعي من جهاز ${origin.flashMB ? origin.flashMB + 'MB' : 'غير محدد'} والمستهدف ${target.flashMB}MB.`);
  else if (device.variants.length && !device.variants.some((v) => norm(v.chipset) === norm(target.chipset) && v.flashMB === target.flashMB))
    add('flash', 'confirm', 'مزيج معالج وفلاش غير مسجل', `${target.chipset} مع ${target.flashMB}MB ليس ضمن نسخ ${device.model} المعروفة.`);
  else add('flash', 'pass', 'حجم الفلاش مطابق', `${target.flashMB}MB`);

  if (!target.hardwareId.trim())
    add('hwid', s.requireHardwareId ? 'confirm' : 'warn', 'رقم الهاردوير غير مُدخل', 'بدون Hardware ID لا يمكن التأكد أن الملف المرجعي من جهاز مطابق.');
  else if (norm(target.hardwareId) !== norm(origin.hardwareId))
    add('hwid', s.requireHardwareId ? 'confirm' : 'warn', 'اختلاف رقم الهاردوير', `المرجعي ${origin.hardwareId || 'غير مُدخل'} والمستهدف ${target.hardwareId}.`);
  else if (device.hardwareIds.length && !device.hardwareIds.some((h) => norm(h) === norm(target.hardwareId)))
    add('hwid', 'confirm', 'رقم هاردوير غير مسجل', `${target.hardwareId} ليس ضمن الأرقام المؤكدة لهذا الموديل.`);
  else add('hwid', 'pass', 'رقم الهاردوير مطابق', target.hardwareId);
  return out;
}

/** دليل الدوران الكامل: قراءة المرجع وإعادة كتابته دون تعديل يجب أن تعطي الملف نفسه بايتًا ببايت. */
export function roundTripProof(ctx: ExportContext): boolean {
  const r = ctx.reference!;
  return equalBytes(injectBinary(r.profile, r.bytes, parseBinary(r.profile, r.bytes).db).bytes, r.bytes);
}

/** يعيد قراءة الناتج ويقارنه بالمقصود. أي فرق يعني أن الملف لا يُسلَّم. */
export function verifyOutput(ctx: ExportContext, res: ExportResult): string[] {
  const p = ctx.reference!.profile;
  const errors: string[] = [];
  if (res.bytes.length !== res.report.sizeExpected) errors.push(`الحجم الناتج ${res.bytes.length} لا يساوي المتوقع ${res.report.sizeExpected}.`);
  if (!verifyChecksum(p, res.bytes)) errors.push('الـ Checksum في الملف الناتج غير صحيح.');
  const mask = res.bytes.slice(0, p.headerSize);
  const orig = ctx.reference!.bytes.slice(0, p.headerSize);
  for (const c of Object.values(p.counts)) { const n = { u8: 1, u16: 2, u32: 4 }[c.type]; mask.fill(0, c.offset, c.offset + n); orig.fill(0, c.offset, c.offset + n); }
  if (p.checksum.algo !== 'none' && p.checksum.offset! >= 0) { const n = { u8: 1, u16: 2, u32: 4 }[p.checksum.type!]; mask.fill(0, p.checksum.offset!, p.checksum.offset! + n); orig.fill(0, p.checksum.offset!, p.checksum.offset! + n); }
  if (!equalBytes(mask, orig)) errors.push('تغيّرت بايتات محمية في الترويسة.');

  let back: ChannelDb;
  try { back = parseBinary(p, res.bytes).db; } catch (e) { return [...errors, `تعذّرت إعادة قراءة الناتج: ${(e as Error).message}`]; }
  const want = [...ctx.db.channels.filter((c) => c.kind === 'tv'), ...ctx.db.channels.filter((c) => c.kind === 'radio')];
  if (back.channels.length !== want.length) return [...errors, `عدد القنوات الناتج ${back.channels.length} لا يساوي ${want.length}.`];
  const renamed = new Map(res.report.truncatedNames.map((t) => [t.from, t.to]));
  const lossy = new Set(res.report.unmappedChars.map((u) => u.name));
  const a = indexDb(ctx.db);
  const b = indexDb(back);
  let wrong = 0;
  want.forEach((c, i) => {
    const d = back.channels[i];
    const ta = c.tpId ? a.tp.get(c.tpId) : undefined;
    const tb = d.tpId ? b.tp.get(d.tpId) : undefined;
    const nameOk = d.name === c.name || d.name === renamed.get(c.name) || lossy.has(c.name) || d.name === c.name.trim() || d.name === normalizeArabic(c.name.trim());
    if (!nameOk || d.sid !== c.sid || d.kind !== c.kind || d.vpid !== c.vpid || d.apid !== c.apid || ta?.freq !== tb?.freq || ta?.pol !== tb?.pol || ta?.sr !== tb?.sr) wrong++;
  });
  if (wrong) errors.push(`${wrong} قناة لم تُكتب كما هو مقصود.`);
  return errors;
}

export interface GateResult {
  checks: Check[];
  result: ExportResult | null;
  level: Severity;
}

const RANK: Severity[] = ['pass', 'warn', 'confirm', 'block'];

/** بوابة الأمان: تُجري الحقن والتحقق كاملًا، ولا تُعيد ملفًا إذا وُجد مانع. */
export function runSafetyGate(ctx: ExportContext): GateResult {
  const checks: Check[] = [];
  const add = (id: string, severity: Severity, title: string, detail: string) => checks.push({ id, severity, title, detail });
  const done = (result: ExportResult | null): GateResult => {
    const level = checks.reduce<Severity>((m, c) => (RANK.indexOf(c.severity) > RANK.indexOf(m) ? c.severity : m), 'pass');
    return { checks, result: level === 'block' ? null : result, level };
  };
  const group = ctx.device.group;
  if (!group) checks.push(...identityChecks(ctx));

  const ref = ctx.reference;
  if (!ref) { add('reference', 'block', 'لا يوجد ملف مرجعي', 'ارفع ملف القنوات المستخرج من الجهاز المستهدف. لا يُبنى أي ملف ثنائي من الصفر.'); return done(null); }
  const allowed = ctx.device.adapter.binaryProfiles;
  if (allowed.length && !allowed.includes(ref.profile.id)) {
    add('format', 'block', 'صيغة المرجع لا تخص هذا الجهاز', `${ref.profile.name} ليست ضمن الصيغ المقبولة: ${allowed.join('، ')}.`);
    return done(null);
  }
  if (ref.synthetic) add('synthetic', 'warn', 'ملف مرجعي تجريبي', 'هذا الملف مولَّد للتجربة ولا يخص جهازًا. لا تحمّله على ريسيفر.');

  try {
    const { info } = parseBinary(ref.profile, ref.bytes);
    add('format', 'pass', 'صيغة الملف المرجعي', `${ref.profile.name}، ${info.recordLabel}`);
    if (group && !group.recordSizes.includes(info.recordSize)) {
      add('group', 'block', 'الملف ليس من نوع هذا الإعداد', `${group.label} يقبل ملفات ${group.format} فقط، وهذا الملف ${info.recordLabel}. اختر موديل جهازك بدلًا منه.`);
      return done(null);
    }
    if (group) add('group', 'pass', 'الإعداد مناسب للملف', `تركيب الملف ${group.format} كما يطلبه الإعداد.`);
    if (!info.recordKnown) add('record', 'confirm', 'نسخة غير موثقة من الصيغة', `حجم السجل ${info.recordSize} بايت غير موجود في المراجع. البايتات الإضافية تُنقل كما هي.`);
    if (!roundTripProof(ctx)) { add('roundtrip', 'block', 'فشل اختبار الدوران', 'إعادة كتابة المرجع دون تعديل لم تُعطِ الملف نفسه.'); return done(null); }
    add('roundtrip', 'pass', 'اختبار الدوران ناجح', 'إعادة كتابة المرجع دون تعديل تطابقه بايتًا ببايت.');

    const maxC = Math.min(ref.profile.limits.channels, ctx.device.safety.maxChannels ?? Infinity);
    const maxT = Math.min(ref.profile.limits.transponders, ctx.device.safety.maxTransponders ?? Infinity);
    // الحد مأخوذ من نسخة واحدة؛ إن كان ملف الجهاز نفسه يتجاوزه فالحد الفعلي أكبر
    const capC = Math.max(maxC, info.counts.tv + info.counts.radio);
    const capT = Math.max(maxT, info.counts.transponders);
    if (ctx.db.channels.length > capC) add('limit', 'block', 'عدد القنوات أكبر من سعة الجهاز', `${ctx.db.channels.length} قناة والحد ${capC}.`);
    if (ctx.db.transponders.length > capT) add('limit-tp', 'block', 'عدد الترددات أكبر من سعة الجهاز', `${ctx.db.transponders.length} تردد والحد ${capT}.`);
    if (!ctx.db.channels.length) add('empty', 'block', 'القائمة فارغة', 'لا توجد قنوات للتصدير.');

    const adapter = adapterFor(ctx.device.adapter.id);
    checks.push(...adapter.checks(ctx));
    const res = adapter.export({ ...ctx, reference: ref });
    const r = res.report;
    const errors = verifyOutput(ctx, res);
    if (errors.length) add('verify', 'block', 'فشل التحقق من الناتج', errors.join(' '));
    else add('verify', 'pass', 'الناتج مُعاد قراءته ومطابق', `${r.untouched} سجل بلا تغيير، ${r.edited} معدّل، ${r.created} جديد، ${r.removed} محذوف.`);
    add('size', r.sizeAfter === r.sizeExpected ? 'pass' : 'block', 'الحجم مطابق للمتوقع', `${r.sizeAfter.toLocaleString('en')} بايت${r.sizeAfter === r.sizeBefore ? '، مثل الأصل' : ` (الأصل ${r.sizeBefore.toLocaleString('en')}، والفرق من السجلات المضافة أو المحذوفة)`}.`);
    add('checksum', 'pass', 'Checksum', r.checksum.algo === 'none' ? 'هذه الصيغة لا تحتوي Checksum، فلم يُضف شيء.' : `${r.checksum.algo} أُعيد حسابه: ${r.checksum.value}`);
    if (r.truncatedNames.length) add('names', 'warn', `${r.truncatedNames.length} اسم اختُصر`, r.truncatedNames.slice(0, 3).map((t) => `«${t.from}» ← «${t.to}»`).join('، '));
    if (r.unmappedChars.length) add('chars', 'warn', `${r.unmappedChars.length} اسم به حروف غير مدعومة`, `حُذفت الحروف: ${[...new Set(r.unmappedChars.flatMap((u) => u.chars))].join(' ')}`);
    if (r.notStored.length) add('fields', 'warn', 'إعدادات لن تُكتب', `هذه الصيغة لا تحتوي مكانًا موثقًا لـ: ${r.notStored.join('، ')}.`);
    if (ref.profile.favorites.exclusive && ctx.db.channels.some((c) => (c.favs & 255) & ((c.favs & 255) - 1))) add('multi-fav', 'warn', 'قنوات في أكثر من مفضلة', 'الموثق في هذه الصيغة مجموعة واحدة لكل قناة، وقد يتجاهل الجهاز الجمع بين مجموعتين.');
    const noPid = ctx.db.channels.filter((c) => !c.raw && !c.vpid && !c.apid).length;
    if (noPid) add('pids', 'warn', `${noPid} قناة بلا PID`, 'أُضيفت من مصدر لا يحمل PID، وتحتاج بحثًا على ترددها من الجهاز.');
    const used = new Set(ctx.db.channels.map((c) => c.tpId));
    const noRate = ctx.db.transponders.filter((t) => t.sr < 100 && used.has(t.id)).map((t) => `${t.freq} ${t.pol}`);
    if (noRate.length) add('rate', 'warn', `${noRate.length} تردد بلا معدل ترميز`, `لن تعمل قنواتها حتى تكتبه من تبويب الترددات: ${noRate.slice(0, 5).join('، ')}.`);
    const dangling = ctx.db.channels.filter((c) => !c.tpId).length;
    if (dangling) add('dangling', 'warn', `${dangling} قناة بلا تردد`, 'موجودة هكذا في الملف الأصلي. يمكن حذفها من أداة التنظيف.');
    if (group?.testedOn) add('hardware', 'warn', `جُرِّب على ${group.testedOn}`, 'على جهاز أو معالج آخر لم يُجرَّب بعد. احتفظ بنسخة من قنوات الجهاز على فلاشة USB قبل التحميل.');
    else if (!ctx.device.adapter.hardwareTested) add('hardware', 'warn', 'لم يُختبر على جهاز فعلي', 'التحقق تم على مستوى الملف. احتفظ بنسخة الأصل على فلاشة USB قبل التجربة.');
    return done(res);
  } catch (e) {
    add('error', 'block', 'تعذّر إنشاء الملف', (e as Error).message);
    return done(null);
  }
}

export const canDownload = (gate: GateResult, acknowledged: boolean, typedModel: string, model: string) =>
  gate.result !== null && (gate.level === 'pass' || (gate.level === 'warn' ? acknowledged : gate.level === 'confirm' && acknowledged && typedModel.trim().toLowerCase() === model.trim().toLowerCase()));
