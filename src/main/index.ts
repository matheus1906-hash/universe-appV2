import crypto from 'node:crypto';
import { appendFileSync, createReadStream, mkdirSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import AdmZip from 'adm-zip';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron';
import { extractExtension, mimeForExtension } from '@shared/handoff';
import { IPC_CHANNELS } from '@shared/ipc';
import type { Artifact, BatchRequest, UserPreferences } from '@shared/types';
import { EngineManager } from './engine-manager';
import { JobRunner } from './job-runner';
import { OfflineLicenseManager } from './license';
import { sanitizeFilename } from './security';
import { LocalStorageManager } from './storage';
import type { ToolExecutor } from './job-runner';

/**
 * Registra qualquer erro fatal do processo principal em um arquivo e mostra uma mensagem,
 * em vez de o app simplesmente não abrir (principalmente no build portable do Windows).
 */
function reportFatal(where: string, err: unknown): void {
  const detail = err instanceof Error ? `${err.message}\n\n${err.stack ?? ''}` : String(err);
  let logPath = '';
  try {
    logPath = path.join(app.getPath('userData'), 'universe-erro.log');
    mkdirSync(path.dirname(logPath), { recursive: true });
    appendFileSync(
      logPath,
      `[${new Date().toISOString()}] ${where}\n${detail}\n\n`,
      'utf8',
    );
  } catch {
    // sem log em disco; a mensagem abaixo ainda aparece
  }
  dialog.showErrorBox(
    'Universe — erro',
    `${where}\n\n${detail.slice(0, 1500)}${logPath ? `\n\nLog salvo em:\n${logPath}` : ''}`,
  );
}

process.on('uncaughtException', (err) => reportFatal('Erro inesperado no processo principal', err));
process.on('unhandledRejection', (err) => reportFatal('Erro inesperado (promise)', err));

// Ferramentas (sharp, PDF, IA…) são carregadas depois da janela, para que uma falha de módulo
// nativo não impeça o app de abrir.
let toolsModule: Promise<typeof import('./tools/registry')> | undefined;
const loadTools = () => (toolsModule ??= import('./tools/registry'));
const loadMedia = () => import('./tools/media');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'universe-media',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
const mediaPreviewRegistry = new Map<string, string>();
let fallbackDragIcon: Electron.NativeImage | null = null;

function getFallbackDragIcon(): Electron.NativeImage {
  if (fallbackDragIcon) return fallbackDragIcon;
  // Generate a crisp 48x48 BGRA rounded-pill solar orb badge (works on Linux/macOS/Windows)
  const size = 48;
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - cx + 0.5;
      const dy = y - cy + 0.5;
      const dist = Math.hypot(dx, dy);
      const idx = (y * size + x) * 4;
      if (dist <= 20) {
        // Warm golden-amber center transitioning to Apple blue-indigo rim
        const t = Math.min(1, dist / 20);
        const r = Math.round(255 * (1 - t * 0.55) + 46 * (t * 0.55));
        const g = Math.round(206 * (1 - t * 0.45) + 125 * (t * 0.45));
        const b = Math.round(92 * (1 - t) + 245 * t);
        const a = dist > 18.5 ? Math.round(255 * Math.max(0, (20 - dist) / 1.5)) : 255;
        // Electron nativeImage.createFromBitmap uses BGRA on Linux/Windows
        buf[idx] = b;
        buf[idx + 1] = g;
        buf[idx + 2] = r;
        buf[idx + 3] = a;
      }
    }
  }
  fallbackDragIcon = nativeImage.createFromBitmap(buf, { width: size, height: size });
  return fallbackDragIcon;
}

function getDragIconForFile(filePath: string): Electron.NativeImage {
  const ext = extractExtension(filePath);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
    try {
      const img = nativeImage.createFromPath(filePath);
      if (!img.isEmpty()) {
        return img.resize({ width: 64 });
      }
    } catch {
      // fall back to generic badge
    }
  }
  return getFallbackDragIcon();
}

async function renderHtmlWithChromium(
  html: string,
  options: { pageSize: 'A4' | 'Letter'; landscape: boolean; printBackground: boolean },
): Promise<Buffer> {
  const hidden = new BrowserWindow({
    show: false,
    width: 1024,
    height: 1448,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });

  try {
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await hidden.loadURL(dataUrl);
    const pdf = await hidden.webContents.printToPDF({
      pageSize: options.pageSize,
      landscape: options.landscape,
      printBackground: options.printBackground,
      preferCSSPageSize: true,
    });
    return Buffer.from(pdf);
  } finally {
    if (!hidden.isDestroyed()) {
      hidden.destroy();
    }
  }
}

function registerMediaPreviewProtocol(): void {
  protocol.handle('universe-media', async (request) => {
    const parsed = new URL(request.url);
    const token = parsed.hostname;
    const filePath = mediaPreviewRegistry.get(token);
    if (!filePath) {
      return new Response('Not Found', { status: 404 });
    }

    try {
      const stat = await fs.stat(filePath);
      const totalSize = stat.size;
      const ext = extractExtension(filePath);
      const contentType =
        ext === 'mp4'
          ? 'video/mp4'
          : ext === 'webm'
            ? 'video/webm'
            : ext === 'mov'
              ? 'video/quicktime'
              : ext === 'mp3'
                ? 'audio/mpeg'
                : ext === 'wav'
                  ? 'audio/wav'
                  : mimeForExtension(ext);

      const rangeHeader = request.headers.get('range');
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
          const chunkSize = Math.max(0, end - start + 1);
          const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
          return new Response(stream, {
            status: 206,
            headers: {
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunkSize),
              'Content-Type': contentType,
            },
          });
        }
      }

      const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
      return new Response(stream, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(totalSize),
          'Content-Type': contentType,
        },
      });
    } catch {
      return new Response('File unavailable', { status: 404 });
    }
  });
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Universe',
    backgroundColor: '#000000',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(
  storage: LocalStorageManager,
  engines: EngineManager,
  license: OfflineLicenseManager,
  runner: JobRunner,
): void {
  ipcMain.handle(IPC_CHANNELS.JOB_RUN_BATCH, async (_evt, request: BatchRequest) => {
    const lic = await license.getStatus();
    if (lic.enforcementEnabled && !lic.valid) {
      throw new Error('Ative sua License Key do Universe nas configurações para executar ferramentas.');
    }
    return runner.runBatch(request);
  });

  ipcMain.handle(IPC_CHANNELS.JOB_CANCEL, (_evt, jobId: string) => {
    return runner.cancelJob(jobId);
  });

  ipcMain.handle(
    IPC_CHANNELS.FILES_PICK,
    async (_evt, options: { multiple: boolean; extensions?: string[] }) => {
      const filters =
        options.extensions && options.extensions.length > 0
          ? [{ name: 'Arquivos compatíveis', extensions: options.extensions }]
          : undefined;
      const result = await dialog.showOpenDialog({
        properties: options.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters,
      });
      if (result.canceled || result.filePaths.length === 0) return [];
      return Promise.all(result.filePaths.map((fp) => storage.artifactFromPath(fp)));
    },
  );

  ipcMain.handle(IPC_CHANNELS.FILES_STAT_PATH, async (_evt, filePaths: string[]) => {
    const valid: Artifact[] = [];
    for (const fp of filePaths) {
      if (!fp) continue;
      try {
        valid.push(await storage.artifactFromPath(fp));
      } catch {
        // skip unreadable path
      }
    }
    return valid;
  });

  ipcMain.handle(
    IPC_CHANNELS.FILES_SAVE_ARTIFACT,
    async (_evt, artifact: Artifact, askDestination = true) => {
      const prefs = await storage.getPreferences();
      const safeName = sanitizeFilename(artifact.name, 'resultado');

      let targetPath: string;
      if (askDestination) {
        await fs.mkdir(prefs.defaultSaveDir, { recursive: true }).catch(() => {});
        const saved = await dialog.showSaveDialog({
          defaultPath: path.join(prefs.defaultSaveDir, safeName),
        });
        if (saved.canceled || !saved.filePath) return { cancelled: true };
        targetPath = saved.filePath;
      } else {
        await fs.mkdir(prefs.defaultSaveDir, { recursive: true });
        targetPath = path.join(prefs.defaultSaveDir, safeName);
      }

      if (artifact.filePath) {
        await fs.copyFile(artifact.filePath, targetPath);
      } else if (typeof artifact.textContent === 'string') {
        await fs.writeFile(targetPath, artifact.textContent, 'utf8');
      } else {
        throw new Error('Artefato sem conteúdo disponível para salvar.');
      }

      return { savedPath: targetPath };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.FILES_SAVE_ALL,
    async (_evt, artifacts: Artifact[], asZip = false) => {
      const prefs = await storage.getPreferences();
      await fs.mkdir(prefs.defaultSaveDir, { recursive: true }).catch(() => {});

      if (asZip) {
        const saved = await dialog.showSaveDialog({
          defaultPath: path.join(prefs.defaultSaveDir, 'universe-resultados.zip'),
          filters: [{ name: 'Arquivo ZIP', extensions: ['zip'] }],
        });
        if (saved.canceled || !saved.filePath) return { cancelled: true };

        const zip = new AdmZip();
        for (const art of artifacts) {
          const entryName = sanitizeFilename(art.name, 'arquivo');
          if (art.filePath) {
            zip.addFile(entryName, await fs.readFile(art.filePath));
          } else if (typeof art.textContent === 'string') {
            zip.addFile(entryName, Buffer.from(art.textContent, 'utf8'));
          }
        }
        await fs.writeFile(saved.filePath, zip.toBuffer());
        return { savedPath: saved.filePath };
      }

      const dirChoice = await dialog.showOpenDialog({
        defaultPath: prefs.defaultSaveDir,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (dirChoice.canceled || !dirChoice.filePaths[0]) return { cancelled: true };

      const targetDir = dirChoice.filePaths[0];
      for (const art of artifacts) {
        const dest = path.join(targetDir, sanitizeFilename(art.name, 'arquivo'));
        if (art.filePath) {
          await fs.copyFile(art.filePath, dest);
        } else if (typeof art.textContent === 'string') {
          await fs.writeFile(dest, art.textContent, 'utf8');
        }
      }
      return { savedPath: targetDir };
    },
  );

  ipcMain.handle(IPC_CHANNELS.FILES_REVEAL, async (_evt, filePath: string) => {
    if (filePath) {
      shell.showItemInFolder(filePath);
    }
  });

  ipcMain.on(IPC_CHANNELS.FILES_START_DRAG, (event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath.trim()) return;
    try {
      const resolved = path.resolve(filePath);
      const st = statSync(resolved);
      if (!st.isFile()) return;
      event.sender.startDrag({
        file: resolved,
        icon: getDragIconForFile(resolved),
      });
    } catch {
      // ignore if file no longer exists
    }
  });

  ipcMain.handle(IPC_CHANNELS.FILES_READ_BASE64, async (_evt, filePath: string) => {
    const buf = await fs.readFile(filePath);
    return buf.toString('base64');
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_PROBE, async (_evt, filePath: string) =>
    (await loadMedia()).probeMediaFile(engines, filePath),
  );

  ipcMain.handle(IPC_CHANNELS.MEDIA_REGISTER_PREVIEW, async (_evt, filePath: string) => {
    const resolved = path.resolve(filePath);
    await fs.access(resolved);
    const token = crypto.randomBytes(12).toString('hex');
    mediaPreviewRegistry.set(token, resolved);
    if (mediaPreviewRegistry.size > 30) {
      const oldestKey = mediaPreviewRegistry.keys().next().value;
      if (oldestKey) mediaPreviewRegistry.delete(oldestKey);
    }
    return `universe-media://${token}/${encodeURIComponent(path.basename(resolved))}`;
  });

  ipcMain.handle(IPC_CHANNELS.RECENTS_LIST, () => storage.listRecents());
  ipcMain.handle(IPC_CHANNELS.RECENTS_CLEAR, () => storage.clearRecents());
  ipcMain.handle(IPC_CHANNELS.STORAGE_CLEAN_TEMP, () => storage.cleanTemp(0));

  ipcMain.handle(IPC_CHANNELS.PREFS_GET, () => storage.getPreferences());
  ipcMain.handle(IPC_CHANNELS.PREFS_SET, (_evt, partial: Partial<UserPreferences>) =>
    storage.setPreferences(partial),
  );
  ipcMain.handle(IPC_CHANNELS.PREFS_PICK_SAVE_DIR, async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    await storage.setPreferences({ defaultSaveDir: res.filePaths[0] });
    return res.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.ENGINES_LIST, () => engines.listEngines(true));
  ipcMain.handle(IPC_CHANNELS.ENGINES_UPDATE_YTDLP, () => engines.updateYtDlp());
  ipcMain.handle(IPC_CHANNELS.LICENSE_STATUS, () => license.getStatus());
  ipcMain.handle(IPC_CHANNELS.LICENSE_ACTIVATE, (_evt, token: string) => license.activate(token));
}

app.whenReady().then(async () => {
  try {
    await startApp();
  } catch (err) {
    reportFatal('Falha ao iniciar o Universe', err);
  }
});

async function startApp(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'universe-data');
  const storage = new LocalStorageManager(dataDir);
  await storage.init();
  void storage.cleanTemp();

  registerMediaPreviewProtocol();

  const engines = new EngineManager(dataDir);
  const license = new OfflineLicenseManager({ dataDir });
  // Preenchido assim que as ferramentas terminam de carregar (logo após a janela abrir).
  const executors: Record<string, ToolExecutor> = {};
  const runner = new JobRunner(
    storage,
    engines,
    executors,
    (event) => {
      mainWindow?.webContents.send(IPC_CHANNELS.JOB_PROGRESS, event);
    },
    renderHtmlWithChromium,
  );

  registerIpcHandlers(storage, engines, license, runner);
  await createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });

  try {
    Object.assign(executors, (await loadTools()).ALL_EXECUTORS);
  } catch (err) {
    reportFatal('Falha ao carregar as ferramentas (módulos nativos)', err);
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
