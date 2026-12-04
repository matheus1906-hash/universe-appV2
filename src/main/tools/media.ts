import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { MediaMetadata } from '@shared/types';
import type { EngineManager } from '../engine-manager';
import type { ToolExecutionContext, ToolExecutor } from '../job-runner';
import { safeExecFile, safeSpawnStreaming, stripExtension } from '../security';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return mins > 0 ? `${mins}m ${rem.toFixed(1)}s` : `${rem.toFixed(1)}s`;
}

function parseFfmpegTimeSeconds(line: string): number | null {
  const match = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

export async function probeMediaFile(
  engines: EngineManager,
  filePath: string,
  signal?: AbortSignal,
): Promise<MediaMetadata> {
  const ffprobe = await engines.getFfprobePath();
  if (!ffprobe) {
    return { durationSec: 0, hasVideo: true, hasAudio: true };
  }

  const res = await safeExecFile(
    ffprobe,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { signal, timeoutMs: 15_000 },
  );

  const parsed = JSON.parse(res.stdout) as {
    format?: { duration?: string; format_name?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const durationSec = Number(parsed.format?.duration ?? 0) || 0;

  return {
    durationSec,
    width: videoStream?.width,
    height: videoStream?.height,
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
    formatName: parsed.format?.format_name,
  };
}

async function requireFfmpeg(ctx: ToolExecutionContext): Promise<string> {
  const bin = await ctx.engines.getBinaryPath('ffmpeg');
  if (!bin) {
    throw new Error('O motor FFmpeg não foi encontrado neste sistema.');
  }
  return bin;
}

async function runFfmpegWithProgress(
  ctx: ToolExecutionContext,
  args: string[],
  expectedDurationSec: number,
  label: string,
): Promise<void> {
  const ffmpeg = await requireFfmpeg(ctx);
  ctx.reportProgress(12, label);

  await safeSpawnStreaming(ffmpeg, ['-y', '-hide_banner', ...args], {
    signal: ctx.signal,
    onStderrLine: (line) => {
      if (expectedDurationSec > 0) {
        const current = parseFfmpegTimeSeconds(line);
        if (current !== null) {
          const pct = 12 + Math.min(84, (current / expectedDurationSec) * 84);
          ctx.reportProgress(pct, label);
        }
      }
    },
  });
}

function crfForQuality(quality: string): string {
  if (quality === 'high' || quality === 'light') return '20';
  if (quality === 'compact' || quality === 'strong') return '30';
  return '24';
}

async function convertVideoToMp4(ctx: ToolExecutionContext, sourceLabel: string) {
  const input = ctx.artifacts[0];
  if (!input?.filePath) throw new Error(`Selecione um vídeo ${sourceLabel}.`);

  const quality = String(ctx.params.quality ?? 'balanced');
  const crf = crfForQuality(quality);
  const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);
  const outName = `${stripExtension(input.name)}.mp4`;
  const outPath = path.join(ctx.workDir, outName);

  await runFfmpegWithProgress(
    ctx,
    [
      '-i',
      input.filePath,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      crf,
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      outPath,
    ],
    meta.durationSec,
    `Convertendo ${sourceLabel} → MP4…`,
  );

  const artifact = await ctx.storage.artifactFromPath(outPath);
  return {
    artifacts: [artifact],
    summary: `Convertido para MP4 (${formatBytes(artifact.sizeBytes)}).`,
  };
}

export const mediaExecutors: Record<string, ToolExecutor> = {
  // #41 Converter MP4 → MP3
  'mp4-to-mp3': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo MP4.');

    const bitrate = String(ctx.params.bitrate ?? '192k');
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);
    if (!meta.hasAudio) {
      throw new Error('Este vídeo não possui faixa de áudio.');
    }

    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}.mp3`);
    await runFfmpegWithProgress(
      ctx,
      ['-i', input.filePath, '-vn', '-c:a', 'libmp3lame', '-b:a', bitrate, outPath],
      meta.durationSec,
      'Convertendo MP4 → MP3…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `MP3 gerado (${bitrate} · ${formatBytes(artifact.sizeBytes)}).`,
    };
  },

  // #42 Converter MOV → MP4
  'mov-to-mp4': (ctx) => convertVideoToMp4(ctx, 'MOV'),

  // #43 Converter WEBM → MP4
  'webm-to-mp4': (ctx) => convertVideoToMp4(ctx, 'WEBM'),

  // #44 Comprimir vídeos
  'video-compress': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo para comprimir.');

    const level = String(ctx.params.level ?? 'balanced');
    const crf = level === 'strong' ? '31' : level === 'light' ? '22' : '26';
    const maxHeight = String(ctx.params.maxHeight ?? 'original');
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);

    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}-comprimido.mp4`);
    const vfArgs: string[] = [];
    if (maxHeight !== 'original') {
      const h = Number(maxHeight);
      if (Number.isFinite(h) && h > 0) {
        vfArgs.push('-vf', `scale=-2:'min(${h},ih)'`);
      }
    }

    await runFfmpegWithProgress(
      ctx,
      [
        '-i',
        input.filePath,
        ...vfArgs,
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        crf,
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outPath,
      ],
      meta.durationSec,
      'Comprimindo vídeo…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    const savedPct =
      input.sizeBytes > 0
        ? Math.max(0, Math.round(((input.sizeBytes - artifact.sizeBytes) / input.sizeBytes) * 100))
        : 0;
    artifact.metadata = { originalBytes: input.sizeBytes, compressedBytes: artifact.sizeBytes, savedPct };

    return {
      artifacts: [artifact],
      summary: `${formatBytes(input.sizeBytes)} → ${formatBytes(artifact.sizeBytes)} (${savedPct}% menor)`,
    };
  },

  // #45 Cortar vídeos
  'video-trim': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo para cortar.');

    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);
    const startSec = Math.max(0, Number(ctx.params.startSec ?? 0));
    const rawEnd = Number(ctx.params.endSec ?? meta.durationSec);
    const endSec = meta.durationSec > 0 ? Math.min(meta.durationSec, rawEnd) : rawEnd;
    const duration = endSec - startSec;

    if (!Number.isFinite(duration) || duration <= 0.05) {
      throw new Error('Defina um intervalo válido (o tempo final deve ser maior que o inicial).');
    }

    const precise = ctx.params.precise !== false;
    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}-cortado.mp4`);

    const codecArgs = precise
      ? [
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
        ]
      : ['-c', 'copy'];

    await runFfmpegWithProgress(
      ctx,
      [
        '-ss',
        startSec.toFixed(3),
        '-i',
        input.filePath,
        '-t',
        duration.toFixed(3),
        ...codecArgs,
        '-movflags',
        '+faststart',
        outPath,
      ],
      duration,
      'Cortando vídeo…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `Trecho de ${formatDuration(startSec)} até ${formatDuration(endSec)} (${formatDuration(duration)}).`,
    };
  },

  // #46 Juntar vários vídeos
  'video-merge': async (ctx) => {
    const inputs = ctx.artifacts.filter((a) => Boolean(a.filePath));
    if (inputs.length < 2) {
      throw new Error('Selecione pelo menos 2 vídeos para juntar.');
    }

    ctx.reportProgress(10, 'Analisando clipes…');
    const metas = await Promise.all(
      inputs.map((art) => probeMediaFile(ctx.engines, art.filePath!, ctx.signal)),
    );

    const targetW = Math.max(320, (metas[0]?.width ?? 1280) & ~1);
    const targetH = Math.max(240, (metas[0]?.height ?? 720) & ~1);
    const anyAudio = metas.some((m) => m.hasAudio);
    const totalDuration = metas.reduce((sum, m) => sum + m.durationSec, 0);

    const inputArgs: string[] = [];
    const filterParts: string[] = [];
    const concatRefs: string[] = [];

    for (let i = 0; i < inputs.length; i += 1) {
      const m = metas[i]!;
      inputArgs.push('-i', inputs[i]!.filePath!);

      filterParts.push(
        `[${i}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`,
      );

      if (anyAudio) {
        if (m.hasAudio) {
          filterParts.push(
            `[${i}:a]aresample=44100,aformat=channel_layouts=stereo[a${i}]`,
          );
        } else {
          const dur = Math.max(0.1, m.durationSec || 1);
          filterParts.push(
            `anullsrc=r=44100:cl=stereo,atrim=duration=${dur.toFixed(3)}[a${i}]`,
          );
        }
        concatRefs.push(`[v${i}][a${i}]`);
      } else {
        concatRefs.push(`[v${i}]`);
      }
    }

    filterParts.push(
      `${concatRefs.join('')}concat=n=${inputs.length}:v=1:a=${anyAudio ? 1 : 0}[vout]${anyAudio ? '[aout]' : ''}`,
    );

    const outPath = path.join(ctx.workDir, 'videos-unidos.mp4');
    const mapArgs = anyAudio ? ['-map', '[vout]', '-map', '[aout]'] : ['-map', '[vout]'];
    const audioArgs = anyAudio ? ['-c:a', 'aac', '-b:a', '160k'] : ['-an'];

    await runFfmpegWithProgress(
      ctx,
      [
        ...inputArgs,
        '-filter_complex',
        filterParts.join(';'),
        ...mapArgs,
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '22',
        ...audioArgs,
        '-movflags',
        '+faststart',
        outPath,
      ],
      totalDuration,
      `Unindo ${inputs.length} vídeos…`,
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `${inputs.length} vídeos unidos em MP4 (${formatDuration(totalDuration)}).`,
    };
  },

  // #47 Extrair áudio de vídeo
  'video-extract-audio': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo para extrair o áudio.');

    const formatRaw = String(ctx.params.format ?? 'mp3');
    const format = (['mp3', 'wav', 'm4a'].includes(formatRaw) ? formatRaw : 'mp3') as
      | 'mp3'
      | 'wav'
      | 'm4a';
    const bitrate = String(ctx.params.bitrate ?? '192k');
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);
    if (!meta.hasAudio) {
      throw new Error('Este vídeo não possui faixa de áudio.');
    }

    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}.${format}`);
    const codecArgs =
      format === 'wav'
        ? ['-c:a', 'pcm_s16le']
        : format === 'm4a'
          ? ['-c:a', 'aac', '-b:a', bitrate]
          : ['-c:a', 'libmp3lame', '-b:a', bitrate];

    await runFfmpegWithProgress(
      ctx,
      ['-i', input.filePath, '-vn', ...codecArgs, outPath],
      meta.durationSec,
      `Extraindo áudio (${format.toUpperCase()})…`,
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `Áudio ${format.toUpperCase()} extraído (${formatBytes(artifact.sizeBytes)}).`,
    };
  },

  // #48 Converter WAV → MP3
  'wav-to-mp3': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo de áudio WAV.');

    const bitrate = String(ctx.params.bitrate ?? '192k');
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);
    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}.mp3`);

    await runFfmpegWithProgress(
      ctx,
      ['-i', input.filePath, '-c:a', 'libmp3lame', '-b:a', bitrate, outPath],
      meta.durationSec,
      'Convertendo WAV → MP3…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `WAV convertido para MP3 (${bitrate} · ${formatBytes(artifact.sizeBytes)}).`,
    };
  },

  // #61 Converter vídeo em GIF
  'video-to-gif': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo para transformar em GIF.');

    const fps = Math.max(5, Math.min(30, Number(ctx.params.fps ?? 12)));
    const width = Math.max(160, Math.min(1280, Number(ctx.params.width ?? 480)));
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);

    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}.gif`);
    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer`;

    await runFfmpegWithProgress(
      ctx,
      ['-i', input.filePath, '-vf', filter, '-loop', '0', outPath],
      meta.durationSec,
      'Gerando GIF otimizado…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `GIF gerado (${fps} FPS · ${width}px · ${formatBytes(artifact.sizeBytes)}).`,
    };
  },

  // #62 Criar GIF a partir de imagens
  'images-to-gif': async (ctx) => {
    const inputs = ctx.artifacts.filter((a) => Boolean(a.filePath));
    if (inputs.length < 2) {
      throw new Error('Adicione pelo menos 2 imagens para criar um GIF animado.');
    }

    const frameDurationMs = Math.max(100, Math.min(5000, Number(ctx.params.frameDurationMs ?? 500)));
    const targetW = Math.max(160, Math.min(1280, Number(ctx.params.width ?? 600)));

    ctx.reportProgress(15, 'Normalizando quadros…');
    const firstMeta = await sharp(inputs[0]!.filePath!).rotate().metadata();
    const aspect =
      firstMeta.width && firstMeta.height ? firstMeta.height / firstMeta.width : 0.75;
    const targetH = Math.max(120, Math.round(targetW * aspect) & ~1);

    const framesDir = path.join(ctx.workDir, 'gif-frames');
    await fs.mkdir(framesDir, { recursive: true });

    for (let i = 0; i < inputs.length; i += 1) {
      const framePath = path.join(framesDir, `frame-${String(i + 1).padStart(4, '0')}.png`);
      await sharp(inputs[i]!.filePath!)
        .rotate()
        .resize(targetW, targetH, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toFile(framePath);
      ctx.reportProgress(15 + ((i + 1) / inputs.length) * 35, `Preparando imagem ${i + 1}/${inputs.length}…`);
    }

    const fps = Number((1000 / frameDurationMs).toFixed(4));
    const outPath = path.join(ctx.workDir, 'animacao.gif');
    const filter = `split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse=alpha_threshold=128`;

    await runFfmpegWithProgress(
      ctx,
      [
        '-framerate',
        String(fps),
        '-i',
        path.join(framesDir, 'frame-%04d.png'),
        '-vf',
        filter,
        '-loop',
        '0',
        outPath,
      ],
      (inputs.length * frameDurationMs) / 1000,
      'Montando GIF…',
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `GIF criado com ${inputs.length} imagens (${frameDurationMs}ms/quadro · ${formatBytes(artifact.sizeBytes)}).`,
    };
  },

  // #66 Remover silêncio de gravações
  'audio-remove-silence': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo de áudio.');

    const thresholdDb = Math.max(-60, Math.min(-10, Number(ctx.params.thresholdDb ?? -35)));
    const minSilenceSec = Math.max(0.15, Math.min(5, Number(ctx.params.minSilenceSec ?? 0.5)));
    const beforeMeta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);

    const ext = input.extension.toLowerCase();
    const outExt = ['mp3', 'wav', 'm4a', 'ogg'].includes(ext) ? ext : 'mp3';
    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}-sem-silencio.${outExt}`);

    const filter = `silenceremove=start_periods=1:start_duration=0.1:start_threshold=${thresholdDb}dB:stop_periods=-1:stop_duration=${minSilenceSec}:stop_threshold=${thresholdDb}dB`;
    const codecArgs =
      outExt === 'wav'
        ? ['-c:a', 'pcm_s16le']
        : outExt === 'm4a'
          ? ['-c:a', 'aac', '-b:a', '192k']
          : outExt === 'ogg'
            ? ['-c:a', 'libvorbis', '-q:a', '5']
            : ['-c:a', 'libmp3lame', '-b:a', '192k'];

    await runFfmpegWithProgress(
      ctx,
      ['-i', input.filePath, '-af', filter, ...codecArgs, outPath],
      beforeMeta.durationSec,
      'Removendo pausas de silêncio…',
    );

    const afterMeta = await probeMediaFile(ctx.engines, outPath, ctx.signal);
    const removedSec = Math.max(0, beforeMeta.durationSec - afterMeta.durationSec);
    const artifact = await ctx.storage.artifactFromPath(outPath);
    artifact.metadata = {
      beforeSec: beforeMeta.durationSec,
      afterSec: afterMeta.durationSec,
      removedSec,
    };

    return {
      artifacts: [artifact],
      summary:
        beforeMeta.durationSec > 0
          ? `${formatDuration(beforeMeta.durationSec)} → ${formatDuration(afterMeta.durationSec)} (${formatDuration(removedSec)} removidos)`
          : 'Silêncios removidos.',
    };
  },
};
