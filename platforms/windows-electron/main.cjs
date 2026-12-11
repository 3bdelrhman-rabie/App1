const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const pendingSessions = new Map();
const ALLOWED_GOOGLE_AUTH_PREFIX = 'https://accounts.google.com/o/oauth2/v2/auth';
const PREFERRED_APP_PORT = Number(process.env.REPAIR_SHOP_PORT || 47832);
const MAX_PORT_BIND_RETRIES = 5;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

let appServer = null;
let appOriginUrl = null;
let mainWindow = null;

function resolveDistDir() {
  const packagedDist = path.join(__dirname, 'dist');
  if (fs.existsSync(path.join(packagedDist, 'index.html'))) {
    return packagedDist;
  }
  return path.resolve(__dirname, '../../dist');
}

function startLocalAppServer(distDir) {
  if (appOriginUrl) return Promise.resolve(appOriginUrl);

  const tryListen = (port, attempt = 0) =>
    new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        try {
          const urlObj = new URL(req.url || '/', 'http://localhost');
          let relPath = decodeURIComponent(urlObj.pathname);
          if (relPath === '/' || !relPath) relPath = '/index.html';

          const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
          let filePath = path.join(distDir, safeRel);
          if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(distDir, 'index.html');
          }

          const ext = path.extname(filePath).toLowerCase();
          const mime = MIME_TYPES[ext] || 'application/octet-stream';
          res.writeHead(200, {
            'Content-Type': mime,
            'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
          });
          fs.createReadStream(filePath).pipe(res);
        } catch {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal server error');
        }
      });

      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE') {
          if (attempt < MAX_PORT_BIND_RETRIES) {
            setTimeout(() => {
              resolve(tryListen(port, attempt + 1));
            }, 300);
            return;
          }
          if (process.env.REPAIR_SHOP_ALLOW_PORT_FALLBACK === '1' && port !== 0) {
            resolve(tryListen(0, MAX_PORT_BIND_RETRIES));
            return;
          }
          dialog.showErrorBox(
            'المنفذ المحلي قيد الاستخدام',
            `تعذر تشغيل التطبيق على المنفذ الثابت (${PREFERRED_APP_PORT}) لأن تطبيقاً آخر يشغله حالياً.\nلحماية بياناتك المحلية وعدم فتح مخزن بيانات فارغ على منفذ مختلف، يرجى إغلاق النسخة السابقة أو البرنامج الذي يستخدم المنفذ ${PREFERRED_APP_PORT} ثم إعادة المحاولة.`
          );
          app.quit();
        }
        reject(err);
      });

      server.listen(port, 'localhost', () => {
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        appServer = server;
        appOriginUrl = `http://localhost:${boundPort}`;
        resolve(appOriginUrl);
      });
    });

  return tryListen(PREFERRED_APP_PORT, 0);
}

async function createWindow() {
  const iconPngPath = path.join(__dirname, 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    autoHideMenuBar: true,
    ...(fs.existsSync(iconPngPath) ? { icon: iconPngPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(accounts\.google\.com|[\w-]+\.firebaseapp\.com)\//i.test(url)) {
      return { action: 'allow' };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.REPAIR_SHOP_DEV_URL;
  if (devUrl && /^https?:\/\/localhost(:\d+)?/i.test(devUrl)) {
    await win.loadURL(devUrl);
  } else {
    const distDir = resolveDistDir();
    const localUrl = await startLocalAppServer(distDir);
    await win.loadURL(localUrl);
  }
}

ipcMain.handle('oauth:prepare-loopback', async () => {
  const sessionId = crypto.randomUUID();

  return await new Promise((resolve, reject) => {
    let settled = false;
    let resolveWaiter = null;
    let waiterTimer = null;

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/oauth/callback') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }

        const code = reqUrl.searchParams.get('code') || undefined;
        const state = reqUrl.searchParams.get('state') || undefined;
        const error = reqUrl.searchParams.get('error') || undefined;
        const errorDescription = reqUrl.searchParams.get('error_description') || undefined;

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>تسجيل الدخول</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px;background:#f8fafc;color:#0f172a">
  <h2>${error ? 'تعذر إتمام تسجيل الدخول' : 'تم تسجيل الدخول بنجاح'}</h2>
  <p>${error ? 'يمكنك إغلاق هذه الصفحة والعودة للتطبيق للمحاولة مجدداً.' : 'يمكنك إغلاق هذه الصفحة والعودة لتطبيق مركز الصيانة.'}</p>
  <script>setTimeout(() => window.close(), 1200);</script>
</body>
</html>`);

        if (waiterTimer) clearTimeout(waiterTimer);
        pendingSessions.delete(sessionId);
        server.close();
        if (resolveWaiter) {
          resolveWaiter({ code, state, error, errorDescription });
        }
      } catch (err) {
        res.writeHead(500);
        res.end('Error');
        if (waiterTimer) clearTimeout(waiterTimer);
        pendingSessions.delete(sessionId);
        server.close();
        if (resolveWaiter) {
          resolveWaiter({ error: err instanceof Error ? err.message : 'Loopback error' });
        }
      }
    });

    server.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    server.listen(0, '127.0.0.1', () => {
      settled = true;
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;

      pendingSessions.set(sessionId, {
        server,
        setWaiter(fn) {
          resolveWaiter = fn;
          waiterTimer = setTimeout(() => {
            pendingSessions.delete(sessionId);
            server.close();
            fn({ error: 'OAuth loopback callback timed out (3 minutes)' });
          }, 180000);
        },
      });

      resolve({ sessionId, redirectUri });
    });
  });
});

ipcMain.handle('oauth:open-and-wait', async (_event, payload) => {
  const sessionId = String(payload?.sessionId || '');
  const authUrl = String(payload?.authUrl || '');
  const session = pendingSessions.get(sessionId);
  if (!session) {
    throw new Error('OAuth loopback session not found or expired');
  }
  if (!authUrl.startsWith(ALLOWED_GOOGLE_AUTH_PREFIX)) {
    pendingSessions.delete(sessionId);
    session.server.close();
    throw new Error('Blocked non-Google OAuth authorization URL');
  }

  const callbackPromise = new Promise((resolve) => {
    session.setWaiter(resolve);
  });

  await shell.openExternal(authUrl);
  return await callbackPromise;
});

ipcMain.handle('oauth:exchange-token', async (_event, payload) => {
  const body = new URLSearchParams();
  body.set('client_id', String(payload?.clientId || ''));
  body.set('code', String(payload?.code || ''));
  body.set('code_verifier', String(payload?.codeVerifier || ''));
  body.set('redirect_uri', String(payload?.redirectUri || ''));
  body.set('grant_type', 'authorization_code');
  if (process.env.GOOGLE_DESKTOP_CLIENT_SECRET) {
    body.set('client_secret', process.env.GOOGLE_DESKTOP_CLIENT_SECRET);
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return await res.json();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createWindow().catch(() => {
      app.quit();
    });
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow().catch(() => {
          app.quit();
        });
      }
    });
  });
}

app.on('window-all-closed', () => {
  for (const [, session] of pendingSessions) {
    try {
      session.server.close();
    } catch {
      // Ignore cleanup failure
    }
  }
  pendingSessions.clear();
  if (appServer) {
    try {
      appServer.close();
    } catch {
      // Ignore server close error
    }
    appServer = null;
    appOriginUrl = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
