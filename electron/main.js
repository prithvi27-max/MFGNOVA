// MFGNOVA desktop wrapper (Windows).
// If APP_URL is set, the app opens your hosted copy, so every update you publish reaches all installed apps automatically.
// If APP_URL is empty it opens the bundled copy in /www (updates then need a new installer).
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');
const APP_URL = '';   // e.g. 'https://yourname.github.io/mfgnova/'

function create() {
  const win = new BrowserWindow({
    title: 'MFGNOVA', width: 1360, height: 880, minWidth: 380, minHeight: 600,
    autoHideMenuBar: true, backgroundColor: '#0B1F4D',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  if (APP_URL) win.loadURL(APP_URL); else win.loadFile(path.join(__dirname, '../www/index.html'));
}
const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.whenReady().then(create);
}
app.on('window-all-closed', () => { app.quit(); });
