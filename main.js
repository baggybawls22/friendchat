// This file starts the app and opens the window.
const { app, BrowserWindow, session, desktopCapturer, ipcMain, screen } = require('electron');
const path = require('path');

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

app.whenReady().then(() => {
  if (isSecondCopy) return;
  // Only allow the microphone and screen capture. Every other permission is refused.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(permission === 'media' || permission === 'display-capture');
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
