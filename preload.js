// preload.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  processDocument: (data) => ipcRenderer.invoke('process-document', data),
  selectFile: () => ipcRenderer.invoke('select-file'),
  fetchPdfFromUrl: (url) => ipcRenderer.invoke('fetch-pdf-from-url', url)
});