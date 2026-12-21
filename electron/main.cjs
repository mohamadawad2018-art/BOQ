const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

function resolveAppIcon() {
  const winIco = path.join(__dirname, '../build/icon.ico');
  const pngIcon = path.join(__dirname, '../dist/logo.png');
  if (process.platform === 'win32' && fs.existsSync(winIco)) {
    return winIco;
  }
  if (fs.existsSync(pngIcon)) {
    return pngIcon;
  }
  return undefined;
}

function createWindow() {
  const icon = resolveAppIcon();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'BOQ',
    backgroundColor: '#0B1622',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  win.loadFile(path.join(__dirname, '../dist/index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
