'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monitor', {
  read: () => ipcRenderer.invoke('read'),
  setRate: (rate) => ipcRenderer.invoke('rate', rate),
  checkUpdate: () => ipcRenderer.invoke('update-check'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  setUpdateSetting: (name, value) => ipcRenderer.invoke('update-setting', name, value),
});
