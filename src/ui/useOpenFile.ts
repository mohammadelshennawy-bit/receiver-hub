import { useState } from 'react';
import type { TextEncodingName } from '../core/encoding';
import { openFile } from '../core/formats/import';
import { allBinaries, useApp } from '../store/app';
import { useFiles } from '../store/files';
import { pairProblem, toSource, useStudio, type OpenedFile } from '../store/studio';

interface LoadOptions { encoding?: TextEncodingName; synthetic?: boolean; itemId?: string }

/** فتح ملف في المحرر أو للمقارنة، مع حفظه في «ملفاتي». */
export function useOpenFile() {
  const custom = useApp((s) => s.binaries);
  const open = useStudio((s) => s.open);
  const add = useFiles((s) => s.add);
  const [error, setError] = useState<{ name: string; message: string } | null>(null);
  const load = async (name: string, bytes: Uint8Array, o: LoadOptions = {}) => {
    const r = await openFile(name, bytes, allBinaries(custom), o.encoding);
    if (!o.synthetic) void add({ name: r.name, label: r.formatLabel, channels: r.db.channels.length, itemId: o.itemId, tv: !!r.tv }, bytes);
    return { r, file: { source: toSource(r.name, r, o.synthetic), db: r.db } satisfies OpenedFile };
  };
  const run = async (name: string, bytes: Uint8Array, o: LoadOptions & { compare?: boolean } = {}) => {
    try {
      const { source, setLatest } = useStudio.getState();
      const { r, file } = await load(name, bytes, o.compare ? { ...o, encoding: o.encoding ?? source?.encoding } : o);
      if (o.compare && source) {
        const problem = pairProblem(source.merged?.original.source ?? source, file.source);
        if (problem) throw new Error(problem);
        setLatest(file);
      } else open(r.name, r, o.synthetic);
      setError(null);
      return true;
    } catch (e) { setError({ name, message: (e as Error).message }); return false; }
  };
  return { run, load, error, setError };
}
