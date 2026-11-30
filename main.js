// This file starts the app and opens the window.
const { app, BrowserWindow, session, desktopCapturer, ipcMain, screen, protocol, net, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false, // skips loading spell-check dictionaries, saves memory
      preload: path.join(__dirname, 'preload.js'),
    },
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


app.whenReady().then(() => {
  if (isSecondCopy) return;
  // Serves your background file. Only files in the wallpapers folder, nothing else.
  protocol.handle('fcbg', (req) => {
    const name = path.basename(decodeURIComponent(new URL(req.url).pathname));
    const file = path.join(wallDir(), name);
    if (!/^custom-([a-z0-9]{1,40}-)?\d+\.[a-z0-9]+$/.test(name) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString(), { headers: req.headers, bypassCustomProtocolHandlers: true });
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
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
