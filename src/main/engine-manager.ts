import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { EngineId, EngineStatus } from '@shared/types';
import { safeExecFile } from './security';

interface BinaryProbe {
  id: EngineId;
  name: string;
  description: string;
  commands: string[];
  versionArgs: string[];
  bundled: boolean;
  canUpdate?: boolean;
  wave: 1 | 2 | 3 | 4;
}

const PROBES: BinaryProbe[] = [
  {
    id: 'ghostscript',
    name: 'Ghostscript',
    description: 'Compressão avançada de PDFs (usado quando presente).',
    commands: ['gs', 'gswin64c', 'gswin32c'],
    versionArgs: ['--version'],
    bundled: false,
    wave: 1,
  },
  {
    id: 'pdftoppm',
    name: 'Poppler (pdftoppm)',
    description: 'Renderização de páginas PDF em alta resolução.',
    commands: ['pdftoppm'],
    versionArgs: ['-v'],
    bundled: false,
    wave: 1,
  },
  {
    id: 'ffmpeg',
    name: 'FFmpeg',
    description: 'Conversão, corte, compressão e extração de vídeo e áudio.',
    commands: ['ffmpeg'],
    versionArgs: ['-version'],
    bundled: true,
    wave: 2,
  },
  {
    id: 'yt-dlp',
    name: 'yt-dlp',
    description: 'Download de vídeos e mídias direto por link (atualizável pelo GitHub oficial).',
    commands: ['yt-dlp'],
    versionArgs: ['--version'],
    bundled: true,
    canUpdate: true,
    wave: 2,
  },
  {
    id: 'libreoffice',
    name: 'LibreOffice',
    description: 'Conversão fiel de Word, Excel e PowerPoint para PDF.',
    commands: ['soffice', 'libreoffice'],
    versionArgs: ['--version'],
    bundled: false,
    wave: 3,
  },
];

function getManagedYtDlpAsset(): { fileName: string; downloadUrl: string } {
  if (process.platform === 'win32') {
    return {
      fileName: 'yt-dlp.exe',
      downloadUrl: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
    };
  }
  if (process.platform === 'darwin') {
    return {
      fileName: 'yt-dlp',
      downloadUrl: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
    };
  }
  return {
    fileName: 'yt-dlp',
    downloadUrl: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux',
  };
}

async function probeVersion(binPath: string, versionArgs: string[]): Promise<string | undefined> {
  try {
    const ver = await safeExecFile(binPath, versionArgs, { timeoutMs: 5000 });
    return (ver.stdout || ver.stderr).trim().split(/\r?\n/)[0]?.slice(0, 80);
  } catch {
    return undefined;
  }
}

/**
 * Pasta de motores empacotados junto com o app (build portable/instalado):
 * <resources>/engines/<comando>[.exe]. Ignorada quando não existe (modo dev).
 */
function bundledCandidates(commands: string[]): string[] {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (!resources) return [];
  const ext = process.platform === 'win32' ? '.exe' : '';
  return commands.map((cmd) => path.join(resources, 'engines', `${cmd}${ext}`));
}

async function findCommand(
  commands: string[],
  versionArgs: string[],
  managedCandidate?: string,
): Promise<{ path?: string; version?: string }> {
  if (managedCandidate) {
    try {
      await fs.access(managedCandidate);
      const version = await probeVersion(managedCandidate, versionArgs);
      if (version) {
        return { path: managedCandidate, version };
      }
    } catch {
      // fall through to system PATH
    }
  }

  for (const candidate of bundledCandidates(commands)) {
    try {
      await fs.access(candidate);
      const version = await probeVersion(candidate, versionArgs);
      if (version) return { path: candidate, version };
    } catch {
      // não empacotado: segue para os próximos locais
    }
  }

  const finder = process.platform === 'win32' ? 'where' : 'which';
  for (const cmd of commands) {
    try {
      const located = await safeExecFile(finder, [cmd], { timeoutMs: 4000 });
      const binPath = located.stdout.trim().split(/\r?\n/)[0];
      if (!binPath) continue;
      const version = await probeVersion(binPath, versionArgs);
      return { path: binPath, version };
    } catch {
      // try next alias
    }
  }
  return {};
}

export class EngineManager {
  private cache: EngineStatus[] | null = null;
  private ffprobePathCache: string | null | undefined = undefined;
  readonly enginesDir: string;
  readonly modelsDir: string;

  constructor(baseDataDir?: string) {
    const root = baseDataDir ?? path.join(os.homedir(), '.universe-app');
    this.enginesDir = path.join(root, 'engines');
    this.modelsDir = path.join(root, 'models');
  }

  async listEngines(forceRefresh = false): Promise<EngineStatus[]> {
    if (this.cache && !forceRefresh) return this.cache;

    const builtin: EngineStatus[] = [
      {
        id: 'node-core',
        name: 'Universe Core (Node.js + Sharp + PDF)',
        description: 'Motor nativo embutido para PDF, imagens, arquivos e utilitários.',
        bundled: true,
        installed: true,
        version: process.version,
        wave: 1,
      },
      {
        id: 'chromium-pdf',
        name: 'Chromium PDF Engine',
        description: 'Renderização HTML/EPUB → PDF nativa do Electron.',
        bundled: true,
        installed: true,
        version: process.versions.chrome ?? 'fallback',
        wave: 1,
      },
    ];

    const managedYtDlp = path.join(this.enginesDir, getManagedYtDlpAsset().fileName);

    const probed = await Promise.all(
      PROBES.map(async (probe): Promise<EngineStatus> => {
        const candidate = probe.id === 'yt-dlp' ? managedYtDlp : undefined;
        const found = await findCommand(probe.commands, probe.versionArgs, candidate);
        return {
          id: probe.id,
          name: probe.name,
          description: probe.description,
          bundled: probe.bundled,
          installed: Boolean(found.path),
          canUpdate: probe.canUpdate,
          path: found.path,
          version: found.version,
          wave: probe.wave,
        };
      }),
    );

    const onnxEngine: EngineStatus = {
      id: 'onnx-ai',
      name: 'IA Local (ONNX Runtime + Tesseract + RNNoise)',
      description: 'Modelos baixados sob demanda no 1º uso e salvos localmente para uso offline.',
      bundled: true,
      installed: true,
      path: this.modelsDir,
      version: 'CPU/ONNX',
      wave: 4,
    };

    this.cache = [...builtin, ...probed, onnxEngine];
    return this.cache;
  }

  async getBinaryPath(engineId: EngineId): Promise<string | undefined> {
    const engines = await this.listEngines();
    return engines.find((e) => e.id === engineId)?.path;
  }

  async getFfprobePath(): Promise<string | undefined> {
    if (this.ffprobePathCache !== undefined) {
      return this.ffprobePathCache ?? undefined;
    }
    const found = await findCommand(['ffprobe'], ['-version']);
    this.ffprobePathCache = found.path ?? null;
    return found.path;
  }

  /**
   * Downloads the latest official yt-dlp binary directly from GitHub Releases
   * into the local app engines folder (zero dependency on any author server).
   */
  async updateYtDlp(): Promise<EngineStatus> {
    const { fileName, downloadUrl } = getManagedYtDlpAsset();
    await fs.mkdir(this.enginesDir, { recursive: true });

    const tmpPath = path.join(this.enginesDir, `${fileName}.download`);
    const finalPath = path.join(this.enginesDir, fileName);

    const res = await fetch(downloadUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Universe-Desktop/1.0' },
    });
    if (!res.ok) {
      throw new Error(`Falha ao baixar yt-dlp oficial (HTTP ${res.status}).`);
    }

    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 500_000) {
      throw new Error('Download do yt-dlp parece incompleto.');
    }

    await fs.writeFile(tmpPath, bytes, { mode: 0o755 });
    if (process.platform !== 'win32') {
      await fs.chmod(tmpPath, 0o755);
    }
    await fs.rename(tmpPath, finalPath);

    const engines = await this.listEngines(true);
    const updated = engines.find((e) => e.id === 'yt-dlp');
    if (!updated || !updated.installed) {
      throw new Error('Binário yt-dlp atualizado não respondeu à verificação.');
    }
    return updated;
  }
}
