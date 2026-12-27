// نسخة ويندوز: تعرض نفس واجهة الموقع (dist) من الجهاز، وتجلب بيانات الرصد من GitHub عند توفر الإنترنت.
const { app, BrowserWindow, ipcMain, Menu, net, protocol, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const path = require('node:path');

const ORIGIN = 'app://receiver-hub';
const DIST = fs.existsSync(path.join(__dirname, 'dist')) ? path.join(__dirname, 'dist') : path.join(__dirname, '..', 'dist');
const DATA_URL = 'https://raw.githubusercontent.com/mohammadelshennawy-bit/receiver-hub/main/public/data/';
const DATA_FILES = ['updates.json', 'status.json', 'library.json'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: https://*.supabase.co; object-src 'none'; base-uri 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.setAppUserModelId('receiverhub.desktop'); // نفس appId حتى تظهر الأيقونة في شريط المهام وتثبت عليه
if (process.env.RECEIVER_HUB_PROFILE) app.setPath('userData', process.env.RECEIVER_HUB_PROFILE); // للاختبار فقط

/** الأحدث من GitHub، وإلا آخر نسخة نُزّلت، وإلا النسخة المرفقة بالبرنامج. */
async function readData(name) {
  // مجلد لكل إصدار: حتى لا تحجب نسخة قديمة محفوظة بيانات أحدث مرفقة بتثبيت جديد
  const saved = path.join(app.getPath('userData'), `data-${app.getVersion()}`, name);
  try {
    const r = await net.fetch(DATA_URL + name, { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    JSON.parse(text);
    await fs.promises.mkdir(path.dirname(saved), { recursive: true });
    await fs.promises.writeFile(saved, text);
    return text;
  } catch {
    try { const text = await fs.promises.readFile(saved, 'utf8'); JSON.parse(text); return text; } catch { return fs.promises.readFile(path.join(DIST, 'data', name), 'utf8'); }
  }
}

async function serve(request) {
  const url = new URL(request.url);
  const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.join(DIST, rel);
  if (url.host !== 'receiver-hub' || !file.startsWith(DIST + path.sep)) return new Response('', { status: 404 });
  try {
    const data = /^data\/([\w-]+\.json)$/.exec(rel);
    const body = data && DATA_FILES.includes(data[1]) ? await readData(data[1]) : await fs.promises.readFile(file);
    return new Response(body, { headers: { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': CSP } });
  } catch { return new Response('', { status: 404 }); }
}

const openOutside = (url) => { if (/^https?:\/\//i.test(url)) void shell.openExternal(url); };

/** التنزيل يُحفظ في مجلد التنزيلات باسم غير مستخدم، ثم يُفتح المجلد عليه. */
function onDownload(_event, item) {
  const dir = app.getPath('downloads');
  const { name, ext } = path.parse(path.basename(item.getFilename()));
  let target = path.join(dir, name + ext);
  for (let n = 1; fs.existsSync(target); n++) target = path.join(dir, `${name} (${n})${ext}`);
  item.setSavePath(target);
  item.once('done', (_e, state) => { if (state === 'completed' && !process.env.RECEIVER_HUB_PROFILE) shell.showItemInFolder(target); });
}

/**
 * البرنامج يحدّث نفسه من GitHub Releases: ينزّل النسخة الجديدة في الخلفية، ويثبّتها عند الإغلاق،
 * أو فورًا إذا ضغط المستخدم «تحديث الآن» في الشريط الذي تعرضه الواجهة.
 */
let updateReady = null;
function startUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.on('error', (e) => console.warn('update:', e.message)); // لا إنترنت أو GitHub مشغول: يُعاد لاحقًا
  autoUpdater.on('update-downloaded', ({ version }) => {
    updateReady = version;
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update-ready', version);
  });
  const check = () => { if (!updateReady) autoUpdater.checkForUpdates().catch(() => undefined); };
  check();
  setInterval(check, 4 * 60 * 60_000);
}
const ours = (e) => String(e.senderFrame?.url ?? '').startsWith(`${ORIGIN}/`);
ipcMain.on('app-version', (e) => { e.returnValue = ours(e) ? app.getVersion() : ''; });
ipcMain.handle('update-state', (e) => (ours(e) ? updateReady : null));
ipcMain.on('update-install', (e) => { if (ours(e) && updateReady) autoUpdater.quitAndInstall(true, true); });

/** بيانات الإصدارات السابقة: لكل إصدار مجلده، ولا حاجة للقديم بعد التحديث. */
function dropOldData() {
  const dir = app.getPath('userData');
  try { for (const n of fs.readdirSync(dir)) if (/^data-\d/.test(n) && n !== `data-${app.getVersion()}`) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch { /* تُحذف في مرة قادمة */ }
}

const MENU = Menu.buildFromTemplate([
  { label: 'عرض', submenu: [
    { label: 'تحديث', role: 'reload' }, { type: 'separator' },
    { label: 'تكبير', role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { label: 'تصغير', role: 'zoomOut' }, { label: 'الحجم الأصلي', role: 'resetZoom' },
    { type: 'separator' }, { label: 'ملء الشاشة', role: 'togglefullscreen' },
  ] },
  { label: 'البرنامج', submenu: [{ label: 'مشكاة · برمجيات نافعة للهاتف والحاسب', click: () => openOutside('https://mishkatapps.github.io') }, { label: `الإصدار ${app.getVersion()}`, enabled: false }, { label: 'خروج', role: 'quit' }] },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 380, minHeight: 560, show: false, autoHideMenuBar: true, backgroundColor: '#eef2f3', title: 'مركز الريسيفر', icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) { e.preventDefault(); openOutside(url); } });
  win.webContents.on('context-menu', (_e, p) => {
    if (p.isEditable) Menu.buildFromTemplate([{ label: 'قص', role: 'cut' }, { label: 'نسخ', role: 'copy' }, { label: 'لصق', role: 'paste' }, { label: 'تحديد الكل', role: 'selectAll' }]).popup();
    else if (p.selectionText) Menu.buildFromTemplate([{ label: 'نسخ', role: 'copy' }]).popup();
  });
  void win.loadURL(`${ORIGIN}/index.html`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const [w] = BrowserWindow.getAllWindows(); if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    const s = session.defaultSession;
    protocol.handle('app', serve);
    // لا إذن إلا لمجلد العمل الذي يختاره المستخدم بنفسه
    const allowed = (permission, origin) => permission === 'fileSystem' && String(origin ?? '').startsWith(ORIGIN);
    s.setPermissionRequestHandler((_wc, permission, done, d) => done(allowed(permission, d.requestingUrl)));
    s.setPermissionCheckHandler((_wc, permission, origin) => allowed(permission, origin));
    s.on('will-download', onDownload);
    Menu.setApplicationMenu(MENU);
    createWindow();
    dropOldData();
    startUpdates();
  });
}
