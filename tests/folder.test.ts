import { describe, expect, it } from 'vitest';
import { listFolder, readFrom, writeNew } from '../src/core/folder';

const err = (name: string) => Object.assign(new Error(name), { name });
/** بديل بسيط لمجلد المتصفح */
class Dir {
  kind = 'directory' as const;
  items = new Map<string, Dir | FileH>();
  constructor(public name: string) {}
  async *values() { yield* this.items.values(); }
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { const x = this.items.get(n); if (x instanceof Dir) return x; if (x) throw err('TypeMismatchError'); if (!o?.create) throw err('NotFoundError'); const d = new Dir(n); this.items.set(n, d); return d; }
  async getFileHandle(n: string, o?: { create?: boolean }) { const x = this.items.get(n); if (x instanceof FileH) return x; if (x) throw err('TypeMismatchError'); if (!o?.create) throw err('NotFoundError'); const f = new FileH(n); this.items.set(n, f); return f; }
  async removeEntry(n: string) { this.items.delete(n); }
  put(n: string, text: string, at = 0) { const f = new FileH(n); f.text = text; f.at = at; this.items.set(n, f); return this; }
}
class FileH {
  kind = 'file' as const; text = ''; at = 0; static full = false;
  constructor(public name: string) {}
  async getFile() { return new File([this.text], this.name, { lastModified: this.at }); }
  async createWritable() { let t = ''; return { write: async (c: string | Uint8Array) => { if (FileH.full) throw err('QuotaExceededError'); t = typeof c === 'string' ? c : new TextDecoder().decode(c); }, close: async () => { this.text = t; }, abort: async () => undefined }; }
}
const as = (d: Dir) => d as unknown as FileSystemDirectoryHandle;

describe('مجلد العمل', () => {
  it('يعرض ملفات القنوات من المجلد وما بداخله، الأحدث أولًا', async () => {
    const d = new Dir('قنوات').put('قديم.bin', 'a', 1).put('photo.jpg', 'x', 9).put('empty.bin', '', 9).put('.hidden.bin', 'x', 9);
    d.items.set('LG', new Dir('LG').put('GlobalClone00001.TLL', 'b', 5));
    const { files, more } = await listFolder(as(d));
    expect(files.map((f) => f.path)).toEqual(['LG/GlobalClone00001.TLL', 'قديم.bin']);
    expect(more).toBe(false);
    expect(new TextDecoder().decode(await readFrom(as(d), 'LG/GlobalClone00001.TLL'))).toBe('b');
  });
  it('لا يستبدل ملفًا موجودًا أبدًا', async () => {
    const d = new Dir('قنوات').put('مدمج.bin', 'الأصل');
    expect(await writeNew(as(d), 'مدمج.bin', new TextEncoder().encode('جديد'))).toBe('مدمج (2).bin');
    expect(await writeNew(as(d), 'مدمج.bin', 'ثالث')).toBe('مدمج (3).bin');
    expect((d.items.get('مدمج.bin') as FileH).text).toBe('الأصل');
    expect((d.items.get('مدمج (2).bin') as FileH).text).toBe('جديد');
  });
  it('ملف الشاشة يحتفظ باسمه داخل مجلد فرعي جديد', async () => {
    const d = new Dir('tv').put('GlobalClone00001.TLL', 'الأصل');
    expect(await writeNew(as(d), 'GlobalClone00001.TLL', '1', 'للشاشة 2026-12-27')).toBe('للشاشة 2026-12-27/GlobalClone00001.TLL');
    expect(await writeNew(as(d), 'GlobalClone00001.TLL', '2', 'للشاشة 2026-12-27')).toBe('للشاشة 2026-12-27 (2)/GlobalClone00001.TLL');
    expect((d.items.get('GlobalClone00001.TLL') as FileH).text).toBe('الأصل');
  });
  it('فشل الكتابة لا يترك ملفًا فارغًا', async () => {
    const d = new Dir('قنوات').put('a.bin', 'الأصل');
    FileH.full = true;
    await expect(writeNew(as(d), 'a.bin', 'x')).rejects.toThrow();
    FileH.full = false;
    expect([...d.items.keys()]).toEqual(['a.bin']);
  });
});
