// اختبار البرنامج نفسه: يفتحه، ويقرأ البيانات، ويحرر، وينزّل ملفًا، ثم يعيد فتحه دون إنترنت.
// node smoke.mjs [مسار البرنامج المثبّت]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const exe = process.argv[2];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-smoke-'));
const open = async (extra = []) => {
  const app = await _electron.launch({ executablePath: exe, args: [...(exe ? [] : ['.']), ...extra], env: { ...process.env, RECEIVER_HUB_PROFILE: profile } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { app, page, errors };
};
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const later = async (page) => { const b = page.getByRole('button', { name: /لاحق/ }); if (await b.count()) await b.first().click(); };

let { app, page, errors } = await open();
await app.evaluate(({ app: a }, dir) => a.setPath('downloads', dir), profile);
await page.getByText('آخر فحص', { exact: false }).first().waitFor();
await later(page);
const cached = fs.readdirSync(profile).filter((d) => d.startsWith('data-'));
assert.equal(cached.length, 1, 'البيانات الحديثة لم تُنزّل من GitHub');
await go(page, '#studio');
await page.getByRole('button', { name: 'تجربة بقائمة نموذجية' }).click();
await page.getByText('Quran Kareem').first().waitFor();
await page.screenshot({ path: 'smoke-studio.png' });

// التنزيل بنفس الاسم مرتين لا يستبدل الأول
for (let n = 0; n < 2; n++) {
  await page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'قائمة.json'; a.click(); });
  await new Promise((r) => setTimeout(r, 700));
}
assert.deepEqual(fs.readdirSync(profile).filter((f) => f.startsWith('قائمة')).sort(), ['قائمة (1).json', 'قائمة.json']);

// قاعدة SQLite لملفات الشاشات تحتاج wasm
assert.ok(await page.evaluate(() => WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => true)), 'wasm محظور');
assert.equal(await page.evaluate(() => typeof window.showDirectoryPicker), 'function');
assert.equal(await page.evaluate(() => typeof globalThis.require), 'undefined');
assert.equal(await page.evaluate(() => fetch('app://receiver-hub/..%2f..%2fpackage.json').then((r) => r.status)), 404);
assert.deepEqual(errors.filter((e) => !e.includes('404')), []);
await app.close();

// دون إنترنت: القائمة المحفوظة والمحرر يعملان
({ app, page, errors } = await open(['--proxy-server=127.0.0.1:9']));
await page.getByText('آخر فحص', { exact: false }).first().waitFor();
await page.screenshot({ path: 'smoke-offline.png' });
await go(page, '#files');
await page.getByText(/الملفات \(\d+\)/).waitFor();
assert.deepEqual(errors, []);
await app.close();
fs.rmSync(profile, { recursive: true, force: true });
console.log('البرنامج يعمل: البيانات، والمحرر، والتنزيل، والعمل دون إنترنت');
