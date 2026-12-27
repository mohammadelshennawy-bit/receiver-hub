import { useMemo, useState } from 'react';
import { addMark, cleanMark, EMOJI_MARKS, hasMark, removeMark, SAFE_MARKS, unwritable, type Mark, type NameField } from '../../core/ops/mark';
import { useStudio, type SourceFile } from '../../store/studio';
import { Button, Card, Field, cx } from './ui';
import { channelsText } from '../util';

const KEY = 'receiver-hub/mark';
const load = (): Mark => { try { const m = JSON.parse(localStorage.getItem(KEY) ?? '') as Mark; return { text: cleanMark(String(m.text)), at: m.at === 'end' ? 'end' : 'start' }; } catch { return { text: '*', at: 'start' }; } };
/** آخر علامة اختارها المستخدم */
export function useMark(): [Mark, (m: Mark) => void] {
  const [mark, set] = useState(load);
  return [mark, (m) => { set(m); try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* تصفح خاص */ } }];
}
/** كيف يكتب الملف المفتوح أسماء قنواته */
export function nameField(source: SourceFile | null): NameField {
  const p = source?.binary?.profile;
  return p ? { encoding: p.defaultEncoding, size: p.channel.fields.name?.size } : source?.format === 'satcodx' ? { encoding: 'latin1' } : { encoding: 'utf-8' };
}

export function MarkPicker({ mark, onChange, names }: { mark: Mark; onChange: (m: Mark) => void; names: string[] }) {
  const source = useStudio((s) => s.source);
  const field = nameField(source);
  const bad = useMemo(() => unwritable(names, mark.text, field), [names, mark.text, field.encoding, field.size]); // eslint-disable-line react-hooks/exhaustive-deps
  const emoji = /\p{Extended_Pictographic}/u.test(mark.text);
  const canEmoji = field.encoding === 'utf-8';
  const chip = (t: string) => <button key={t} type="button" aria-pressed={mark.text === t} aria-label={`رمز ${t}`} onClick={() => onChange({ ...mark, text: t })} className={cx('grid size-9 place-items-center rounded-md border pointer-coarse:size-11', mark.text === t ? 'border-petrol-ink bg-petrol-soft' : 'bg-surface hover:bg-petrol-soft')}>{t}</button>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">{SAFE_MARKS.map(chip)}{canEmoji && EMOJI_MARKS.map(chip)}</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="حرف أو رمز آخر"><input className="field" dir="auto" value={mark.text} onChange={(e) => onChange({ ...mark, text: cleanMark(e.target.value) })} /></Field>
        <Field label="مكانه"><select className="field" value={mark.at} onChange={(e) => onChange({ ...mark, at: e.target.value as Mark['at'] })}><option value="start">قبل الاسم</option><option value="end">بعد الاسم</option></select></Field>
      </div>
      {mark.text && names[0] && <p>مثال: <bdi className="font-medium">{addMark(names[0], mark, field)}</bdi></p>}
      {bad > 0 && <p className="text-warn">ملف هذا الجهاز لا يكتب «{mark.text}» مع {channelsText(bad)}، وسيُحذف الرمز منها عند التصدير. استخدم رمزًا من الصف الأول أو حرفًا عربيًا أو إنجليزيًا.</p>}
      {!bad && emoji && <p className="text-muted">يُحفظ الإيموجي في الملف، وظهوره يتوقف على خط الشاشة. جرّبه على قناة واحدة أولًا.</p>}
      {!canEmoji && !bad && <p className="text-[0.8125rem] text-muted">ملفات الريسيفر لا تكتب الإيموجي. الرموز أعلاه تظهر على كل الأجهزة.</p>}
    </div>
  );
}

export function MarkCard() {
  const { db, selected, patchChannels, source } = useStudio();
  const [mark, setMark] = useMark();
  const chosen = useMemo(() => db!.channels.filter((c) => selected.has(c.id)), [db, selected]);
  const names = useMemo(() => chosen.map((c) => c.name), [chosen]);
  const field = nameField(source);
  const marked = db!.channels.filter((c) => hasMark(c.name, mark));
  return (
    <Card title="تمييز القنوات برمز">
      <MarkPicker mark={mark} onChange={setMark} names={names.length ? names : ['Nile TV']} />
      <div className="mt-3 grid gap-2">
        <Button disabled={!chosen.length || !mark.text} onClick={() => patchChannels(`تمييز ${channelsText(chosen.length)} بـ ${mark.text}`, selected, (c) => ({ name: addMark(c.name, mark, field) }))}>{chosen.length ? `إضافته إلى ${channelsText(chosen.length)}` : 'حدد قنوات لإضافته إليها'}</Button>
        {marked.length > 0 && <Button variant="ghost" onClick={() => patchChannels(`إزالة ${mark.text}`, new Set(marked.map((c) => c.id)), (c) => ({ name: removeMark(c.name, mark) }))}>إزالته من {channelsText(marked.length)}</Button>}
      </div>
    </Card>
  );
}
