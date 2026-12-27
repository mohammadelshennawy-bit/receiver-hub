import { cleanFileName } from './ops/filename';

/** ملف قنوات داخل مجلد العمل. المسار نسبي إلى المجلد. */
export interface FolderFile { path: string; name: string; size: number; modified: number }

const EXT = /\.(bin|sdx|abs|fdu|udf|xml|csv|json|zip|scm|tll|db|tar|dat)$/i;
const MAX_SIZE = 64 * 1024 * 1024, MAX_FILES = 500, MAX_DEPTH = 3;

/** ملفات القنوات في المجلد وما بداخله، الأحدث أولًا. ما تعذرت قراءته يُتخطى ولا يوقف الباقي. */
export async function listFolder(dir: FileSystemDirectoryHandle): Promise<{ files: FolderFile[]; more: boolean }> {
  const files: FolderFile[] = [];
  let more = false;
  const walk = async (d: FileSystemDirectoryHandle, base: string, depth: number): Promise<void> => {
    const inner: FileSystemDirectoryHandle[] = [];
    for await (const h of d.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') { inner.push(h as FileSystemDirectoryHandle); continue; }
      if (!EXT.test(h.name)) continue;
      if (files.length >= MAX_FILES) { more = true; return; }
      try {
        const f = await (h as FileSystemFileHandle).getFile();
        if (f.size > 0 && f.size <= MAX_SIZE) files.push({ path: base + h.name, name: h.name, size: f.size, modified: f.lastModified });
      } catch { /* ملف مقفول أو حُذف للتو */ }
    }
    if (depth < MAX_DEPTH) for (const i of inner) { try { await walk(i, `${base}${i.name}/`, depth + 1); } catch { /* مجلد محجوب */ } }
  };
  await walk(dir, '', 1);
  return { files: files.sort((a, b) => b.modified - a.modified), more };
}

export async function readFrom(dir: FileSystemDirectoryHandle, path: string): Promise<Uint8Array> {
  const parts = path.split('/');
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
  return new Uint8Array(await (await (await d.getFileHandle(parts.at(-1)!)).getFile()).arrayBuffer());
}

async function taken(d: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try { await d.getFileHandle(name); return true; } catch (e) {
    const kind = (e as DOMException).name;
    if (kind === 'NotFoundError') return false;
    if (kind === 'TypeMismatchError') return true; // مجلد بنفس الاسم
    throw e;
  }
}
async function freeName(d: FileSystemDirectoryHandle, name: string): Promise<string> {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; i < 1000; i++) { const n = i === 1 ? name : `${stem} (${i})${ext}`; if (!(await taken(d, n))) return n; }
  throw new Error('توجد نسخ كثيرة بهذا الاسم. غيّر اسم الملف.');
}

/**
 * يكتب ملفًا جديدًا ولا يستبدل ملفًا موجودًا أبدًا: الاسم المكرر يأخذ رقمًا.
 * ‎`into`‎: مجلد فرعي جديد، لملفات الشاشات التي يجب أن يبقى اسمها كما هو.
 */
export async function writeNew(dir: FileSystemDirectoryHandle, name: string, content: Uint8Array | string, into?: string): Promise<string> {
  let d = dir, base = '';
  if (into) { const sub = await freeName(dir, cleanFileName(into)); d = await dir.getDirectoryHandle(sub, { create: true }); base = `${sub}/`; }
  const free = await freeName(d, name);
  const h = await d.getFileHandle(free, { create: true });
  try {
    const w = await h.createWritable();
    try { await w.write(content as FileSystemWriteChunkType); await w.close(); } catch (e) { await w.abort().catch(() => undefined); throw e; }
  } catch (e) {
    await d.removeEntry(free).catch(() => undefined); // الملف الفارغ الذي أنشأناه نحن
    throw e;
  }
  return base + free;
}
