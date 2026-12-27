import { zipSync } from 'fflate';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { checksum } from '../src/core/checksum';
import { openFile } from '../src/core/formats/import';
import { transferOrder } from '../src/core/ops/transfer';
import { planAdd } from '../src/core/ops/tvadd';
import { comparePair, mergePair, presetFor } from '../src/core/ops/pair';
import { diffDbs } from '../src/core/ops/merge';
import { emptyDb, newChannel, type ChannelDb } from '../src/core/schema';
import { detectTv, exportTv, parseTv, type TvFormatId } from '../src/core/tv';
import { TV_BRANDS, TV_GUIDE } from '../src/data/tv';
import { readTar } from '../src/core/tv/boards';
import { unzip } from '../src/core/tv/samsung';
import { scanJson } from '../src/core/tv/text';

/** ملفات اختبار مولَّدة هنا بالبنية الموثقة لكل شاشة؛ لا تحتوي بيانات من أجهزة حقيقية. */
const enc = (s: string) => new TextEncoder().encode(s);
const NAMES = ['Nile TV', 'CBC & More', 'Al Hayah', 'MBC Masr', 'ON E'];
const FREQ = [11766, 11862, 11862, 11315, 12034];

function lgXml(n = NAMES.length) {
  const items = NAMES.slice(0, n).map((name, i) => `<ITEM>\n<prNum>${i + 1}</prNum>\n<original_network_id>1</original_network_id>\n<transport_id>${i}</transport_id>\n<physicalNum>${i}</physicalNum>\n<service_id>${100 + i}</service_id>\n<sourceIndex>7</sourceIndex>\n<serviceType>1</serviceType>\n<frequency>${FREQ[i]}</frequency>\n<mapType>1</mapType>\n<mapAttr>0</mapAttr>\n<favoriteIdxA>250</favoriteIdxA>\n<isBlocked>0</isBlocked>\n<isSkipped>0</isSkipped>\n<isDeleted>0</isDeleted>\n<vchName>${name.replace('&', '&amp;')}</vchName>\n<notConvertedLengthOfVchName>${name.length}</notConvertedLengthOfVchName>\n<usSatelliteHandle>0</usSatelliteHandle>\n<isUserSelCHNo>0</isUserSelCHNo>\n</ITEM>`).join('\n');
  const tps = FREQ.map((f, i) => `<TPRecord${i}>\n<TransponderId>${i}</TransponderId>\n<Frequency>${f}</Frequency>\n<Polarisation>${i % 2}</Polarisation>\n<SymbolRate>27500</SymbolRate>\n</TPRecord${i}>`).join('\n');
  return enc(`<?xml version="1.0"?>\n<TLLDATA>\n<ModelInfo>\n<ModelName>TEST</ModelName>\n</ModelInfo>\n<SatRecordInfo>\n<idx0>\n<SatelliteNameHex>4e494c45</SatelliteNameHex>\n<Angle>7</Angle>\n<AnglePrec>0</AnglePrec>\n<DirEastWest>0</DirEastWest>\n</idx0>\n</SatRecordInfo>\n<TPList>\n${tps}\n</TPList>\n<CHANNEL>\n<ATV>\n</ATV>\n<DTV>\n${items}\n</DTV>\n</CHANNEL>\n</TLLDATA>\n`);
}
function lgJson() {
  const j = JSON.stringify({ satelliteList: [{ satelliteId: '7W', satelliteName: 'NILESAT 7.0W', TransponderList: FREQ.map((f, i) => ({ frequency: f, polarization: i % 2 ? 'Horizontal' : 'Vertical', TSID: i, symbolRate: 27500 })) }],
    channelList: NAMES.map((n, i) => ({ sourceIndex: 'SATELLITE DIGITAL', majorNumber: i + 1, channelName: n, chNameBase64: btoa(n), skipped: false, locked: false, Invisible: false, deleted: false, scrambled: false, frequency: FREQ[i], SVCID: 100 + i, TSID: i, ONID: 1, satelliteId: '7W', serviceType: 1 })) }, null, 1);
  return enc(`<?xml version="1.0"?>\n<TLLDATA>\n<ModelInfo><modelName>W</modelName></ModelInfo>\n<legacybroadcast>${j.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</legacybroadcast>\n</TLLDATA>`);
}
const col = (t: string, v: (string | number)[]) => `<${t} loop="${v.length}">\n${v.join('\n')}\n</${t}>\n`;
function sonyKdl() {
  const i = NAMES.map((_, k) => k);
  const body = `<SdbXml>\n<FormatVer>1.2.0</FormatVer>\n<sdbGs>\n<Editable>T</Editable>\n<Multiplex>\n${col('MuxRowId', i)}${col('Onid', i.map(() => 1))}${col('Tsid', i)}<RfParam>\n${col('Freq', FREQ.map((f) => f * 1000))}<DvbS>\n${col('Pola', i.map((k) => (k % 2 ? 'H_L' : 'V_R')))}${col('SymbolRate', i.map(() => 27500000))}</DvbS>\n</RfParam>\n</Multiplex>\n<Service>\n${col('ServiceRowId', i.map((k) => k + 10))}${col('Type', i.map(() => 1))}${col('Onid', i.map(() => 1))}${col('Tsid', i)}${col('Sid', i.map((k) => 100 + k))}${col('Name', NAMES.map((n) => n.replace('&', '&amp;')))}${col('MuxRowId', i)}${col('Attribute', i.map(() => 0))}</Service>\n<Programme>\n${col('ServiceRowId', i.map((k) => k + 10))}${col('No', i.map((k) => k + 1))}${col('Flag', i.map(() => 0))}</Programme>\n</sdbGs>\n</SdbXml>`;
  const sum = (~checksum('crc32-mpeg2', enc(body)) >>> 0).toString(16).toUpperCase();
  return enc(`<?xml version="1.0" encoding="UTF-8"?>\n<SdbRoot>\n${body}\n<CheckSum notation="HEX">0x${sum}</CheckSum>\n</SdbRoot>\n`);
}
function scm() {
  const b = new Uint8Array(168 * 8);
  const v = new DataView(b.buffer);
  NAMES.forEach((n, i) => {
    const at = i * 168;
    v.setUint16(at, i + 1, true); b[at + 7] = 1; b[at + 14] = 1; v.setUint16(at + 16, 100 + i, true); v.setUint16(at + 18, i, true);
    [...n].forEach((c, k) => v.setUint16(at + 36 + k * 2, c.charCodeAt(0)));
    for (const o of [140, 144, 148, 152, 156]) v.setInt32(at + o, -1, true);
    b[at + 167] = b.subarray(at, at + 167).reduce((x, y) => (x + y) & 255, 0);
  });
  const t = new Uint8Array(4 + 45 * FREQ.length);
  const w = new DataView(t.buffer);
  FREQ.forEach((f, i) => { const at = 4 + i * 45; t[at] = 1; w.setInt32(at + 1, i, true); w.setInt32(at + 5, 0, true); w.setInt32(at + 9, f, true); w.setInt32(at + 13, 27500, true); w.setInt32(at + 17, i % 2, true); });
  return zipSync({ 'map-SateD': b, 'TransponderDataBase.dat': t, CloneInfo: enc('x') });
}
async function samsungZip(sidInId = false) {
  const SQL = await initSqlJs();
  const be = (s: string) => `cast(x'${[...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}' as text)`;
  const sat = new SQL.Database(), ch = new SQL.Database();
  sat.run("pragma encoding='UTF-16le'"); ch.run("pragma encoding='UTF-16le'");
  sat.run(`create table SAT(satId integer primary key, satName text, satDir integer, satPos integer); create table SAT_TP(tpId integer primary key, satId integer, tpFreq integer, tpPol integer, tpSr integer); insert into SAT values (1, ${be('Nilesat')}, 0, 70)`);
  ch.run('create table CHNL(chId integer PRIMARY KEY, chType integer, chNum integer, freq integer); create table SRV(srvId integer PRIMARY KEY, chId integer, major integer, progNum integer, srvName text, srvType integer, hidden bool, scrambled bool, lockMode bool, numSel bool, elim bool, tsid integer, vidPid integer); create table SRV_DVB(srvId integer PRIMARY KEY, onid integer); create table SRV_FAV(sfavId integer PRIMARY KEY AUTOINCREMENT, srvId integer, fav integer, pos integer)');
  NAMES.forEach((n, i) => {
    // معرّفات 64 بت كما في الملفات الحقيقية: لا يجوز أن تمر عبر Number
    const id = sidInId ? String((0x7000n << 48n) + (BigInt(i) << 40n) + (BigInt(100 + i) << 23n) + (BigInt(i + 1) << 10n) + 0x3fen) : `480871969475002620${i}`;
    sat.run(`insert into SAT_TP values (${i}, 1, ${FREQ[i] * 1000}, ${i % 2}, 27500)`);
    ch.run(`insert into CHNL values (${i}, 7, ${i}, 0); insert into SRV values (${id}, ${i}, ${i + 1}, ${100 + i}, ${be(n)}, 1, 0, 0, 0, 1, 0, ${i}, 0); insert into SRV_DVB values (${id}, 1)`);
  });
  return zipSync({ dvbs: ch.export(), sat: sat.export(), 'metadata.xml': enc('<x/>') });
}
const mtk = () => enc(`<service_list_transfer>\n<service_list_infos>\n<service_list_info service_list_id="SERVICE_LIST_GENERAL_SATELLITE/1">\n${NAMES.map((n, i) => `<service_info>\n<major_channel_number editable="true">${i + 1}</major_channel_number>\n<user_edit_flag editable="true">none</user_edit_flag>\n<service_name>${n.replace('&', '&amp;')}</service_name>\n<sdt_service_type>1</sdt_service_type>\n</service_info>`).join('\n')}\n</service_list_info>\n</service_list_infos>\n</service_list_transfer>`);

async function sqlite(q: string) { const d = new (await initSqlJs()).Database(); d.run(q); const b = d.export(); d.close(); return b; }
const esc = (n: string) => n.replace(/'/g, "''");
const servicelist = (modern: boolean) => {
  const [lists, items, list, num, dvb] = modern ? ['ServiceList', 'ServiceItem', 'ServiceListId', 'ChannelNumber', 'DigitalService'] : ['FavoriteList', 'FavoriteItem', 'FavoriteId', 'ChannelNum', 'DvbService'];
  const [sel, vis, del, lock] = modern ? ['ServiceItem3', 'ServiceItem4', 'ServiceItem6', 'ServiceItem7'] : ['Selectable', 'Visible', 'isDeleted', 'Protected'];
  const svc = modern ? 'Service11 int, Service16 int, Service17 int, Service18 int, Service19 int' : 'ParentalLock int, FavTag int, FavTag2 int, FavTag3 int, FavTag4 int';
  return sqlite(`create table ${lists}(Pid integer primary key, Name text); insert into ${lists} values (1,'$all'),(2,'$av'),(3,'FAV1'),(4,'FAV2'),(5,'FAV3'),(6,'FAV4'),(7,'Nilesat 7°W'),(8,'Badr 26°E');
    create table Service(Pid integer primary key, Name text, Encrypted int, MediaType int, Visible int, Selectable int, ${svc}); create table Lcn(ServiceId int, ${list} int, Lcn int);
    create table ${items}(${list} int, ServiceId int, ${num} int, ${sel} int default -1, ${vis} int default -1, ${del} int default 0, ${lock} int default -1); create table ${dvb}(ServiceId int, TunerId int, Sid int);
    create table Tuner(TunerId int, Oid int, Tid int, Satellite text, Frontend int${modern ? ', Frequency int, Sr int, Polarization int' : ''}); ${modern ? '' : 'create table DvbSTuner(TunerId int, Frequency int, SymbolRate int, Polarization int);'}
    ${NAMES.map((n, i) => { const l = i < 4 ? 7 : 8, k = i < 4 ? i + 1 : 1; return `insert into Service values (${i + 1},'${esc(n)}',0,1,1,1,0,0,0,0,0); insert into ${items}(${list},ServiceId,${num}) values (1,${i + 1},${k}),(${l},${i + 1},${k}); insert into Lcn values (${i + 1},${l},9),(${i + 1},2,9); insert into ${dvb} values (${i + 1},${i},${100 + i});
      insert into Tuner values (${i},1,${i},'',4${modern ? `,${FREQ[i] * 1000},27500,${i % 2}` : ''}); ${modern ? '' : `insert into DvbSTuner values (${i},${FREQ[i] * 1000},27500,${i % 2});`}`; }).join('\n')}`);
};
const channelDb = () => sqlite(`create table satl_3(satl_rec_id int, i2_orb_pos int, ac_sat_name text); insert into satl_3 values (1,-70,'Nilesat');
  create table svl_3(svl_rec_id integer primary key, channel_id int, ch_id_txt text, nw_mask int, option_mask int, tsl_rec_id int, e_serv_type int, ac_name text, prog_id int); create table svl_3_data_dvb(svl_rec_id int, b_free_ca_mode int, sdt_service_type int, cur_lcn int, original_lcn int, lcn_idx int);
  create table tsl_3(tsl_rec_id int, "t_desc.on_id" int, "t_desc.ts_id" int, "t_ref.satl_rec_id" int); create table tsl_3_data_sat_dig(tsl_rec_id int, freq int, sym_rate int, e_pol int, orb_pos int);
  ${NAMES.map((n, i) => `insert into svl_3 values (${i + 1},${((i + 1) << 18) | 5},'${i + 1}   0',10,0,${i},1,'${esc(n)}',${100 + i}); insert into svl_3_data_dvb values (${i + 1},0,1,7,7,7); insert into tsl_3 values (${i},1,${i},1); insert into tsl_3_data_sat_dig values (${i},${FREQ[i]},27500,${(i % 2) + 1},-70);`).join('\n')}`);
function tar(files: Record<string, Uint8Array>) {
  const parts = Object.entries(files).map(([name, body]) => {
    const b = new Uint8Array(512 + Math.ceil(body.length / 512) * 512);
    b.set(enc(name)); b.set(enc('0000644\0'), 100); b.set(enc(body.length.toString(8).padStart(11, '0')), 124); b.fill(32, 148, 156); b[156] = 48; b.set(enc('ustar  '), 257);
    b.set(enc(`${b.subarray(0, 512).reduce((x, y) => x + y, 0).toString(8).padStart(6, '0')}\0 `), 148); b.set(body, 512);
    return b;
  });
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 1024));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
}
async function tcl() {
  const hex = (n: string) => `x'${[...enc(n)].map((c) => c.toString(16).padStart(2, '0')).join('').padEnd(128, '0')}'`;
  const dtv = await sqlite(`create table CurCIOPSerType(u8DtvRoute int, RouteName text); insert into CurCIOPSerType values (3,'dvbs');
    create table PrograminfoTbl(u32Index integer primary key, u16MuxTblID int, u8DtvRoute int, ServiceID int, ProgNum int, ServiceName blob, PmtPID int, PCRPID int, VideoPID int, EditFlag int); create table AtrributeTbl(u32Index integer primary key, RealServiceType int, IsDelete int, IsScramble int, IsSkipped int, IsLock int, IsRename int, IsFavor int);
    create table MuxInfoTbl(u16MuxTblID int, u8DtvRoute int, TransportStreamId int, OriginalNetworkId int, Freq int, SymbolRate int, SatId int, Polarity int);
    ${NAMES.map((n, i) => `insert into PrograminfoTbl values (${i + 1},${i},3,${100 + i},${i + 1},${hex(n)},0,0,0,0); insert into AtrributeTbl values (${i + 1},1,0,0,0,0,0,0); insert into MuxInfoTbl values (${i},3,${i},1,${FREQ[i] * 1000},27500,2,${i % 2});`).join('\n')}`);
  const crc = checksum('crc16-ccitt', dtv);
  return tar({ 'database/cloneCRC.bin': Uint8Array.of(1, 2, crc & 255, crc >> 8, 9, 9), 'database/userdata/DtvData.db': dtv, 'database/userdata/satellite.db': await sqlite("create table SateliteInfoTbl(SateliteID int, SateliteName text, Longitude text); insert into SateliteInfoTbl values (2,'Nilesat','')") });
}
const csv = () => enc(`---DVBS Program Data!---\r\nx\r\nChannel Number,LCN,Channel Name,Service Type,Transponder,SatName\r\n${NAMES.map((n, i) => `${i},${i + 1},${n},DTV,${FREQ[i]} V 27500,Nilesat`).join('\r\n')}\r\n[E]\r\n`);

const FILES: [TvFormatId, () => Uint8Array | Promise<Uint8Array>][] = [['lg-xml', lgXml], ['lg-json', lgJson], ['sony-sdb', sonyKdl], ['samsung-scm', scm], ['samsung-zip', () => samsungZip()], ['mediatek-xml', mtk],
  ['hisense-servicelist', () => servicelist(false)], ['hisense-servicelist', () => servicelist(true)], ['hisense-channel', channelDb], ['tcl-tar', tcl], ['dvbs-csv', csv]];

describe('ملفات الشاشات', () => {
  it.each(FILES)('%s: تعرّف وقراءة وتعديل ثم إعادة قراءة', async (fmt, make) => {
    const src = await make();
    expect(detectTv(src)).toBe(fmt);
    const p = await parseTv(fmt, src);
    expect(p.db.channels.map((c) => c.name)).toEqual(NAMES);
    if (fmt !== 'mediatek-xml') expect(p.db.channels.map((c) => p.db.transponders.find((t) => t.id === c.tpId)!.freq)).toEqual(FREQ);
    const db: ChannelDb = structuredClone(p.db);
    // القمر الثاني له ترقيم مستقل، فتبقى قناته في الآخر
    if (p.perSat) db.channels = [...db.channels.slice(0, 4).reverse(), db.channels[4]]; else db.channels.reverse();
    if (p.caps.remove === 'delete') db.channels.splice(1, 1);
    if (p.caps.rename) db.channels[0].name = '⭐ قناة & عربي';
    if (p.caps.lock) db.channels[0].lock = true;
    if (p.caps.favs) db.channels[0].favs = 1;
    const r = await exportTv(fmt, src, db);
    expect(r.checks.filter((c) => c.severity === 'block')).toEqual([]);
    const back = await parseTv(fmt, r.bytes!);
    const show = (x: ChannelDb) => x.channels.map((c) => [c.name, c.sid, c.lock, c.favs]);
    expect(show(back.db)).toEqual(show(db));
  });
  it.each(FILES)('%s: بلا تعديل يخرج الملف مطابقًا', async (fmt, make) => {
    const src = await make();
    const r = await exportTv(fmt, src, (await parseTv(fmt, src)).db);
    expect(r.bytes).toEqual(src);
  });
  it('Samsung zip: بقية ملفات الأرشيف لا تتغير، والمحذوفة تُزال من كل الجداول', async () => {
    const src = await samsungZip();
    const p = await parseTv('samsung-zip', src);
    const r = await exportTv('samsung-zip', src, { ...p.db, channels: p.db.channels.slice(1) });
    const [a, b] = [unzip(src), unzip(r.bytes!)];
    expect(b.sat).toEqual(a.sat);
    const d = new (await initSqlJs()).Database(b.dvbs);
    expect(d.exec('select (select count(*) from SRV), (select count(*) from SRV_DVB)')[0].values).toEqual([[4, 4]]);
  });
  it('يرفض قناة من ملف آخر بدل إنشاء سجل مجهول', async () => {
    const src = lgXml();
    const { db } = await parseTv('lg-xml', src);
    const r = await exportTv('lg-xml', src, { ...db, channels: [...db.channels, { ...db.channels[0], id: 'x', ref: undefined }] });
    expect(r.bytes).toBeNull();
  });
  it('TCL: البصمة تُحسب من جديد، والملف ذو البصمة الخاطئة مرفوض', async () => {
    const src = await tcl();
    const { db } = await parseTv('tcl-tar', src);
    const r = await exportTv('tcl-tar', src, { ...db, channels: [...db.channels].reverse() });
    const f = readTar(r.bytes!);
    expect(f['database/cloneCRC.bin'][2] | (f['database/cloneCRC.bin'][3] << 8)).toBe(checksum('crc16-ccitt', f['database/userdata/DtvData.db'].subarray(0, 0x4b000)));
    const bad = src.slice();
    bad[514] ^= 1;
    await expect(parseTv('tcl-tar', bad)).rejects.toThrow(/Checksum/);
  });
  it('servicelist.db: كل قمر يُرقَّم وحده، وتُحذف أرقام LCN دون قائمة $av', async () => {
    const src = await servicelist(false);
    const p = await parseTv('hisense-servicelist', src);
    const r = await exportTv('hisense-servicelist', src, { ...p.db, channels: [...p.db.channels].reverse() });
    const d = new (await initSqlJs()).Database(r.bytes!);
    expect(d.exec('select ServiceId, ChannelNum from FavoriteItem where FavoriteId=7 order by 1')[0].values).toEqual([[1, 4], [2, 3], [3, 2], [4, 1]]);
    expect(d.exec('select ServiceId, ChannelNum from FavoriteItem where FavoriteId in (1,8) and ServiceId=5')[0].values).toEqual([[5, 1], [5, 1]]);
    expect(d.exec('select distinct FavoriteId from Lcn')[0].values).toEqual([[2]]);
  });
  it('كل صيغة لها دليل وإعدادات مطلوبة، وكل ماركة صيغها موجودة', () => {
    for (const [f] of FILES) expect(TV_GUIDE.find((g) => g.formats.includes(f))?.settings.length).toBeGreaterThan(2);
    expect(TV_BRANDS.every((b) => b.formats.every((f) => TV_GUIDE.some((g) => g.formats.includes(f))))).toBe(true);
  });
  it('scm تالف: لا يُفتح إذا لم يطابق الـ Checksum', async () => {
    const f = unzip(scm());
    const bad = f['map-SateD'].slice();
    bad[20] ^= 5;
    await expect(parseTv('samsung-scm', zipSync({ ...f, 'map-SateD': bad }))).rejects.toThrow(/Checksum/);
  });
  it('نقل ترتيبي إلى ملف أحدث من الشاشة', async () => {
    const old = (await parseTv('lg-xml', lgXml(4))).db;
    old.channels.reverse();
    old.channels[0] = { ...old.channels[0], name: 'MBC مصر' };
    const latest = await parseTv('lg-xml', lgXml());
    const r = transferOrder(old, latest.db, { keepNew: new Set(latest.db.channels.map((c) => c.id)), place: 'end', rename: true, favs: 4 });
    expect(r.db.channels.map((c) => c.name)).toEqual(['MBC مصر', 'Al Hayah', 'CBC & More', 'Nile TV', 'ON E']);
    expect(r.newIds.size).toBe(1);
    expect((await exportTv('lg-xml', lgXml(), r.db)).bytes).not.toBeNull();
  });
  it('ملف مضغوط بداخله ملف قنوات، وRAR مرفوض برسالة واضحة', async () => {
    expect((await openFile('a.zip', zipSync({ 'x/readme.txt': enc('hi'), 'x/GlobalClone00001.TLL': lgXml() }), [])).name).toBe('GlobalClone00001.TLL');
    await expect(openFile('a.rar', enc('Rar!xxxx'), [])).rejects.toThrow(/RAR/);
  });
  it('ماسح JSON يحفظ المواضع', () => {
    const s = '{"a": "x\\"}", "b": [1, {"c": true}], "d": {}}';
    const n = scanJson(s);
    if (n.kind !== 'object') throw new Error();
    expect(s.slice(n.props.get('b')!.start, n.props.get('b')!.end)).toBe('[1, {"c": true}]');
    expect(() => scanJson('{"a" 1}')).toThrow();
  });
});

/** ريسيفر: القنوات نفسها بأسماء ولغة مختلفة وترتيب معكوس، ومعها قنوات ليست في الشاشة */
const receiver = (): ChannelDb => ({
  ...emptyDb(), satellites: [{ id: 's', name: 'Nilesat 7W', position: -7 }],
  transponders: [...new Set([...FREQ, 12399])].map((f) => ({ id: `t${f}`, satId: 's', freq: f + 1, sr: 27500, pol: FREQ.indexOf(f) % 2 === 1 ? 'H' as const : 'V' as const })),
  channels: [
    ...NAMES.map((n, i) => newChannel({ id: `c${i}`, name: `${n} HD`, tpId: `t${FREQ[i]}`, sid: 100 + i, vpid: 500 + i, apid: 600 + i })).reverse(),
    newChannel({ id: 'add', name: 'إضافة', tpId: 't11315', sid: 900, vpid: 901, apid: 902, pcr: 901 }),
    newChannel({ id: 'far', name: 'Far', tpId: 't12399', sid: 910, vpid: 911, apid: 912 }),
  ],
});
describe('مطابقة ملفين لجهازين مختلفين', () => {
  // في عينة servicelist آخر قناة على قمر آخر
  const common = (fmt: TvFormatId) => (fmt === 'hisense-servicelist' ? 4 : 5);
  const ADDS: typeof FILES = [['lg-xml', lgXml], ['lg-json', lgJson], ['samsung-zip', () => samsungZip(true)], ['tcl-tar', tcl], ['hisense-servicelist', () => servicelist(false)]];
  it.each(FILES.filter(([f], i) => f !== 'mediatek-xml' && i !== 7))('ترتيب الريسيفر يُفرض على %s', async (fmt, make) => {
    const src = await make(), tv = await parseTv(fmt, src), mine = receiver();
    // العينات تختلف في الاستقطاب، فيؤخذ من الشاشة نفسها
    for (const t of mine.transponders) t.pol = tv.db.transponders.find((x) => Math.abs(x.freq - t.freq) <= 1)?.pol ?? 'V';
    const pairs = diffDbs(mine, tv.db).pairs;
    expect(pairs.length).toBe(common(fmt));
    const r = transferOrder(mine, tv.db, { keepNew: new Set(tv.db.channels.map((c) => c.id)), place: 'end', rename: false, favs: tv.caps.favs, flags: false });
    const out = await exportTv(fmt, src, r.db);
    expect(out.bytes).not.toBeNull();
    expect((await parseTv(fmt, out.bytes!)).db.channels.map((c) => c.name.trim())).toEqual(common(fmt) === 5 ? [...NAMES].reverse() : [...NAMES.slice(0, 4).reverse(), NAMES[4]]);
  });
  it('لا يُفترض أن قمرين مجهولين واحد إذا لم تتطابق تردداتهما', async () => {
    const tv = (await parseTv('sony-sdb', sonyKdl())).db, box = receiver();
    for (const t of box.transponders) t.freq += 40;
    expect(diffDbs(box, tv).pairs).toEqual([]);
  });
  it('ملف Samsung بأرقام غير معروفة يقبل الترتيب ولا يقبل الإضافة', async () => {
    expect((await parseTv('samsung-zip', await samsungZip())).caps.add).toBeUndefined();
  });
  it.each(ADDS)('%s: تُضاف الناقصة على تردد موجود، وتُمنع على تردد غير موجود', async (fmt, make) => {
    const src = await make(), tv = await parseTv(fmt, src), mine = receiver();
    for (const t of mine.transponders) t.pol = tv.db.transponders.find((x) => Math.abs(x.freq - t.freq) <= 1)?.pol ?? 'V';
    const plan = planAdd(mine, tv.db, tv.caps, diffDbs(mine, tv.db).missing.filter((c) => c.id !== 'c4' || common(fmt) === 5));
    expect([[...plan.donors.keys()], [...plan.blocked]]).toEqual([['add'], [['far', 'tp']]]);
    const r = transferOrder(mine, tv.db, { keepNew: new Set(), place: 'end', rename: true, favs: tv.caps.favs, add: plan.donors });
    const out = await exportTv(fmt, src, r.db);
    expect(out.checks.filter((c) => c.severity === 'block')).toEqual([]);
    const back = (await parseTv(fmt, out.bytes!)).db;
    expect(back.channels.map((c) => c.name.trim())).toEqual([...NAMES.slice(0, common(fmt)).map((n) => `${n} HD`).reverse(), 'إضافة']);
    expect(back.channels[common(fmt)]).toMatchObject({ sid: 900, tpId: back.channels.find((c) => c.sid === 103)!.tpId });
  });
  it('العكس: ترتيب الشاشة يُفرض على الريسيفر مع إضافة الناقص', async () => {
    const tv = (await parseTv('lg-xml', lgXml())).db, box = receiver();
    for (const t of box.transponders) t.pol = tv.transponders.find((x) => Math.abs(x.freq - t.freq) <= 1)?.pol ?? 'V';
    box.channels = box.channels.filter((c) => c.sid !== 102);
    const pair = comparePair(tv, box, null);
    const run = (m: 'order' | 'orderadd') => mergePair(tv, box, pair, presetFor(pair, m), { base: 'latest', likeMine: true, place: 'end', elsewhere: m === 'orderadd' }).db.channels.map((c) => c.sid);
    expect(run('order')).toEqual([100, 101, 103, 104, 900, 910]);
    expect(run('orderadd')).toEqual([100, 101, 102, 103, 104, 900, 910]);
  });
  it('ملف بلا ترددات: الاسم أولًا، ثم بيانات البث غير المكررة', () => {
    const at = (list: [string, number][]): ChannelDb => ({ ...emptyDb(), channels: list.map(([name, sid]) => newChannel({ id: `${name}${sid}`, name, tpId: null, sid, tsid: 5, onid: 6 })) });
    const d = diffDbs(at([['A', 1], ['قناة', 2], ['X', 3], ['Y', 3]]), at([['Qanat', 2], ['A', 9], ['Z', 3]]));
    expect(d.pairs.map((p) => [p.mine.name, p.latest.name])).toEqual([['قناة', 'Qanat'], ['A', 'A']]);
    expect([d.how, d.missing.length, d.newChannels.length]).toEqual([{ tp: 0, name: 1, service: 1 }, 2, 1]);
  });
});
