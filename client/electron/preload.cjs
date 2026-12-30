const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('motoPlanetDesktop', {
  getVersion: () => ipcRenderer.invoke('app:version'),
});
