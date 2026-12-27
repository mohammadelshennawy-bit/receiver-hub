/**
 * المخطط الموحد للقنوات (Unified Channel Schema).
 * كل صيغة تُقرأ إلى هذا المخطط، وكل محول تصدير يكتب انطلاقًا منه.
 */
export type Polarization = 'H' | 'V' | 'L' | 'R';
export type ChannelKind = 'tv' | 'radio';
export type Codec = 'mpeg2' | 'h264' | 'hevc' | 'unknown';
export type Quality = 'SD' | 'HD' | 'HEVC';

/** السجل الخام كما قُرئ من ملف ثنائي. لا يُعدَّل أبدًا؛ التعديل يتم على نسخة منه وقت الحقن. */
export interface RawRecord {
  /** معرّف ملف التعريف الثنائي الذي قرأ السجل */
  format: string;
  bytes: Uint8Array;
}

export interface Satellite {
  id: string;
  name: string;
  /** موجب شرقًا وسالب غربًا، بالدرجات */
  position: number;
  lnbLow?: number;
  lnbHigh?: number;
  raw?: RawRecord;
}

export interface Transponder {
  id: string;
  satId: string;
  name?: string;
  /** MHz */
  freq: number;
  /** kS/s */
  sr: number;
  pol: Polarization;
  /** غير مخزَّن في صيغة db15؛ يبقى فارغًا عند القراءة منها */
  fec?: string;
  system?: 'DVB-S' | 'DVB-S2';
  raw?: RawRecord;
}

export interface Channel {
  id: string;
  kind: ChannelKind;
  /** الاسم الذي يُكتب في ملف الجهاز */
  name: string;
  nameAr?: string;
  nameEn?: string;
  tpId: string | null;
  sid: number;
  tsid: number;
  onid: number;
  vpid: number;
  apid: number;
  pcr: number;
  pmt: number;
  scrambled: boolean;
  codec: Codec;
  lock: boolean;
  skip: boolean;
  /** قناع بتات: البت 0 = FAV 1 ... البت 15 = FAV 16 */
  favs: number;
  raw?: RawRecord;
  /** ملفات الشاشات: رقم السجل الأصلي داخل الملف. لا يُكتب إلا في السجل الذي جاء منه. */
  ref?: number | string;
  /** قناة تُضاف إلى ملف شاشة: رقم سجل قناة على التردد نفسه يُنسخ ثم تُكتب فيه بيانات هذه القناة. */
  cloneOf?: number | string;
  /** في الملف المدمج: حالة القناة في المقارنة التي نتج عنها. للعرض فقط، ولا تُكتب في ملف الجهاز. */
  diff?: { state: 'new' | 'gone' | 'moved' | 'changed'; note?: string };
}

export interface ChannelDb {
  satellites: Satellite[];
  transponders: Transponder[];
  /** الترتيب داخل المصفوفة هو ترتيب العرض. التلفزيون والراديو يُرقَّمان كلٌّ على حدة. */
  channels: Channel[];
  favNames: string[];
}

export const NO_PID = 0x1fff;
export const DEFAULT_FAV_NAMES = Array.from({ length: 16 }, (_, i) => `FAV ${i + 1}`);

export const emptyDb = (): ChannelDb => ({
  satellites: [], transponders: [], channels: [], favNames: [...DEFAULT_FAV_NAMES],
});

export const hasPid = (pid: number) => pid !== 0 && pid !== NO_PID;

export function qualityOf(c: Channel): Quality {
  if (c.codec === 'hevc') return 'HEVC';
  if (c.codec === 'h264') return 'HD';
  return /\b(HD|FHD|UHD|4K)\b/i.test(c.name) ? 'HD' : 'SD';
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}${(++counter).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function newChannel(p: Partial<Channel> & { name: string }): Channel {
  return {
    id: newId('c'), kind: 'tv', tpId: null, sid: 0, tsid: 0, onid: 0,
    vpid: 0, apid: 0, pcr: 0, pmt: 0, scrambled: false, codec: 'unknown',
    lock: false, skip: false, favs: 0, ...p,
  };
}

export const formatPosition = (deg: number) =>
  `${Math.abs(deg).toFixed(1).replace(/\.0$/, '')}°${deg < 0 ? 'W' : 'E'}`;

export interface DbIndex {
  sat: Map<string, Satellite>;
  tp: Map<string, Transponder>;
}
export const indexDb = (db: Pick<ChannelDb, 'satellites' | 'transponders'>): DbIndex => ({
  sat: new Map(db.satellites.map((s) => [s.id, s])),
  tp: new Map(db.transponders.map((t) => [t.id, t])),
});
