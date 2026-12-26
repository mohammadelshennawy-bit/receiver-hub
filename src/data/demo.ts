/**
 * بيانات تجريبية.
 * الترددات من قائمة LyngSat المنشورة في 2026-12-16 (عبر db15-channel-studio، رخصة MIT).
 * توزيع القنوات على الترددات وأرقام SID/PID توضيحي، وليس مرجعًا للاستقبال.
 */
import { blankTemplate, injectBinary } from '../core/binary/engine';
import { BUILTIN_BINARY } from '../profiles/registry';
import { emptyDb, newChannel, newId, type Channel, type ChannelDb, type Codec, type Polarization } from '../core/schema';

type Ch = [en: string, ar: string, codec?: Codec, flags?: string];
type Tp = [freq: number, pol: Polarization, sr: number, fec: string, channels: Ch[]];

const NILESAT: Tp[] = [
  [11747, 'V', 27500, '5/6', [['Quran Kareem', 'القرآن الكريم'], ['Al Nas', 'الناس'], ['Al Rahma', 'الرحمة'], ['Azhari', 'أزهري'], ['Iqraa', 'اقرأ']]],
  [12284, 'V', 27500, '5/6', [['KSA Quran HD', 'القرآن الكريم مكة', 'h264'], ['KSA Sunnah HD', 'السنة النبوية', 'h264'], ['Al Ekhbariya', 'الإخبارية'], ['SBC HD', 'إس بي سي', 'h264'], ['KSA Sports 1 HD', 'الرياضية السعودية 1', 'h264']]],
  [11766, 'H', 27500, '5/6', [['Al Oula', 'الأولى المصرية'], ['Al Thania', 'الثانية المصرية'], ['Nile News', 'النيل للأخبار'], ['Nile Drama', 'النيل للدراما'], ['Nile Cinema', 'النيل سينما'], ['Nile Sport', 'النيل للرياضة'], ['Nile Culture', 'النيل الثقافية']]],
  [11785, 'V', 27500, '5/6', [['CBC', 'سي بي سي'], ['CBC Drama', 'سي بي سي دراما'], ['CBC Sofra', 'سي بي سي سفرة'], ['eXtra News', 'إكسترا نيوز'], ['Al Qahera News', 'القاهرة الإخبارية']]],
  [11804, 'H', 30000, '3/4', [['DMC HD', 'دي إم سي', 'h264'], ['DMC Drama HD', 'دي إم سي دراما', 'h264'], ['ON HD', 'أون', 'h264'], ['ON Drama HD', 'أون دراما', 'h264'], ['ON Time Sports HD', 'أون تايم سبورتس', 'h264'], ['ON Time Sports 2 HD', 'أون تايم سبورتس 2', 'h264']]],
  [11823, 'V', 27500, '5/6', [['Al Nahar', 'النهار'], ['Al Nahar Drama', 'النهار دراما'], ['Al Nahar Cinema', 'النهار سينما'], ['Al Hayah', 'الحياة'], ['Al Hayah Drama', 'الحياة دراما'], ['Al Hayah Series', 'الحياة مسلسلات']]],
  [11843, 'H', 27500, '5/6', [['Sada ElBalad', 'صدى البلد'], ['Sada ElBalad Drama', 'صدى البلد دراما'], ['TEN TV', 'تن'], ['Al Mehwar', 'المحور'], ['Al Ahly TV', 'الأهلي'], ['Zamalek TV', 'الزمالك']]],
  [11219, 'H', 27500, '3/4', [['MBC 1 HD', 'إم بي سي 1', 'h264'], ['MBC 2 HD', 'إم بي سي 2', 'h264'], ['MBC 3 HD', 'إم بي سي 3', 'h264'], ['MBC Action HD', 'إم بي سي أكشن', 'h264'], ['MBC Drama HD', 'إم بي سي دراما', 'h264'], ['MBC Masr HD', 'إم بي سي مصر', 'h264'], ['MBC Masr 2 HD', 'إم بي سي مصر 2', 'h264']]],
  [11559, 'V', 27500, '5/6', [['Al Arabiya', 'العربية'], ['Al Hadath', 'الحدث'], ['MBC Bollywood', 'إم بي سي بوليوود'], ['MBC Max', 'إم بي سي ماكس']]],
  [12226, 'H', 27500, '5/6', [['Rotana Cinema', 'روتانا سينما'], ['Rotana Classic', 'روتانا كلاسيك'], ['Rotana Drama', 'روتانا دراما'], ['Rotana Khalijiya', 'روتانا خليجية'], ['Rotana Clip', 'روتانا كليب'], ['Al Resala', 'الرسالة']]],
  [12418, 'H', 30000, '3/4', [['Dubai TV HD', 'دبي', 'h264'], ['Dubai Sports 1 HD', 'دبي الرياضية 1', 'h264'], ['Sama Dubai HD', 'سما دبي', 'h264'], ['Noor Dubai', 'نور دبي', 'h264']]],
  [11411, 'H', 30000, '3/4', [['Abu Dhabi HD', 'أبوظبي', 'h264'], ['AD Sports 1 HD', 'أبوظبي الرياضية 1', 'h264'], ['Nat Geo Abu Dhabi HD', 'ناشيونال جيوغرافيك أبوظبي', 'h264'], ['Majid Kids HD', 'ماجد', 'h264']]],
  [12360, 'V', 27500, '3/4', [['Asharq News HD', 'الشرق للأخبار', 'h264'], ['Asharq Documentary HD', 'الشرق الوثائقية', 'h264'], ['Asharq Discovery HD', 'الشرق ديسكفري', 'h264']]],
  [10834, 'V', 27500, '3/4', [['Qatar TV HD', 'قطر', 'h264'], ['Al Jazeera HD', 'الجزيرة', 'h264'], ['Al Jazeera Documentary HD', 'الجزيرة الوثائقية', 'h264'], ['Al Jazeera Mubasher HD', 'الجزيرة مباشر', 'h264']]],
  [11919, 'H', 27500, '3/4', [['Al Kass One HD', 'الكأس 1', 'h264'], ['Al Kass Two HD', 'الكأس 2', 'h264']]],
  [12130, 'V', 27500, '3/4', [['Oman TV HD', 'عمان', 'h264'], ['Oman Sports HD', 'عمان الرياضية', 'h264']]],
  [12245, 'V', 27500, '2/3', [['beIN Sports HD', 'بي إن سبورت', 'h264'], ['beIN Sports 1 HD', 'بي إن سبورت 1', 'h264', '$'], ['beIN Sports 2 HD', 'بي إن سبورت 2', 'h264', '$'], ['beIN 4K', 'بي إن 4K', 'hevc', '$']]],
  [12111, 'H', 30000, '3/4', [['OSN Movies HD', 'أو إس إن أفلام', 'h264', '$'], ['OSN Series HD', 'أو إس إن مسلسلات', 'h264', '$']]],
  [11900, 'V', 27500, '5/6', [['Spacetoon', 'سبيستون'], ['Toyor Al Janah', 'طيور الجنة'], ['Karameesh', 'كراميش'], ['Baraem', 'براعم'], ['Cartoon Network Arabic', 'كرتون نتورك بالعربية']]],
  [11938, 'V', 30000, '5/6', [['Aflam 1', 'أفلام 1'], ['Cima Cinema', 'سيما سينما'], ['Mazzika', 'مزيكا'], ['Mosalsalat', 'مسلسلات'], ['Al Fath', 'الفتح'], ['Aghapy TV', 'أغابي'], ['CTV', 'سي تي في'], ['SID_4021', ''], ['Test 1', '']]],
  [11862, 'V', 27500, '5/6', [['Radio Quran Cairo', 'إذاعة القرآن الكريم', 'unknown', 'r'], ['Nogoum FM', 'نجوم إف إم', 'unknown', 'r'], ['Radio Masr', 'راديو مصر', 'unknown', 'r'], ['Mega FM', 'ميجا إف إم', 'unknown', 'r'], ['Radio 9090', 'راديو 9090', 'unknown', 'r']]],
];
const BADR: Tp[] = [
  [12284, 'V', 27500, '5/6', [['MBC 1', 'إم بي سي 1'], ['MBC 4', 'إم بي سي 4'], ['MBC Iraq', 'إم بي سي العراق']]],
  [12149, 'H', 27500, '5/6', [['Saudi TV HD', 'السعودية', 'h264'], ['KSA Quran', 'القرآن الكريم مكة', 'h264'], ['KSA Sunnah', 'السنة النبوية', 'h264']]],
  [11919, 'H', 27500, '3/4', [['Asharq News', 'الشرق للأخبار', 'h264']]],
  [12130, 'V', 30000, '3/4', [['Dubai TV', 'دبي', 'h264'], ['Dubai Racing', 'دبي ريسنغ', 'h264']]],
  [12169, 'V', 22000, '3/4', [['Qatar TV', 'قطر', 'h264']]],
  [12226, 'H', 27500, '5/6', [['Bahrain TV HD', 'البحرين', 'h264'], ['Bahrain Sports', 'البحرين الرياضية', 'h264']]],
  [11747, 'V', 27500, '3/4', [['Jordan TV', 'التلفزيون الأردني'], ['Roya', 'رؤيا']]],
];
const HOTBIRD: Tp[] = [
  [10992, 'V', 27500, '2/3', [['Rai 1', ''], ['Rai 2', ''], ['Rai 3', '']]],
  [11013, 'H', 29900, '3/4', [['Rai News 24', '', 'h264'], ['Rai Scuola HD', '', 'h264']]],
  [11432, 'V', 29900, '3/4', [['Mediaset Italia', '', 'h264', '$']]],
  [11585, 'V', 27500, '5/6', [['CCTV 4', '', 'h264'], ['CGTN Documentary', '', 'h264']]],
  [11566, 'H', 29900, '3/4', [['TV5 Monde Europe', '', 'h264'], ['France 24 Arabic', 'فرانس 24', 'h264']]],
  [10873, 'V', 27500, '3/4', [['Al Aoula Maroc', 'الأولى المغربية', 'h264']]],
];

/** SID ثابت لكل قناة عبر الملفين التجريبيين، كما هو الحال في البث الفعلي. */
const sids = new Map<string, number>();
const sidOf = (key: string) => { if (!sids.has(key)) sids.set(key, 101 + sids.size); return sids.get(key)!; };

function build(sats: [string, number, Tp[]][]): ChannelDb {
  const db = emptyDb();
  const radio: Channel[] = [];
  for (const [name, position, tps] of sats) {
    const satId = newId('s');
    db.satellites.push({ id: satId, name, position, lnbLow: 9750, lnbHigh: 10600 });
    tps.forEach(([freq, pol, sr, fec, channels], ti) => {
      const tpId = newId('t');
      db.transponders.push({ id: tpId, satId, name: `TP ${freq}`, freq, pol, sr, fec });
      for (const [en, ar, codec = 'mpeg2', flags = ''] of channels) {
        const sid = sidOf(`${name}|${en}`);
        const isRadio = flags === 'r';
        const c = newChannel({
          name: en, nameEn: en, nameAr: ar || undefined, kind: isRadio ? 'radio' : 'tv', tpId, sid, tsid: ti + 1, onid: 1,
          vpid: isRadio ? 0x1fff : 100 + (sid % 2000), apid: 2200 + (sid % 2000), pcr: isRadio ? 2200 + (sid % 2000) : 100 + (sid % 2000), pmt: 4300 + (sid % 2000),
          codec, scrambled: flags === '$',
        });
        (isRadio ? radio : db.channels).push(c);
      }
    });
  }
  // تكرار مقصود لتجربة أداة التنظيف
  const dup = db.channels.find((c) => c.name === 'CBC')!;
  db.channels.push({ ...dup, id: newId('c') });
  db.channels.push(...radio);
  return db;
}

const DB15 = BUILTIN_BINARY.find((p) => p.id === 'sunplus-db15')!;
const names = new Map([...NILESAT, ...BADR, ...HOTBIRD].flatMap((t) => t[4]).filter((c) => c[1]).map((c) => [c[0], c[1]]));

/** قاموس الاسم الإنجليزي ← العربي، يُستخدم لاقتراح الاسم البديل. */
export const ARABIC_NAMES = new Map([...names].map(([en, ar]) => [en.toLowerCase().replace(/\s+(hd|sd)$/, ''), ar]));

export const DEMO_FILE_NAME = 'DEMO_nilesat_badr_hotbird.bin';
/** ملف db15 حقيقي البنية مولَّد من البيانات أعلاه، ليُختبر مسار الاستيراد والحقن كاملًا. */
export function demoFile(): Uint8Array {
  return injectBinary(DB15, blankTemplate(DB15, 0x153), build([['Nilesat 7W', -7, NILESAT], ['Badr 26E', 26, BADR], ['Hotbird 13E', 13, HOTBIRD]])).bytes;
}

/** «ملف أحدث» لتجربة المقارنة: ترددان جديدان، وقناة انتقلت، وقنوات غائبة. */
export function demoNewerFile(): Uint8Array {
  const newer: Tp[] = NILESAT.filter((t) => t[0] !== 11919).map(([f, p, s, e, ch]) => [f, p, s, e, f === 11843 ? ch.filter((c) => c[0] !== 'TEN TV') : ch]);
  newer.push([12399, 'V', 27500, '5/6', [['TEN TV', 'تن', 'h264'], ['Al Wathaeqya HD', 'الوثائقية', 'h264'], ['Cairo Kids HD', 'القاهرة أطفال', 'h264']]]);
  newer.push([11977, 'V', 27500, '5/6', [['Alexandria TV', 'الإسكندرية'], ['Panorama Drama', 'بانوراما دراما']]]);
  return injectBinary(DB15, blankTemplate(DB15, 0x153), build([['Nilesat 7W', -7, newer]])).bytes;
}

/** قائمة كبيرة لاختبار سلاسة المحرر. */
export function stressFile(count = 4500): Uint8Array {
  const all = NILESAT.flatMap((t) => t[4]);
  const tps: Tp[] = Array.from({ length: Math.ceil(count / 12) }, (_, i) => [10700 + i * 4, i % 2 ? 'H' : 'V', 27500, '5/6',
    Array.from({ length: 12 }, (_, k): Ch => { const c = all[(i * 12 + k) % all.length]; return [`${c[0]} ${i + 1}`, '', c[2], c[3]]; })]);
  return injectBinary(DB15, blankTemplate(DB15, 0x153), build([['Nilesat 7W', -7, tps]])).bytes;
}
