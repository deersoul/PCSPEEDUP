const { contextBridge, ipcRenderer } = require("electron");
const methods = [
  "overview",
  "diagnose",
  "ram-info",
  "ram-clean",
  "temp-scan",
  "temp-clean",
  "app-list",
  "app-close",
  "focus-start",
  "focus-stop",
  "startup",
  "startup-change",
  "worksets",
  "dev-list",
  "workset-save",
  "workset-delete",
  "workset-close",
];
const api = {};
for (const method of methods)
  api[method] = (...args) => ipcRenderer.invoke(method, ...args);
api.onSample = (fn) => ipcRenderer.on("sample", (_event, row) => fn(row));
api.onFocusEnded = (fn) =>
  ipcRenderer.on("focus-ended", (_event, row) => fn(row));
contextBridge.exposeInMainWorld("gym", api);
