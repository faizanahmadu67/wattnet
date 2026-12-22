'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monitor', {
  read: () => ipcRenderer.invoke('read'),
  setRate: (rate) => ipcRenderer.invoke('rate', rate),
});
