const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  dbRun: (sql, params) => ipcRenderer.invoke('db-run', sql, params),
  dbGet: (sql, params) => ipcRenderer.invoke('db-get', sql, params),
  dbAll: (sql, params) => ipcRenderer.invoke('db-all', sql, params),
  getDbPath: () => ipcRenderer.invoke('get-db-path'),
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  hashSecret: (secret) => ipcRenderer.invoke('hash-secret', secret),
  verifySecret: (opts) => ipcRenderer.invoke('verify-secret', opts),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  saveBackupFile: (opts) => ipcRenderer.invoke('save-backup-file', opts),
  openBackupFile: () => ipcRenderer.invoke('open-backup-file'),
  encryptBackup: (opts) => ipcRenderer.invoke('encrypt-backup', opts),
  decryptBackup: (opts) => ipcRenderer.invoke('decrypt-backup', opts)
});
