import { useState } from 'react';
import type { TextEncodingName } from '../core/encoding';
import { openFile } from '../core/formats/import';
import { allBinaries, useApp } from '../store/app';
import { useFiles } from '../store/files';
import { useStudio } from '../store/studio';

/** فتح ملف في المحرر أو للمقارنة، مع حفظه في «ملفاتي». */
export function useOpenFile() {
  const custom = useApp((s) => s.binaries);
  const open = useStudio((s) => s.open);
  const setCompare = useStudio((s) => s.setCompare);
  const add = useFiles((s) => s.add);
  const [error, setError] = useState<{ name: string; message: string } | null>(null);
  const run = async (name: string, bytes: Uint8Array, o: { encoding?: TextEncodingName; synthetic?: boolean; itemId?: string; compare?: boolean } = {}) => {
    try {
      const r = await openFile(name, bytes, allBinaries(custom), o.encoding);
      if (!o.synthetic) void add({ name: r.name, label: r.formatLabel, channels: r.db.channels.length, itemId: o.itemId, tv: !!r.tv }, bytes);
      if (o.compare) setCompare({ name: r.name, bytes }); else open(r.name, r, o.synthetic);
      setError(null);
      return true;
    } catch (e) { setError({ name, message: (e as Error).message }); return false; }
  };
  return { run, error, setError };
}
