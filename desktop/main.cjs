const { app, BrowserWindow, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

let mainWindow;
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#0a0d0c",
    title: "TeleCloud",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  let remoteUrl = process.env.TELECLOUD_URL || "";
  try {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, "app-config.json"), "utf8"));
    remoteUrl = remoteUrl || config.url || "";
  } catch { /* local fallback */ }
  if (remoteUrl) mainWindow.loadURL(remoteUrl);
  else mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
