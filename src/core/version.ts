/** نسخة الواجهة: أسماء ملفات البناء المذكورة في الصفحة، وتتغير مع كل تعديل في الكود. بيانات الرصد لا تغيّرها. */
export const buildOf = (html: string): string => [...new Set([...html.matchAll(/assets\/[\w-]+\.(?:js|css)/g)].map((m) => m[0]))].sort().join('|');

/** هل على الموقع نسخة غير التي تعمل الآن؟ صفحة بلا ملفات بناء (تطوير أو خطأ) لا تُحسب تحديثًا. */
export const isNewer = (running: string, published: string): boolean => !!running && !!published && running !== published;
