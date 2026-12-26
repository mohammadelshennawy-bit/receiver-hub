import { readdirSync, readFileSync } from 'node:fs';
import { binaryProfileSchema } from '../src/core/binary/profile';
import { deviceProfileSchema } from '../src/profiles/device';
import { loadSources } from './watch/config';

let bad = 0;
const ids = { devices: new Set<string>(), binary: new Set<string>() };
const wanted: [string, string][] = [];
for (const [dir, schema] of [['binary', binaryProfileSchema], ['devices', deviceProfileSchema]] as const)
  for (const f of readdirSync(`src/profiles/${dir}`).filter((x) => x.endsWith('.json'))) {
    const r = schema.safeParse(JSON.parse(readFileSync(`src/profiles/${dir}/${f}`, 'utf8')));
    const errors = r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    if (r.success) {
      if (ids[dir].has(r.data.id)) errors.push(`معرّف مكرر: ${r.data.id}`);
      if (`${r.data.id}.json` !== f) errors.push(`اسم الملف يجب أن يكون ${r.data.id}.json`);
      ids[dir].add(r.data.id);
      if ('adapter' in r.data) for (const b of r.data.adapter.binaryProfiles) wanted.push([f, b]);
    }
    console.log(`${errors.length ? '✗' : '✓'} ${dir}/${f}`);
    errors.forEach((e) => console.log(`    ${e}`));
    bad += errors.length;
  }
for (const [f, b] of wanted) if (!ids.binary.has(b)) { console.log(`✗ ${f}: صيغة ثنائية غير موجودة: ${b}`); bad++; }
console.log(`✓ sources.json: ${loadSources().length} مصدر مفعّل`);
process.exitCode = bad ? 1 : 0;
