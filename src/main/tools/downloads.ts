import fs from 'node:fs/promises';
import path from 'node:path';
import type { Artifact } from '@shared/types';
import type { ToolExecutionContext, ToolExecutor } from '../job-runner';
import { safeSpawnStreaming, sanitizeFilename, validateHttpUrl } from '../security';

interface DownloaderProfile {
  label: string;
  mode: 'video' | 'image';
  hostHints: string[];
  allowAudioOnly?: boolean;
}

const PROFILES: Record<string, DownloaderProfile> = {
  'dl-youtube': {
    label: 'YouTube',
    mode: 'video',
    hostHints: ['youtube.com', 'youtu.be'],
    allowAudioOnly: true,
  },
  'dl-youtube-shorts': {
    label: 'YouTube Shorts',
    mode: 'video',
    hostHints: ['youtube.com', 'youtu.be'],
  },
  'dl-instagram-reels': {
    label: 'Instagram Reels',
    mode: 'video',
    hostHints: ['instagram.com'],
  },
  'dl-instagram-photo': {
    label: 'Instagram Fotos',
    mode: 'image',
    hostHints: ['instagram.com'],
  },
  'dl-tiktok': {
    label: 'TikTok',
    mode: 'video',
    hostHints: ['tiktok.com'],
  },
  'dl-pinterest-video': {
    label: 'Pinterest Vídeo',
    mode: 'video',
    hostHints: ['pinterest.', 'pin.it'],
  },
  'dl-pinterest-image': {
    label: 'Pinterest Imagem',
    mode: 'image',
    hostHints: ['pinterest.', 'pin.it', 'pinimg.com'],
  },
  'dl-x-video': {
    label: 'X (Twitter)',
    mode: 'video',
    hostHints: ['x.com', 'twitter.com'],
  },
  'dl-facebook-video': {
    label: 'Facebook',
    mode: 'video',
    hostHints: ['facebook.com', 'fb.watch', 'fb.com'],
  },
  'dl-reddit-video': {
    label: 'Reddit',
    mode: 'video',
    hostHints: ['reddit.com', 'redd.it'],
  },
};

function parseYtDlpPercent(line: string): number | null {
  const m = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  if (!m) return null;
  return Number(m[1]);
}

function formatYtDlpError(raw: string, platformLabel: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('login required') || lower.includes('sign in') || lower.includes('cookies')) {
    return `${platformLabel} solicitou sessão autenticada para este link. Se o post for restrito, você pode habilitar cookies do navegador em Preferências → Opções avançadas.`;
  }
  if (lower.includes('unsupported url') || lower.includes('unable to extract')) {
    return `Não foi possível extrair mídia deste link em ${platformLabel}. Tente atualizar o motor yt-dlp em Preferências → Motores.`;
  }
  if (lower.includes('private video') || lower.includes('unavailable')) {
    return `Este conteúdo de ${platformLabel} é privado ou não está mais disponível.`;
  }
  return raw || `Não foi possível baixar mídia de ${platformLabel}.`;
}

function extractMetaImageUrls(html: string): string[] {
  const urls = new Set<string>();
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/gi,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/gi,
  ];
  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const candidate = match[1]?.replace(/&amp;/g, '&').trim();
      if (candidate && /^https?:\/\//i.test(candidate)) {
        urls.add(candidate);
      }
    }
  }
  return [...urls];
}

function extensionFromContentType(contentType: string | null, fallbackUrl: string): string {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('image/png')) return 'png';
  if (ct.includes('image/webp')) return 'webp';
  if (ct.includes('image/gif')) return 'gif';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return 'jpg';
  const match = fallbackUrl.split('?')[0]?.match(/\.(png|jpg|jpeg|webp|gif)$/i);
  return match ? match[1]!.toLowerCase().replace('jpeg', 'jpg') : 'jpg';
}

async function downloadDirectImage(
  ctx: ToolExecutionContext,
  url: URL,
  platformLabel: string,
): Promise<Artifact[]> {
  ctx.reportProgress(25, `Obtendo imagem de ${platformLabel}…`);

  const fetchOpts: RequestInit = {
    signal: ctx.signal,
    redirect: 'follow',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,image/*,*/*;q=0.8',
    },
  };

  const res = await fetch(url.toString(), fetchOpts);
  if (!res.ok) {
    throw new Error(`Servidor respondeu com HTTP ${res.status} ao acessar ${platformLabel}.`);
  }

  const ct = res.headers.get('content-type') ?? '';
  if (ct.toLowerCase().startsWith('image/')) {
    const buf = Buffer.from(await res.arrayBuffer());
    const ext = extensionFromContentType(ct, url.toString());
    const art = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${sanitizeFilename(platformLabel.toLowerCase(), 'imagem')}.${ext}`,
      buf,
    );
    return [art];
  }

  const html = await res.text();
  const imageUrls = extractMetaImageUrls(html);
  if (imageUrls.length === 0) {
    throw new Error(
      `Nenhuma imagem pública encontrada diretamente neste link de ${platformLabel}.`,
    );
  }

  const outputs: Artifact[] = [];
  for (let i = 0; i < imageUrls.length; i += 1) {
    const imgUrl = validateHttpUrl(imageUrls[i]!);
    ctx.reportProgress(45 + ((i + 1) / imageUrls.length) * 45, `Baixando imagem ${i + 1}…`);
    const imgRes = await fetch(imgUrl.toString(), fetchOpts);
    if (!imgRes.ok) continue;
    const imgBuf = Buffer.from(await imgRes.arrayBuffer());
    const ext = extensionFromContentType(imgRes.headers.get('content-type'), imgUrl.toString());
    const name =
      imageUrls.length === 1
        ? `${sanitizeFilename(platformLabel.toLowerCase(), 'imagem')}.${ext}`
        : `${sanitizeFilename(platformLabel.toLowerCase(), 'imagem')}-${i + 1}.${ext}`;
    outputs.push(await ctx.storage.writeOutputFile(ctx.workDir, name, imgBuf));
  }

  if (outputs.length === 0) {
    throw new Error(`Falha ao baixar a imagem encontrada em ${platformLabel}.`);
  }
  return outputs;
}

async function runYtDlpDownload(
  ctx: ToolExecutionContext,
  url: URL,
  profile: DownloaderProfile,
): Promise<Artifact[]> {
  const ytdlp = await ctx.engines.getBinaryPath('yt-dlp');
  if (!ytdlp) {
    throw new Error(
      'O motor yt-dlp não foi encontrado. Clique em Atualizar yt-dlp em Preferências → Motores.',
    );
  }
  const ffmpeg = await ctx.engines.getBinaryPath('ffmpeg');
  const prefs = await ctx.storage.getPreferences();

  const quality = String(ctx.params.quality ?? 'best');
  const outTemplate = path.join(ctx.workDir, '%(title).80s [%(id)s].%(ext)s');

  const args: string[] = [
    '--newline',
    '--no-playlist',
    '--restrict-filenames',
    '--no-part',
    '-o',
    outTemplate,
  ];

  if (ffmpeg) {
    args.push('--ffmpeg-location', path.dirname(ffmpeg));
  }

  // Optional discreet browser cookies (disabled by default — zero-login standard flow)
  if (prefs.downloaderCookieBrowser && prefs.downloaderCookieBrowser !== 'none') {
    args.push('--cookies-from-browser', prefs.downloaderCookieBrowser);
  }

  if (profile.mode === 'image') {
    args.push('--skip-download', '--write-thumbnail', '--convert-thumbnails', 'jpg');
  } else if (quality === 'audio' && profile.allowAudioOnly) {
    args.push('-x', '--audio-format', 'mp3', '--audio-quality', '192K');
  } else {
    let formatSelector = 'bv*+ba/b';
    if (quality === '1080') formatSelector = 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b';
    else if (quality === '720') formatSelector = 'bv*[height<=720]+ba/b[height<=720]/bv*+ba/b';
    else if (quality === '480') formatSelector = 'bv*[height<=480]+ba/b[height<=480]/bv*+ba/b';
    args.push('-f', formatSelector, '--merge-output-format', 'mp4');
  }

  // Always pass '--' before URL to prevent option-injection attacks
  args.push('--', url.toString());

  ctx.reportProgress(12, `Conectando a ${profile.label}…`);
  try {
    await safeSpawnStreaming(ytdlp, args, {
      cwd: ctx.workDir,
      signal: ctx.signal,
      onStdoutLine: (line) => {
        const pct = parseYtDlpPercent(line);
        if (pct !== null) {
          ctx.reportProgress(12 + pct * 0.82, `Baixando (${pct.toFixed(0)}%)…`);
        }
      },
      onStderrLine: (line) => {
        const pct = parseYtDlpPercent(line);
        if (pct !== null) {
          ctx.reportProgress(12 + pct * 0.82, `Baixando (${pct.toFixed(0)}%)…`);
        }
      },
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    throw new Error(formatYtDlpError(raw, profile.label));
  }

  const files = (await fs.readdir(ctx.workDir))
    .filter((f) => !f.endsWith('.part') && !f.endsWith('.ytdl'))
    .sort();

  const artifacts: Artifact[] = [];
  for (const f of files) {
    const full = path.join(ctx.workDir, f);
    const stat = await fs.stat(full);
    if (stat.isFile()) {
      artifacts.push(await ctx.storage.artifactFromPath(full));
    }
  }
  return artifacts;
}

function createDownloaderExecutor(toolId: string): ToolExecutor {
  const profile = PROFILES[toolId]!;
  return async (ctx) => {
    const raw = (ctx.artifacts[0]?.textContent ?? '').trim();
    const url = validateHttpUrl(raw);

    let outputs: Artifact[] = [];
    if (profile.mode === 'image') {
      // Try fast direct/OG image fetch first (works cleanly on Instagram/Pinterest photo URLs),
      // falling back to yt-dlp thumbnail/media extraction if needed.
      try {
        outputs = await downloadDirectImage(ctx, url, profile.label);
      } catch (directErr) {
        try {
          outputs = await runYtDlpDownload(ctx, url, profile);
        } catch {
          throw directErr;
        }
      }
    } else {
      outputs = await runYtDlpDownload(ctx, url, profile);
    }

    if (outputs.length === 0) {
      throw new Error(`Nenhuma mídia foi baixada a partir deste link de ${profile.label}.`);
    }

    return {
      artifacts: outputs,
      summary: `${outputs.length} arquivo(s) baixado(s) de ${profile.label}.`,
    };
  };
}

export const downloaderExecutors: Record<string, ToolExecutor> = Object.fromEntries(
  Object.keys(PROFILES).map((toolId) => [toolId, createDownloaderExecutor(toolId)]),
);
