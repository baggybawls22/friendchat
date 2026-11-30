// Gives the app window a small, safe bridge to the screen picker in main.js.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenPicker', {
  // Returns the screens and windows you can share, with thumbnails.
  list: () => ipcRenderer.invoke('screen:list'),
  // Remembers which one you picked for the next share.
  choose: (id) => ipcRenderer.invoke('screen:choose', id),
});

contextBridge.exposeInMainWorld('wallpaper', {
  // Opens a file picker and copies your picture, GIF or video into the app's folder.
  pick: () => ipcRenderer.invoke('wallpaper:pick'),
  // Deletes your custom background file.
  clear: () => ipcRenderer.invoke('wallpaper:clear'),
});
