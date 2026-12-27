import type { TvFormatId } from '../core/tv';

/** إعداد في الشاشة يتوقف عليه عمل الملف، وسببه */
export interface Setting { do: string; why: string }
const SEARCH: Setting = { do: 'ابحث عن نايل سات من الشاشة قبل تصدير الملف', why: 'الملف يحمل ما وجدته الشاشة فقط، وأي قناة تُضاف يلزم أن يكون ترددها فيه.' };
const USB: Setting = { do: 'هيّئ الفلاشة FAT32، ويفضل ألا تتجاوز 32GB', why: 'كثير من الشاشات لا يقرأ exFAT أو NTFS أو يكتب عليها ملفًا تالفًا.' };
const AUTO: Setting = { do: 'أوقف التحديث التلقائي للقنوات من إعدادات القنوات', why: 'لو بقي مفعّلًا قد تعيد الشاشة ترتيب القنوات بعد أيام. الاسم يختلف: Automatic Channel Update أو Auto Update أو تحديث القنوات.' };
const COUNTRY: Setting = { do: 'لا تغيّر البلد أو نوع الهوائي بعد تصدير الملف', why: 'الملف مرتبط بهما، وتغييرهما يمسح القائمة أو يرفض الملف.' };
const NAME = (n: string): Setting => ({ do: `انسخ الملف باسمه الأصلي (${n})`, why: 'الشاشة تبحث عن هذا الاسم. نسخة التاريخ للحفظ عندك.' });

/** ما يدعمه المحرر لكل ماركة، وخطوات إخراج الملف من الشاشة وإعادته. أسماء القوائم تختلف قليلًا بين الموديلات. */
export interface TvGuide { brand: string; range: string; file: string; formats: TvFormatId[]; edits: string; save: string[]; load: string[]; settings: Setting[]; note?: string }

export const TV_GUIDE: TvGuide[] = [
  {
    brand: 'Samsung', range: '2015 وما بعدها (سلسلة J ثم Tizen)', file: 'Channel_list_….zip', formats: ['samsung-zip'], edits: 'ترتيب، حذف، أسماء، قفل، تخطي، 5 مفضلات',
    save: ['أدخل فلاشة USB بنظام FAT32.', 'Settings ثم Broadcasting ثم Expert Settings.', 'Transfer Channel List ثم Export to USB، والرقم السري الافتراضي غالبًا 0000.'],
    settings: [SEARCH, COUNTRY, NAME('Channel_list_….zip'), { do: 'لا تفك ضغط الملف', why: 'الشاشة تقرأه مضغوطًا كما هو.' }, AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسمه الأصلي دون فك ضغطه.', 'من نفس القائمة اختر Import from USB.', 'إذا اختفى التعديل بعد فترة، أوقف التحديث التلقائي للقنوات من الشاشة.'],
  },
  {
    brand: 'Samsung', range: '2011 إلى 2015 تقريبًا (سلاسل D وE وF وH)', file: 'channel_list_….scm', formats: ['samsung-scm'], edits: 'ترتيب، حذف، أسماء، قفل، 5 مفضلات (قنوات الأقمار)',
    save: ['أدخل فلاشة USB بنظام FAT32.', 'Menu ثم Broadcasting ثم Transfer Channel List.', 'Export to USB، والرقم السري الافتراضي غالبًا 0000.'],
    settings: [SEARCH, COUNTRY, NAME('channel_list_….scm'), AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسمه الأصلي.', 'من نفس القائمة اختر Import from USB.'],
  },
  {
    brand: 'LG', range: '2012 إلى 2019 تقريبًا (NetCast وwebOS حتى 4)', file: 'GlobalClone00001.TLL', formats: ['lg-xml'], edits: 'ترتيب، حذف، أسماء، قفل، تخطي، حتى 8 مفضلات',
    save: ['أدخل فلاشة USB.', 'Settings ثم Channels أو Programmes.', 'Copy Programmes ثم Copy to USB.'],
    settings: [{ do: 'قبل البحث اختر مزود الخدمة: لا شيء أو أخرى (None / Other)', why: 'قائمة مزود جاهز تكون مرتبة مسبقًا، والشاشة تتصرف بشكل خاطئ بعد إعادة الملف.' }, SEARCH, AUTO, NAME('GlobalClone00001.TLL'), { do: 'أعد تشغيل الشاشة بعد الاستيراد', why: 'الترتيب الجديد يُقرأ عند التشغيل.' }, USB],
    load: ['انسخ الملف إلى جذر الفلاشة باسم GlobalClone00001.TLL.', 'من نفس القائمة اختر Copy from USB، ثم أعد تشغيل الشاشة.', 'أوقف التحديث التلقائي للقنوات حتى لا تعيد الشاشة ترتيبها.'],
    note: 'لا يعمل إذا اختير مزود قنوات جاهز عند ضبط الشاشة. اختر «بدون مزود» قبل البحث.',
  },
  {
    brand: 'LG', range: '2020 وما بعدها (webOS 5+)', file: 'GlobalClone00001.TLL', formats: ['lg-json'], edits: 'ترتيب، إخفاء، أسماء، قفل، تخطي',
    save: ['أدخل فلاشة USB.', 'Settings ثم All Settings ثم Channels ثم Channel Manager.', 'Copy to USB إن ظهرت في موديلك.'],
    settings: [{ do: 'قبل البحث اختر مزود الخدمة: لا شيء أو أخرى (None / Other)', why: 'قائمة مزود جاهز تكون مرتبة مسبقًا، والشاشة تتجاهل ترتيبك.' }, SEARCH, AUTO, NAME('GlobalClone00001.TLL'), { do: 'أعد تشغيل الشاشة بعد الاستيراد', why: 'الترتيب الجديد يُقرأ عند التشغيل.' }, USB],
    load: ['انسخ الملف إلى جذر الفلاشة باسمه الأصلي.', 'من نفس القائمة اختر Copy from USB، ثم أعد تشغيل الشاشة.'],
    note: 'بعض هذه الموديلات تتجاهل الترتيب المعدّل أو ترفض الملف. جرّب تغييرًا بسيطًا أولًا.',
  },
  {
    brand: 'Sony', range: 'Bravia KDL وAndroid TV', file: 'sdb.xml', formats: ['sony-sdb'], edits: 'ترتيب، حذف، أسماء، 4 مفضلات، وإخفاء في Android',
    save: ['أدخل فلاشة USB.', 'Settings ثم Channel setup ثم Digital setup.', 'Programme list transfer ثم Export.'],
    settings: [SEARCH, COUNTRY, { do: 'اختر «قمر عام» وليس مزودًا محددًا عند ضبط الستالايت', why: 'قائمة المزود لا يتغير ترتيبها على بعض الموديلات.' }, NAME('sdb.xml'), AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسم sdb.xml.', 'من نفس القائمة اختر Import.'],
  },
  {
    brand: 'Sony / Philips', range: 'Sony 2024+ وبعض Philips Android', file: 'sdb.xml / MtkChannelList.xml', formats: ['mediatek-xml'], edits: 'ترتيب وأسماء فقط',
    save: ['صدّر قائمة القنوات إلى فلاشة USB من إعدادات القنوات.'],
    settings: [SEARCH, COUNTRY, NAME('كما صدّرته الشاشة، وفي المجلد نفسه'), AUTO, USB],
    load: ['أعد الملف إلى مكانه نفسه على الفلاشة وبالاسم نفسه.', 'استورده من نفس القائمة.'],
    note: 'ملف Sony لا يذكر الترددات، فالمقارنة فيه بالاسم.',
  },
  {
    brand: 'Toshiba / Hisense', range: 'أغلب موديلات VIDAA، مثل Toshiba U5865 وU5965', file: 'servicelist.db', formats: ['hisense-servicelist'], edits: 'ترتيب كل قمر، حذف، أسماء، قفل، إخفاء، 4 مفضلات',
    save: ['أدخل فلاشة USB.', 'Settings ثم Channel، وابحث عن Export أو Channel Edit.', 'إن لم تجد التصدير في موديلك فقد يكون في قائمة الفندق. اسأل الصيانة ولا تغيّر فيها شيئًا آخر.'],
    settings: [SEARCH, COUNTRY, NAME('servicelist.db'), AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسم servicelist.db.', 'من نفس القائمة اختر Import، ثم أعد تشغيل الشاشة.'],
  },
  {
    brand: 'Toshiba / Hisense', range: 'موديلات أقدم، مثل Toshiba L5865', file: 'channel.db', formats: ['hisense-channel'], edits: 'ترتيب، إخفاء، أسماء، قفل',
    save: ['أدخل فلاشة USB.', 'من قائمة القنوات اختر Export إلى USB.'],
    settings: [SEARCH, COUNTRY, NAME('channel.db'), AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسم channel.db.', 'من نفس القائمة اختر Import، ثم أعد تشغيل الشاشة.'],
  },
  {
    brand: 'Tornado / Unionaire / Sharp', range: 'اللوحات التي تصدّر ملف dat وملف CSV، مثل Tornado ER9300 وER9500 وToshiba L3965', file: 'DVBS_Program.csv', formats: ['dvbs-csv'], edits: 'ترتيب وحذف فقط',
    save: ['أدخل فلاشة USB.', 'صدّر القنوات من قائمة الشاشة. يخرج DVBS_Program.csv ومعه cvt_database.dat أو ما يشبهه.', 'افتح هنا ملف CSV فقط.'],
    settings: [SEARCH, { do: 'أبقِ ملف ‎.dat بجوار ملف CSV على الفلاشة دون تغيير', why: 'الشاشة تستورد الملفين معًا، وترفض أحدهما وحده.' }, NAME('DVBS_Program.csv'), COUNTRY, USB],
    load: ['ضع ملف CSV المعدّل مكان الأصلي على نفس الفلاشة وبنفس الاسم.', 'من نفس القائمة اختر Import.'],
  },
  {
    brand: 'TCL', range: 'Android TV وGoogle TV', file: 'Channel_List_….tar', formats: ['tcl-tar'], edits: 'ترتيب، حذف، أسماء، قفل، إخفاء، مفضلة واحدة',
    save: ['أدخل فلاشة USB.', 'Settings ثم Channel، واختر تصدير القنوات إلى USB إن ظهر في موديلك.'],
    settings: [SEARCH, COUNTRY, NAME('Channel_List_….tar'), { do: 'لا تفك ضغط الملف', why: 'بداخله بصمة يُعاد حسابها هنا، وفكه يدويًا يفسدها.' }, AUTO, USB],
    load: ['انسخ الملف إلى الفلاشة باسمه الأصلي دون فكه.', 'من نفس القائمة اختر الاستيراد من USB.'],
  },
];

/**
 * ماركات منتشرة في الدول العربية. confirmed: صيغة ملفها معروفة من موديلات بعينها.
 * الماركة لا تحدد الصيغة وحدها، فالموديلات تختلف؛ والحكم النهائي لاسم الملف الذي تصدّره الشاشة.
 */
export interface TvBrand { name: string; ar: string; formats: TvFormatId[]; where: string; note?: string }
export const TV_BRANDS: TvBrand[] = [
  { name: 'Samsung', ar: 'سامسونج', formats: ['samsung-zip', 'samsung-scm'], where: 'كل الدول العربية' },
  { name: 'LG', ar: 'إل جي', formats: ['lg-xml', 'lg-json'], where: 'كل الدول العربية' },
  { name: 'Toshiba', ar: 'توشيبا', formats: ['hisense-servicelist', 'hisense-channel', 'dvbs-csv'], where: 'مصر والخليج', note: 'U5865 وU5965 غالبًا servicelist.db، وL5865 غالبًا channel.db، وL3965 غالبًا CSV.' },
  { name: 'Tornado', ar: 'تورنيدو', formats: ['dvbs-csv'], where: 'مصر', note: 'مؤكد لموديلات ER9300 وER9500.' },
  { name: 'Unionaire', ar: 'يونيون إير', formats: ['dvbs-csv'], where: 'مصر', note: 'مؤكد لموديل L32UR490.' },
  { name: 'Hisense', ar: 'هايسنس', formats: ['hisense-servicelist', 'hisense-channel'], where: 'كل الدول العربية' },
  { name: 'TCL', ar: 'تي سي إل', formats: ['tcl-tar'], where: 'كل الدول العربية' },
  { name: 'Sony', ar: 'سوني', formats: ['sony-sdb', 'mediatek-xml'], where: 'كل الدول العربية' },
  { name: 'Nikai', ar: 'نيكاي', formats: ['lg-json', 'lg-xml', 'hisense-servicelist'], where: 'الخليج', note: 'موديلات webOS ملفها GlobalClone، وغيرها servicelist.db.' },
  { name: 'Hyundai', ar: 'هيونداي', formats: ['lg-json', 'lg-xml'], where: 'مصر والخليج والمغرب العربي', note: 'مؤكد لموديل webOS رقم L650.' },
  { name: 'MTC', ar: 'إم تي سي', formats: ['lg-json', 'lg-xml'], where: 'مصر', note: 'مؤكد لموديل webOS رقم QMTUH350W.' },
  { name: 'Sharp', ar: 'شارب', formats: ['dvbs-csv'], where: 'مصر والخليج' },
  { name: 'Philips', ar: 'فيليبس', formats: ['mediatek-xml'], where: 'الخليج والمغرب العربي', note: 'موديلات Android الحديثة فقط.' },
  ...([['Haier', 'هاير', 'كل الدول العربية'], ['Xiaomi', 'شاومي', 'كل الدول العربية'], ['Skyworth', 'سكاي وورث', 'الخليج والعراق'], ['Panasonic', 'باناسونيك', 'الخليج'], ['Fresh', 'فريش', 'مصر'], ['ATA', 'آتا', 'مصر'], ['Jac', 'جاك', 'مصر'], ['Grand', 'جراند', 'مصر'], ['Castle', 'كاسل', 'مصر'],
    ['Dansat', 'دانسات', 'السعودية'], ['Arrow', 'آرو', 'السعودية'], ['Wansa', 'ونسة', 'الكويت'], ['Geepas', 'جيباس', 'الخليج'], ['Condor', 'كوندور', 'الجزائر'], ['IRIS', 'إيريس', 'الجزائر'], ['Brandt', 'براندت', 'الجزائر وتونس'], ['Telefunken', 'تليفونكن', 'تونس ومصر']] as const).map(([name, ar, where]): TvBrand => ({ name, ar, where, formats: [] })),
];
export const TV_UNSUPPORTED = 'ملفات LG الثنائية قبل 2012، وقنوات Samsung الأرضية والكابل بصيغة scm، وملفات Panasonic وPhilips القديمة.';
