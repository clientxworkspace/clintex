const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  dbRun: (sql, params) => ipcRenderer.invoke('db-run', sql, params),
  dbGet: (sql, params) => ipcRenderer.invoke('db-get', sql, params),
  dbAll: (sql, params) => ipcRenderer.invoke('db-all', sql, params),
  getDbPath: () => ipcRenderer.invoke('get-db-path'),
  saveBackupFile: (opts) => ipcRenderer.invoke('save-backup-file', opts),
  openBackupFile: () => ipcRenderer.invoke('open-backup-file'),
  encryptBackup: (opts) => ipcRenderer.invoke('encrypt-backup', opts),
  decryptBackup: (opts) => ipcRenderer.invoke('decrypt-backup', opts)
});
