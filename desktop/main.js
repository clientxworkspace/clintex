const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const database = require('./database');

let autoUpdater = null;
try {
  autoUpdater = require('electron-updater').autoUpdater;
} catch (err) {
  console.warn('electron-updater not available:', err.message);
}

let mainWindow;

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', payload);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater || !app.isPackaged) {
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      status: 'available',
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : ''
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ status: 'not-available', version: app.getVersion() });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdateStatus({
      status: 'downloading',
      percent: Math.round(progress.percent || 0)
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({
      status: 'downloaded',
      version: info.version
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdateStatus({
      status: 'error',
      message: err?.message || 'Update check failed'
    });
  });
}

function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(String(secret), salt, 100000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

function verifySecret(secret, salt, expectedHash) {
  const hash = crypto.pbkdf2Sync(String(secret), salt, 100000, 32, 'sha256').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function encryptText(plainText, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return JSON.stringify({
    format: 'clientx-encrypted-backup',
    version: 1,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    payload: encrypted.toString('base64')
  }, null, 2);
}

function decryptText(serialized, password) {
  const parsed = JSON.parse(serialized);
  if (parsed.format !== 'clientx-encrypted-backup') {
    throw new Error('Not a valid encrypted ClientX backup.');
  }
  const salt = Buffer.from(parsed.salt, 'base64');
  const iv = Buffer.from(parsed.iv, 'base64');
  const authTag = Buffer.from(parsed.authTag, 'base64');
  const payload = Buffer.from(parsed.payload, 'base64');
  const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(payload), decipher.final()]);
  return decrypted.toString('utf8');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 750,
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'src/assets/appicon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:4200');
    mainWindow.webContents.openDevTools();
  } else {
    const browserPath = path.join(__dirname, 'dist/clientx/browser/index.html');
    if (fs.existsSync(browserPath)) {
      mainWindow.loadFile(browserPath);
    } else {
      mainWindow.loadFile(path.join(__dirname, 'dist/clientx/index.html'));
    }
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (autoUpdater && app.isPackaged) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, 3000);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  const userDataPath = app.getPath('userData');
  database.initDatabase(userDataPath);
  setupAutoUpdater();

  ipcMain.handle('db-run', async (event, sql, params) => {
    try {
      return await database.run(sql, params);
    } catch (error) {
      console.error('IPC DB Run Error:', error);
      throw error;
    }
  });

  ipcMain.handle('db-get', async (event, sql, params) => {
    try {
      return await database.get(sql, params);
    } catch (error) {
      console.error('IPC DB Get Error:', error);
      throw error;
    }
  });

  ipcMain.handle('db-all', async (event, sql, params) => {
    try {
      return await database.all(sql, params);
    } catch (error) {
      console.error('IPC DB All Error:', error);
      throw error;
    }
  });

  ipcMain.handle('get-db-path', () => database.getDbPath());
  ipcMain.handle('get-app-version', () => app.getVersion());

  ipcMain.handle('hash-secret', async (event, secret) => hashSecret(secret));
  ipcMain.handle('verify-secret', async (event, { secret, salt, hash }) => verifySecret(secret, salt, hash));

  ipcMain.handle('check-for-updates', async () => {
    if (!autoUpdater || !app.isPackaged) {
      return { supported: false, version: app.getVersion(), reason: 'Auto-update runs in installed builds.' };
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      return { supported: true, version: result?.updateInfo?.version || app.getVersion() };
    } catch (err) {
      return { supported: true, error: err?.message || 'Unable to check updates' };
    }
  });

  ipcMain.handle('download-update', async () => {
    if (autoUpdater && app.isPackaged) {
      await autoUpdater.downloadUpdate();
    }
    return true;
  });

  ipcMain.handle('install-update', () => {
    if (autoUpdater && app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  });

  ipcMain.handle('save-backup-file', async (event, { defaultName, content, filters }) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export ClientX Backup',
      defaultPath: defaultName,
      filters: filters || [{ name: 'All Files', extensions: ['*'] }]
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    fs.writeFileSync(result.filePath, content, 'utf8');
    return { canceled: false, filePath: result.filePath };
  });

  ipcMain.handle('open-backup-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import ClientX Backup',
      properties: ['openFile'],
      filters: [
        { name: 'ClientX Backups', extensions: ['json', 'csv', 'cxbackup'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true };
    }
    const filePath = result.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    return { canceled: false, filePath, content };
  });

  ipcMain.handle('encrypt-backup', async (event, { plainText, password }) => {
    return encryptText(plainText, password);
  });

  ipcMain.handle('decrypt-backup', async (event, { cipherText, password }) => {
    return decryptText(cipherText, password);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
