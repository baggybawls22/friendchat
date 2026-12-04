// Gives the app window a small, safe bridge to the screen picker in main.js.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('screenPicker', {
  // Returns the screens and windows you can share, with thumbnails.
  list: () => ipcRenderer.invoke('screen:list'),
  // Remembers which one you picked for the next share.
  choose: (id) => ipcRenderer.invoke('screen:choose', id),
});

contextBridge.exposeInMainWorld('wallpaper', {
  // Opens a file picker and copies your picture, GIF or video into the app's folder.
  pick: (slot) => ipcRenderer.invoke('wallpaper:pick', slot || 'app'),
  // Deletes your custom background file.
  clear: (slot) => ipcRenderer.invoke('wallpaper:clear', slot || 'app'),
  // Live wallpapers from Pixabay
  download: (id, quality, url) => ipcRenderer.invoke('wallpaper:download', { id, quality, url }),
  cancel: (id, quality) => ipcRenderer.invoke('wallpaper:cancel', { id, quality }),
  library: () => ipcRenderer.invoke('wallpaper:library'),
  remove: (name) => ipcRenderer.invoke('wallpaper:delete', name),
  onProgress: (fn) => ipcRenderer.on('wallpaper:progress', (e, p) => fn(p)),
});

contextBridge.exposeInMainWorld('appMemory', {
  // Lets go of cached pictures and fonts that are no longer on screen.
  trim: () => webFrame.clearCache(),
});

contextBridge.exposeInMainWorld('appUpdate', {
  version: () => ipcRenderer.invoke('app:version'),
  // Tells the window when a new version has downloaded and is ready to install.
  onReady: (fn) => {
    ipcRenderer.on('update:ready', (e, v) => fn(v));
    ipcRenderer.invoke('update:status').then((s) => { if (s && s.ready && !s.state) fn(s.ready); });
  },
  // Updating while the app opens: downloading, installing, or failed
  onState: (fn) => {
    ipcRenderer.on('update:state', (e, st) => fn(st));
    ipcRenderer.invoke('update:status').then((s) => { if (s && s.state) fn(s.state); });
  },
  install: () => ipcRenderer.invoke('update:install'),
  skip: () => ipcRenderer.invoke('update:skip'),
});

contextBridge.exposeInMainWorld('titleBar', {
  height: 34,
  // Recolors the window's minimize, maximize and close buttons.
  set: (color, symbolColor) => ipcRenderer.invoke('titlebar:set', color, symbolColor),
});
