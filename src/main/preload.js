'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hr', {
  call: (name, ...args) => ipcRenderer.invoke('hr:call', name, args),
  pickImport: () => ipcRenderer.invoke('hr:pick-import'),
  pickRestore: pw => ipcRenderer.invoke('hr:pick-restore', pw),
  pickWajbas: () => ipcRenderer.invoke('hr:pick-wajbas'),
  exportForm: (kind, q) => ipcRenderer.invoke('hr:export-form', kind, q),
  exportEval: (kind, q) => ipcRenderer.invoke('hr:export-eval', kind, q),
  confirmLeave: () => window.confirm('توجد تغييرات غير محفوظة. المتابعة دون حفظ؟'),
  pickPhoto: id => ipcRenderer.invoke('hr:pick-photo', id),
  exportEmployee: (id, options) => ipcRenderer.invoke('hr:export-employee', id, options),
  preview: (kind, a, b, c) => ipcRenderer.invoke('hr:preview', kind, a, b, c),
  closePreview: () => ipcRenderer.invoke('hr:preview-close'),
  exportAudit: query => ipcRenderer.invoke('hr:export-audit', query),
  exportReport: (kind, month, options) => ipcRenderer.invoke('hr:export-report', kind, month, options),
  pickAttachment: id => ipcRenderer.invoke('hr:pick-attachment', id),
  saveAttachment: id => ipcRenderer.invoke('hr:save-attachment', id),
  pickBackupDir: () => ipcRenderer.invoke('hr:pick-backup-dir'),
  zoom: step => ipcRenderer.invoke('hr:zoom', step),
  onZoom: fn => { ipcRenderer.removeAllListeners('hr:zoomed'); ipcRenderer.on('hr:zoomed', (_e, v) => fn(v)); },
  exportJson: () => ipcRenderer.invoke('hr:export-json'),
  openWhatsApp: (num, text) => ipcRenderer.invoke('hr:open-whatsapp', num, text)
});
