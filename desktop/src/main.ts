import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  net,
  protocol,
  session,
  shell,
} from 'electron';
import { pathToFileURL } from 'node:url';
import {
  APP_HOST,
  APP_ORIGIN,
  APP_PROTOCOL,
  CONTENT_SECURITY_POLICY,
  isSafeAppNavigationUrl,
  isSafeExternalUrl,
  resolveSafeWebAssetPath,
} from './security';
import { setupDesktopAutoUpdater } from './updater';

const WEB_DIST_DIR = path.resolve(__dirname, '../web-dist');
const ASSETS_DIR = path.resolve(__dirname, '../assets');
const ICON_PATH = fs.existsSync(path.join(ASSETS_DIR, 'icon.ico'))
  ? path.join(ASSETS_DIR, 'icon.ico')
  : path.join(ASSETS_DIR, 'icon.png');
const WINDOW_STATE_PATH = path.join(
  app.getPath('userData'),
  'window-state.json',
);

interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

const loadWindowBounds = (): WindowBounds => {
  try {
    if (fs.existsSync(WINDOW_STATE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(WINDOW_STATE_PATH, 'utf8'),
      ) as WindowBounds;
      if (parsed.width >= 900 && parsed.height >= 600) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt window state
  }
  return { width: 1280, height: 820 };
};

const saveWindowBounds = (win: BrowserWindow) => {
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? loadWindowBounds() : win.getBounds();
    fs.writeFileSync(
      WINDOW_STATE_PATH,
      JSON.stringify({ ...bounds, isMaximized }),
    );
  } catch {
    // ignore write failures
  }
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;

const createMainWindow = (
  updaterControls: ReturnType<typeof setupDesktopAutoUpdater>,
) => {
  const saved = loadWindowBounds();

  mainWindow = new BrowserWindow({
    title: 'TechStood',
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    icon: ICON_PATH,
    backgroundColor: '#0F172A',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  if (saved.isMaximized) {
    mainWindow.maximize();
  }

  // Global desktop anti-screenshot / anti-screen-recording protection across all screens
  mainWindow.setContentProtection(true);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', () => {
    if (mainWindow) {
      saveWindowBounds(mainWindow);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Restrict in-window navigation exclusively to trusted app://techstood origin
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isSafeAppNavigationUrl(targetUrl)) {
      event.preventDefault();
      if (isSafeExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  // Handle target=_blank / window.open strictly in default OS browser for trusted links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode) => {
    if (errorCode === -3) return; // Ignore benign aborted navigations
    const errorFile = path.join(ASSETS_DIR, 'error.html');
    void mainWindow?.loadFile(errorFile);
  });

  // Build native Windows Desktop Application Menu
  const menu = Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        {
          label: 'Reload App',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.webContents.reload(),
        },
        {
          label: 'Open Downloads Folder',
          click: () => void shell.openPath(app.getPath('downloads')),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit TechStood' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Desktop Updates',
          click: () => void updaterControls.checkNow(),
        },
        {
          label: `TechStood v${app.getVersion()}`,
          enabled: false,
        },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);

  if (!fs.existsSync(path.join(WEB_DIST_DIR, 'index.html'))) {
    void mainWindow.loadFile(path.join(ASSETS_DIR, 'error.html'));
    return;
  }

  void mainWindow.loadURL(`${APP_ORIGIN}/`);
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.techstood.desktop');

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Serve local packaged Expo web build over app://techstood/
    protocol.handle(APP_PROTOCOL, async (request) => {
      const reqUrl = new URL(request.url);
      if (reqUrl.hostname !== APP_HOST) {
        return new Response('Forbidden', { status: 403 });
      }

      const safePath = resolveSafeWebAssetPath(WEB_DIST_DIR, reqUrl.pathname);
      if (!safePath) {
        return new Response('Forbidden', { status: 403 });
      }

      const hasFileExtension = /\.[a-z0-9]+$/i.test(reqUrl.pathname);
      if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        return net.fetch(pathToFileURL(safePath).toString());
      }

      if (!hasFileExtension) {
        const indexHtml = path.join(WEB_DIST_DIR, 'index.html');
        if (fs.existsSync(indexHtml)) {
          return net.fetch(pathToFileURL(indexHtml).toString());
        }
      }

      return new Response('Not Found', { status: 404 });
    });

    // Enforce strict Content-Security-Policy on app://techstood responses
    session.defaultSession.webRequest.onHeadersReceived(
      { urls: [`${APP_ORIGIN}/*`] },
      (details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [CONTENT_SECURITY_POLICY],
          },
        });
      },
    );

    // Provide an HTTPS Referer for embedded YouTube Stealth lectures inside app://
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] },
      (details, callback) => {
        callback({
          requestHeaders: {
            ...details.requestHeaders,
            Referer: 'https://techstood.onrender.com/',
          },
        });
      },
    );

    // Grant Camera/Microphone/Display permissions strictly to trusted app://techstood origin
    const allowedMediaPermissions = new Set([
      'media',
      'audioCapture',
      'videoCapture',
      'display-capture',
      'fullscreen',
    ]);
    session.defaultSession.setPermissionCheckHandler(
      (_webContents, permission, requestingOrigin) => {
        if (!requestingOrigin.startsWith(APP_ORIGIN)) {
          return false;
        }
        return allowedMediaPermissions.has(permission);
      },
    );
    session.defaultSession.setPermissionRequestHandler(
      (webContents, permission, callback) => {
        const currentUrl = webContents.getURL();
        const trustedOrigin = currentUrl.startsWith(APP_ORIGIN);
        callback(trustedOrigin && allowedMediaPermissions.has(permission));
      },
    );

    const updaterControls = setupDesktopAutoUpdater(() => mainWindow);

    ipcMain.handle('desktop:get-app-info', () => ({
      isDesktop: true,
      platform: process.platform,
      arch: process.arch,
      version: app.getVersion(),
      appName: 'TechStood',
      isPackaged: app.isPackaged,
    }));

    ipcMain.handle('desktop:check-updates', () => updaterControls.checkNow());
    ipcMain.handle('desktop:install-update', () =>
      updaterControls.installDownloaded(),
    );

    ipcMain.handle(
      'desktop:set-content-protection',
      (_event, enabled: boolean) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setContentProtection(Boolean(enabled));
        }
      },
    );

    ipcMain.handle(
      'desktop:save-and-open-pdf',
      async (
        _event,
        payload: { url: string; suggestedName?: string },
      ): Promise<{ savedPath: string; canceled?: boolean }> => {
        if (!payload?.url || !isSafeExternalUrl(payload.url)) {
          throw new Error('Untrusted PDF download URL rejected.');
        }

        const safeFileName = (payload.suggestedName || 'TechStood-Notes')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .replace(/(\.pdf)?$/i, '.pdf');

        if (!mainWindow || mainWindow.isDestroyed()) {
          throw new Error('Desktop window is unavailable.');
        }

        const defaultPath = path.join(app.getPath('downloads'), safeFileName);
        const dialogResult = await dialog.showSaveDialog(mainWindow, {
          title: 'Save TechStood Study PDF',
          defaultPath,
          filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
        });

        if (dialogResult.canceled || !dialogResult.filePath) {
          return { savedPath: '', canceled: true };
        }

        const targetPath = dialogResult.filePath;
        const response = await net.fetch(payload.url);
        if (!response.ok) {
          throw new Error(`Failed to download PDF (HTTP ${response.status})`);
        }
        const arrayBuf = await response.arrayBuffer();
        fs.writeFileSync(targetPath, Buffer.from(arrayBuf));
        await shell.openPath(targetPath);

        return { savedPath: targetPath };
      },
    );

    createMainWindow(updaterControls);

    // Non-blocking startup update check after initial window display
    setTimeout(() => {
      void updaterControls.checkNow();
    }, 3500);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
