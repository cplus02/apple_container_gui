const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { buildMenu, normalize: normalizeLang } = require('./menu');

// GUI App 啟動時 PATH 常常沒有 Homebrew，先補上，否則會找不到 container 指令
const EXTRA_PATH = ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin'];
process.env.PATH = [...EXTRA_PATH, process.env.PATH || ''].join(':');

const ALLOWED_CMDS = new Set(['container', 'brew']);
let win = null;
// 設定資料夾沿用 package.json 的 name（apple-container-gui）：package.json 改以 productName 當 App 名稱後，Electron 預設會換資料夾，舊版的設定會讀不到
app.setPath('userData', path.join(app.getPath('appData'), 'apple-container-gui'));

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1040,
    minHeight: 640,
    title: 'Apple Container 管理工具',
    // macOS 原生外觀：標題列融入內容、側欄半透明毛玻璃，淺色／深色跟隨系統
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    vibrancy: 'sidebar',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false, // 用不到拼字檢查，省下字典載入的記憶體
    },
  });
  win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
}

app.setAboutPanelOptions({
  applicationName: 'Apple Container 管理工具',
  applicationVersion: app.getVersion(),
  copyright: 'Copyright © 2026 cplus02 · MIT License',
  website: 'https://github.com/cplus02/apple_container_gui',
});
ipcMain.handle('app:info', () => ({ name: app.getName(), version: app.getVersion() }));
app.whenReady().then(() => {
  applyLang(readLang() || (/^zh/i.test(app.getLocale()) ? 'zh' : 'en')); // 沒記錄就先跟隨系統，renderer 開機後會再同步
  createWindow();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ---------- 單次執行（短指令用） ----------
function runOnce(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd, args,
      { timeout: opts.timeoutMs || 120000, maxBuffer: 64 * 1024 * 1024, env: process.env },
      (err, stdout, stderr) => {
        resolve({
          code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? String((err.message || err).split('\n')[0]) : null,
          notFound: !!err && (err.code === 'ENOENT' || /ENOENT/.test(String(err.message || ''))),
        });
      }
    );
  });
}

ipcMain.handle('cli:exec', async (_e, cmd, args, opts) => {
  if (!ALLOWED_CMDS.has(cmd)) return { code: 1, stdout: '', stderr: '不允許的指令', error: 'denied' };
  return runOnce(cmd, args || [], opts || {});
});

ipcMain.handle('cli:execJson', async (_e, cmd, args, opts) => {
  if (!ALLOWED_CMDS.has(cmd)) return { code: 1, data: null, stdout: '', stderr: '不允許的指令' };
  const r = await runOnce(cmd, args || [], opts || {});
  let data = null;
  try { data = r.stdout.trim() ? JSON.parse(r.stdout) : null; } catch { data = null; }
  return { ...r, data };
});

// ---------- 串流執行（logs -f、exec、stats、build、pull 這種長指令用） ----------
const sessions = new Map();
let nextSessionId = 1;

ipcMain.handle('cli:spawn', (e, cmd, args, opts = {}) => {
  if (!ALLOWED_CMDS.has(cmd)) throw new Error('不允許的指令: ' + cmd);
  const id = nextSessionId++;
  const child = spawn(cmd, args || [], {
    env: { ...process.env, ...(opts.env || {}) },
    cwd: opts.cwd || undefined,
  });
  sessions.set(id, child);
  const wc = e.sender;
  child.stdout.on('data', (d) => { try { wc.send('cli:data', { id, stream: 'stdout', data: d.toString() }); } catch {} });
  child.stderr.on('data', (d) => { try { wc.send('cli:data', { id, stream: 'stderr', data: d.toString() }); } catch {} });
  child.on('close', (code, signal) => {
    sessions.delete(id);
    try { wc.send('cli:exit', { id, code, signal }); } catch {}
  });
  child.on('error', (err) => {
    sessions.delete(id);
    try { wc.send('cli:exit', { id, code: -1, signal: null, error: String(err) }); } catch {}
  });
  return id;
});

ipcMain.handle('cli:write', (_e, { id, data }) => {
  const c = sessions.get(Number(id));
  if (c && c.stdin && c.stdin.writable) { try { c.stdin.write(data); return true; } catch { return false; } }
  return false;
});

ipcMain.handle('cli:kill', (_e, { id, signal }) => {
  const c = sessions.get(Number(id));
  if (c) { try { c.kill(signal || 'SIGTERM'); return true; } catch { return false; } }
  return false;
});

// ---------- 服務就緒檢查 ----------
// 不能只看 system status：apple/container#2614 —— 服務若從 SSH 之類的 session 啟動，GUI 這邊會誤判成未註冊，
// 改以 system version 有沒有 apiserver 那一列為準
async function serviceRunning() {
  const st = await runOnce('container', ['system', 'status', '--format', 'json']);
  if (st.code === 0 && /"status"\s*:\s*"running"/.test(st.stdout)) return true;
  const ver = await runOnce('container', ['system', 'version', '--format', 'json'], { timeoutMs: 20000 });
  return ver.code === 0 && /"appName"\s*:\s*"container-apiserver"/.test(ver.stdout);
}
ipcMain.handle('env:service', async () => ({ running: await serviceRunning() }));

// ---------- 啟動環境檢查 ----------
ipcMain.handle('env:check', async () => {
  const result = {
    installed: false,
    path: null,
    version: null,
    running: false,
    os: `${process.platform} ${process.arch}`,
    error: null,
  };
  // 1. 有沒有裝 CLI
  const ver = await runOnce('container', ['--version']);
  if (ver.notFound || /command not found/i.test(ver.stderr + ver.error)) {
    result.error = 'NOT_INSTALLED';
    return result;
  }
  if (ver.code !== 0 && !ver.stdout) {
    result.error = 'VERSION_FAILED';
    return result;
  }
  result.installed = true;
  result.version = (ver.stdout || ver.stderr).trim().split('\n')[0];
  const which = await runOnce('sh', ['-lc', 'command -v container']);
  result.path = (which.stdout || '').trim() || null;
  // 2. 服務有沒有在跑
  result.running = await serviceRunning();
  result.openedAtLogin = !!app.getLoginItemSettings().wasOpenedAtLogin;
  return result;
});

// ---------- 登入項目（登入時自動開啟 App）----------
// macOS 13+ 走 SMAppService：未簽名的 App 註冊會靜默失敗（不 throw、沒有回傳值），所以設定後一律讀回 status 驗證
function loginState() {
  const s = app.getLoginItemSettings();
  return { enabled: !!s.openAtLogin, status: s.status || '', openedAtLogin: !!s.wasOpenedAtLogin, packaged: app.isPackaged };
}
// 只在打包後、且從固定位置執行時才允許設定：開發模式會註冊到 Electron.app 本身，DMG 或 AppTranslocation 的路徑登入後就不存在了
function loginBlock() {
  if (!app.isPackaged) return { reason: 'dev' };
  const p = process.execPath;
  if (p.startsWith('/Volumes/')) return { reason: 'dmg' };
  if (p.includes('/AppTranslocation/')) return { reason: 'translocated' };
  return null;
}
ipcMain.handle('login:get', () => ({ ...loginState(), blocked: loginBlock() }));
ipcMain.handle('login:set', (_e, on) => {
  const blocked = loginBlock();
  if (blocked) return { ok: false, reason: blocked.reason, ...loginState() };
  app.setLoginItemSettings({ openAtLogin: !!on });
  const st = loginState();
  return { ok: on ? st.enabled : !st.enabled, ...st };
});
ipcMain.handle('sys:openLoginItems', async () => {
  await shell.openExternal('x-apple.systempreferences:com.apple.LoginItems-Settings.extension');
  return true;
});

// ---------- 介面語言（主程序只有應用程式選單需要）----------
// 語言由 renderer 的 i18next 決定並持久化；主程序另外記一份在 lang.json，只是為了下次啟動時選單一開始就是對的語言
function readLang() {
  try { return normalizeLang(JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'lang.json'), 'utf8')).lang); } catch { return null; }
}
function applyLang(l) {
  const lang = normalizeLang(l);
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'lang.json'), JSON.stringify({ lang })); } catch {}
  Menu.setApplicationMenu(buildMenu(lang, () => { const w = BrowserWindow.getAllWindows()[0]; if (w) w.webContents.send('menu:settings'); }));
}
ipcMain.handle('app:setLang', (_e, l) => { applyLang(l); return { lang: normalizeLang(l) }; });

// ---------- 檔案對話框 ----------
ipcMain.handle('dialog:pickDir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('dialog:pickFile', async (_e, filters) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filters || undefined });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('dialog:saveFile', async (_e, defaultName) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName || 'output.tar' });
  return r.canceled ? null : r.filePath;
});

// ---------- 檢查 Apple Container 有沒有新版（只讀 GitHub 公開發佈資訊，不送出任何本機資料） ----------
ipcMain.handle('update:check', async () => {
  try {
    const res = await fetch('https://api.github.com/repos/apple/container/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'apple-container-gui' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
    const j = await res.json();
    return {
      ok: true,
      latest: String(j.tag_name || '').replace(/^v/, ''),
      url: j.html_url || '',
      published: j.published_at || '',
      body: String(j.body || '').slice(0, 6000),
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

// ---------- 開外部連結 ----------
ipcMain.handle('shell:open', async (_e, url) => {
  if (!/^https?:\/\//.test(String(url || ''))) return false;
  await shell.openExternal(url);
  return true;
});
