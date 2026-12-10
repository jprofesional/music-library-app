// Renders build/icon.svg to build/icon.png (1024x1024, transparent) using Electron's Chromium.
// electron-builder derives the macOS .icns, Windows .ico and Linux icons from build/icon.png.
// Usage: npm run icon
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.dock?.hide();

app.whenReady().then(async () => {
  const svg = readFileSync('build/icon.svg', 'utf8');
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  writeFileSync('build/icon.png', image.toPNG());
  console.log('Wrote build/icon.png', image.getSize());
  app.quit();
});
