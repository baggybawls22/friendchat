// This file starts the app and opens the window.
const { app, BrowserWindow, session, desktopCapturer, ipcMain, screen, protocol, net, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');

// Your own background picture or video is copied here and shown through fcbg://.
// "stream" lets videos loop and seek smoothly.
protocol.registerSchemesAsPrivileged([
  { scheme: 'fcbg', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// Let the ringtone and call audio play without a click first.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// "npm run start2" opens a second copy with its own login,
// so you can test with two accounts on one PC.
const profileArg = process.argv.find((a) => a.startsWith('--profile='));
if (profileArg) {
  const name = profileArg.split('=')[1];
  app.setPath('userData', app.getPath('userData') + '-' + name);
}

let mainWindow = null;

// Windows uses this to group the app's windows and notifications.
app.setAppUserModelId('com.friendchat.app');

// Only one copy of FriendChat at a time (except the testing second window).
let isSecondCopy = false;
if (!profileArg) {
  if (!app.requestSingleInstanceLock()) {
    isSecondCopy = true;
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });
  }
}

const TITLE_BAR_HEIGHT = 34;
const HEX = /^#[0-9a-f]{6}$/i;
// The window asks to recolor the minimize, maximize and close buttons to match its bar.
ipcMain.handle('titlebar:set', (e, color, symbolColor) => {
  if (!mainWindow || mainWindow.isDestroyed() || !HEX.test(color) || !HEX.test(symbolColor)) return false;
  try { mainWindow.setTitleBarOverlay({ color, symbolColor, height: TITLE_BAR_HEIGHT }); } catch { return false; }
  return true;
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#15131f',
    icon: path.join(__dirname, 'icon.png'),
    title: 'FriendChat',
    autoHideMenuBar: true,
    // The app draws its own top bar in the theme's colors. Windows still draws the
    // real minimize, maximize and close buttons on top, in colors the app picks.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1b1928', symbolColor: '#ece9f6', height: TITLE_BAR_HEIGHT },
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false, // skips loading spell-check dictionaries, saves memory
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  // Credit links (to Pixabay pages) open in your normal browser. Nothing else opens.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/pixabay\.com\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.loadFile('index.html');
}

// ---------- Screen sharing ----------
let lastSources = [];
let chosenSource = null;

// The app asks for the list of screens and windows to show in its picker.
ipcMain.handle('screen:list', async () => {
  lastSources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 400, height: 225 },
  });
  const displays = screen.getAllDisplays();
  return lastSources
    .filter((s) => !s.name.startsWith('FriendChat'))
    .map((s) => {
      const d = displays.find((x) => String(x.id) === String(s.display_id));
      return {
        id: s.id,
        name: s.name,
        isScreen: s.id.startsWith('screen:'),
        thumb: s.thumbnail.toDataURL(),
        // Real pixel size of the monitor, so the app knows if 4K is possible.
        width: d ? Math.round(d.size.width * d.scaleFactor) : null,
        height: d ? Math.round(d.size.height * d.scaleFactor) : null,
      };
    });
});

ipcMain.handle('screen:choose', (e, id) => {
  chosenSource = lastSources.find((s) => s.id === id) || null;
  return !!chosenSource;
});

// ---------- Your own background ----------
const WALL_TYPES = { png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', mp4: 'video', webm: 'video' };
const WALL_MAX = 500 * 1024 * 1024; // 500 MB
const WALL_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };
const wallDir = () => path.join(app.getPath('userData'), 'wallpapers');

// "slot" is 'app' for the app background, or a chat's id for that chat's own background.
const cleanSlot = (slot) => (/^[a-z0-9]{1,40}$/.test(String(slot)) ? String(slot) : 'app');
const slotFiles = (dir, slot) => fs.existsSync(dir)
  ? fs.readdirSync(dir).filter((f) => f.startsWith(`custom-${slot}-`) || (slot === 'app' && /^custom-\d+\./.test(f)))
  : [];

ipcMain.handle('wallpaper:pick', async (e, rawSlot) => {
  const slot = cleanSlot(rawSlot);
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Pick a background',
    properties: ['openFile'],
    filters: [
      { name: 'Pictures, GIFs and videos', extensions: Object.keys(WALL_TYPES) },
    ],
  });
  if (res.canceled || !res.filePaths[0]) return { canceled: true };
  const src = res.filePaths[0];
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!WALL_TYPES[ext]) return { error: 'That file type is not supported. Use a PNG, JPG, WebP, GIF, MP4 or WebM.' };
  const size = fs.statSync(src).size;
  if (size > WALL_MAX) return { error: 'That file is over 500 MB. Pick a smaller one.' };
  const dir = wallDir();
  fs.mkdirSync(dir, { recursive: true });
  // Keep only one file per background, so old ones don't pile up.
  for (const f of slotFiles(dir, slot)) fs.rmSync(path.join(dir, f), { force: true });
  const name = `custom-${slot}-${Date.now()}.${ext}`;
  await fs.promises.copyFile(src, path.join(dir, name));
  return { url: `fcbg://wall/${name}`, kind: WALL_TYPES[ext], name: path.basename(src) };
});

ipcMain.handle('wallpaper:clear', (e, rawSlot) => {
  const slot = cleanSlot(rawSlot);
  for (const f of slotFiles(wallDir(), slot)) fs.rmSync(path.join(wallDir(), f), { force: true });
  return true;
});


// ---------- Live wallpapers from Pixabay ----------
// Downloads go into the same wallpapers folder, named lib-<id>-<hd|uhd>.mp4.
const libName = (id, quality) => `lib-${Number(id)}-${quality === 'uhd' ? 'uhd' : 'hd'}.mp4`;
const LIB_RE = /^lib-\d+-(hd|uhd)\.mp4$/;
const downloads = new Map(); // name -> AbortController

function allowedVideoUrl(u) {
  try {
    const url = new URL(u);
    if (url.protocol === 'https:' && url.hostname === 'cdn.pixabay.com') return true;
    // Only when running from source (for testing), a local test server is allowed too.
    return !app.isPackaged && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  } catch { return false; }
}

ipcMain.handle('wallpaper:download', async (e, { id, quality, url }) => {
  if (!allowedVideoUrl(url)) return { error: 'That download link is not allowed.' };
  const name = libName(id, quality);
  const dir = wallDir();
  fs.mkdirSync(dir, { recursive: true });
  const final = path.join(dir, name);
  if (fs.existsSync(final)) return { url: `fcbg://wall/${name}`, name, bytes: fs.statSync(final).size };
  const part = final + '.part';
  const ctrl = new AbortController();
  downloads.set(name, ctrl);
  try {
    const res = await net.fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('Download failed (' + res.status + ')');
    const total = Number(res.headers.get('content-length')) || 0;
    if (total > 1024 * 1024 * 1024) throw new Error('That file is over 1 GB.');
    const out = fs.createWriteStream(part);
    const reader = res.body.getReader();
    let got = 0, lastSent = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      if (Date.now() - lastSent > 150) { lastSent = Date.now(); e.sender.send('wallpaper:progress', { name, got, total }); }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    fs.renameSync(part, final);
    e.sender.send('wallpaper:progress', { name, got, total: got, done: true });
    return { url: `fcbg://wall/${name}`, name, bytes: got };
  } catch (err) {
    fs.rmSync(part, { force: true });
    return ctrl.signal.aborted ? { canceled: true } : { error: err.message || 'Download failed.' };
  } finally {
    downloads.delete(name);
  }
});

ipcMain.handle('wallpaper:cancel', (e, { id, quality }) => {
  const c = downloads.get(libName(id, quality));
  if (c) c.abort();
  return true;
});

ipcMain.handle('wallpaper:library', () => {
  const dir = wallDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => LIB_RE.test(f))
    .map((f) => ({ name: f, url: `fcbg://wall/${f}`, bytes: fs.statSync(path.join(dir, f)).size }));
});

ipcMain.handle('wallpaper:delete', (e, name) => {
  if (!LIB_RE.test(String(name))) return false;
  fs.rmSync(path.join(wallDir(), name), { force: true });
  return true;
});

// ---------- Updates ----------
// Right when FriendChat opens it checks GitHub for a newer version. If there is
// one, the window shows an "Updating" screen, downloads it, installs it quietly
// and reopens on the new version. If there isn't (or you're offline), the app
// just opens. Updates found later, while you're using the app, download in the
// background and show a "ready" box instead, so nothing interrupts a chat or call.
let updater = null;
let updateReady = null;
let launchPhase = true;     // still opening: install updates right away
let updateState = null;     // { phase: 'downloading' | 'installing' | 'failed', version, percent }
const sendUpdate = (channel, value) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, value);
};
const setUpdateState = (st) => { updateState = st; sendUpdate('update:state', st); };

function startUpdates() {
  // Only the installed app updates itself. FC_UPDATE_TEST points a copy that's
  // being developed at a test server, so the update screen can be tried out.
  const testFeed = !app.isPackaged && process.env.FC_UPDATE_TEST;
  if (!app.isPackaged && !testFeed) return;
  try {
    const lib = require('./updater-lib.js');
    updater = testFeed ? new lib.NsisUpdater({ provider: 'generic', url: testFeed }) : lib.autoUpdater;
    if (testFeed) updater.forceDevUpdateConfig = true;
  } catch (e) { console.error(e); return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;

  updater.on('update-available', (info) => {
    if (launchPhase) setUpdateState({ phase: 'downloading', version: info.version, percent: 0 });
  });
  updater.on('update-not-available', () => { launchPhase = false; });
  updater.on('download-progress', (p) => {
    if (updateState && updateState.phase === 'downloading') setUpdateState({ ...updateState, percent: Math.floor(p.percent || 0) });
  });
  updater.on('update-downloaded', (info) => {
    updateReady = info.version;
    if (launchPhase) {
      setUpdateState({ phase: 'installing', version: info.version });
      setTimeout(() => updater.quitAndInstall(true, true), 900);   // quiet install, then open again
    } else {
      sendUpdate('update:ready', updateReady);
    }
  });
  updater.on('error', (e) => {
    console.error('Update failed:', e && e.message);
    if (launchPhase && updateState) setUpdateState({ phase: 'failed', version: updateState.version });
    launchPhase = false;
  });

  const check = () => updater.checkForUpdates().catch(() => { launchPhase = false; });
  check();
  // If GitHub doesn't answer quickly, open normally and let it finish in the background.
  setTimeout(() => { if (launchPhase && !updateState) launchPhase = false; }, 10000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

ipcMain.handle('app:version', () => app.getVersion());
// The window asks once it has loaded, in case something happened before that.
ipcMain.handle('update:status', () => ({ ready: updateReady, state: updateState }));
ipcMain.handle('update:install', () => {
  if (!updater || !updateReady) return false;
  setImmediate(() => updater.quitAndInstall(true, true)); // quiet install, then open FriendChat again
  return true;
});
// "Skip for now": keep downloading in the background, install when the app closes.
ipcMain.handle('update:skip', () => {
  launchPhase = false;
  updateState = null;
  if (updateReady) sendUpdate('update:ready', updateReady);
  return true;
});

app.whenReady().then(() => {
  if (isSecondCopy) return;
  // Serves your background file. Only files in the wallpapers folder, nothing else.
  protocol.handle('fcbg', (req) => {
    const name = path.basename(decodeURIComponent(new URL(req.url).pathname));
    const file = path.join(wallDir(), name);
    if (!(/^custom-([a-z0-9]{1,40}-)?\d+\.[a-z0-9]+$/.test(name) || LIB_RE.test(name)) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    // Answer "give me bytes X to Y" requests, so videos can jump around and loop
    // smoothly without reading the whole file again.
    const size = fs.statSync(file).size;
    const type = WALL_MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : size - Number(m[2]);
      let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      start = Math.max(0, start);
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
        status: 206,
        headers: {
          'Content-Type': type,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
        },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), {
      headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
    });
  });

  // Only allow the microphone, screen capture and reading font names
  // (for Appearance > Font). Every other permission is refused.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(permission === 'media' || permission === 'display-capture' || permission === 'local-fonts');
  });

  // When the app starts a screen share, hand it the screen or window you picked.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const source = chosenSource;
    chosenSource = null;
    if (source) callback({ video: source });
    else callback({});
  });

  createWindow();
  startUpdates();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
