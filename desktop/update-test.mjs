// اختبار التحديث الذاتي على ويندوز: نسخة قديمة مثبّتة ترى نسخة أحدث، وتنزّلها، وتثبّتها، وتعمل بها.
// node update-test.mjs <البرنامج المثبّت> <مجلد النسخة الأحدث> <رقمها>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { _electron } from 'playwright-core';

const [exe, dir, want] = process.argv.slice(2);
const server = http.createServer((q, r) => {
  const f = path.join(dir, path.basename(new URL(q.url, 'http://x').pathname));
  if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  const size = fs.statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  const start = m ? Number(m[1]) : 0, end = m && m[2] ? Number(m[2]) : size - 1;
  r.writeHead(m ? 206 : 200, { 'content-length': end - start + 1, ...(m && { 'content-range': `bytes ${start}-${end}/${size}` }) });
  fs.createReadStream(f, { start, end }).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
// مصدر التحديث يُكتب عند البناء في هذا الملف. هنا فقط نوجّهه إلى الخادم المحلي
const resources = path.join(path.dirname(exe), 'resources');
fs.writeFileSync(path.join(resources, 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${server.address().port}\nupdaterCacheDirName: receiver-hub-update-test\n`);

const launch = async () => { const app = await _electron.launch({ executablePath: exe }); return { app, page: await app.firstWindow() }; };
let { app, page } = await launch();
app.process().stderr?.on('data', (d) => process.stderr.write(d));
const before = await app.evaluate(({ app: a }) => a.getVersion());
assert.notEqual(before, want);
await page.getByText('نسخة جديدة من التطبيق جاهزة').waitFor({ timeout: 120_000 });
await page.screenshot({ path: 'smoke-update.png' });
const closed = new Promise((r) => app.once('close', r));
const later = page.getByRole('button', { name: 'لاحقًا' }).first();
if (await page.locator('dialog[open]').count()) await later.click(); // طلب مجلد العمل أول مرة
await page.getByRole('button', { name: 'تحديث الآن' }).click();
await closed;

// المثبّت الصامت يستبدل الملفات ثم يشغّل النسخة الجديدة. مفتاح النسخة المثبّتة في السجل يتغير في النهاية
const { execFileSync } = await import('node:child_process');
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();
const installed = () => ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -like 'Receiver Hub*' }).DisplayVersion");
let version = '', running = '';
for (let i = 0; i < 60 && !(version === want && running); i++) { await new Promise((r) => setTimeout(r, 2000)); version = installed(); running = ps("(Get-Process 'Receiver Hub' -ErrorAction SilentlyContinue | Select-Object -First 1).Id"); }
assert.equal(version, want, 'لم تُثبَّت النسخة الجديدة');
assert.ok(running, 'لم يُفتح البرنامج بعد التحديث');
ps("Get-Process 'Receiver Hub' | Stop-Process -Force");
await new Promise((r) => setTimeout(r, 2000));
({ app, page } = await launch());
assert.equal(await app.evaluate(({ app: a }) => a.getVersion()), want);
assert.ok(fs.readFileSync(path.join(resources, 'app-update.yml'), 'utf8').includes('provider: github'), 'النسخة الجديدة لا تتابع GitHub');
await app.close();
server.close();
console.log(`تحدّث البرنامج نفسه من ${before} إلى ${want}`);
