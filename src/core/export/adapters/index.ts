import { parseBinary } from '../../binary/engine';
import type { Check, DeviceAdapter, ExportContext } from '../types';
import { templateAdapter } from './template';

const hevcCheck = (ctx: ExportContext): Check[] => {
  const n = ctx.db.channels.filter((c) => c.codec === 'hevc').length;
  return n ? [{ id: 'hevc', severity: 'warn', title: `${n} قناة HEVC`, detail: `لا يفك ${ctx.device.model} صيغة H.265، فستظهر هذه القنوات بلا صورة. يمكن حذفها من المحرر.` }] : [];
};

const normalize = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const familyCheck = (family: RegExp, title: string) => (ctx: ExportContext): Check[] => (
  ctx.target.chipset && !family.test(normalize(ctx.target.chipset))
    ? [{ id: 'family', severity: 'confirm', title, detail: `المعالج المدخل ${ctx.target.chipset} خارج عائلة هذا المحول.` }]
    : []
);

export const sunplus1506 = templateAdapter('sunplus-1506', 'Sunplus 1506', (ctx) => [
  ...hevcCheck(ctx),
  ...familyCheck(/1506/, 'المعالج ليس من عائلة 1506')(ctx),
]);

export const sunplus2507l = templateAdapter('sunplus-2507l', 'Sunplus 2507L', familyCheck(/2507L/, 'المعالج ليس 2507L'));

/** يعرض معرّف النسخة المحفوظ من الملف المرجعي ليطابقه المستخدم مع جهازه. */
export const foetecHspV2 = templateAdapter('foetec-hsp-v2', 'Foetec Sunplus HSP V2', (ctx) => {
  if (!ctx.reference) return [];
  const { info } = parseBinary(ctx.reference.profile, ctx.reference.bytes);
  const named = /hsp[\s._-]*v(\d)/i.exec(ctx.reference.name);
  const word = `0x${(info.versionWord ?? 0).toString(16).toUpperCase()}`;
  if (info.recordSize === 88) return [{ id: 'hsp', severity: 'block', title: 'الملف المرجعي HSP V1', detail: 'هذا الجهاز يقبل HSP V2 فقط، والنسختان غير متبادلتين.' }];
  if (named && named[1] !== '2')
    return [{ id: 'hsp', severity: 'confirm', title: `اسم الملف المرجعي يشير إلى HSP V${named[1]}`, detail: 'نسخ HSP ليست بديلة لبعضها. استخدم ملفًا مستخرجًا من جهازك.' }];
  return [...(ctx.device.hevc ? [] : hevcCheck(ctx)), { id: 'hsp', severity: 'pass', title: 'معرّف النسخة محفوظ', detail: `كلمة الترويسة ${word} وسجل القناة ${info.recordSize} بايت يُنقلان كما هما من الملف المرجعي.` }];
});

/** الموديلان بمعالج 2507L داكي. الملفات الشقيقة بسجل أطول (Multistream) لا تُقبل دون تأكيد. */
export const scopeSTurbo = templateAdapter('scope-s-turbo', 'Scope S-Turbo', (ctx) => {
  const out = familyCheck(/2507L/, 'المعالج ليس 2507L')(ctx);
  if (!ctx.reference) return out;
  const { info } = parseBinary(ctx.reference.profile, ctx.reference.bytes);
  if (info.recordSize !== 92) out.push({ id: 'dk', severity: 'confirm', title: 'الملف المرجعي ليس داكي عادي', detail: `الملف من نوع ${info.recordLabel}، والمعروف لهذا الموديل Normal DK. تأكد أنه خارج من جهازك.` });
  return out;
});

export const genericTemplate = templateAdapter('template-injection', 'حقن عام داخل ملف مرجعي');

const ADAPTERS: DeviceAdapter[] = [sunplus1506, sunplus2507l, foetecHspV2, scopeSTurbo, genericTemplate];
/** ملف تعريف يشير إلى محول غير مسجل يعمل بالحقن العام؛ فالأمان في البوابة لا في اسم المحول. */
export const adapterFor = (id: string): DeviceAdapter => ADAPTERS.find((a) => a.id === id) ?? genericTemplate;
export const ADAPTER_IDS = ADAPTERS.map((a) => a.id);
