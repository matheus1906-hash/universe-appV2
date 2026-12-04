import fs from 'node:fs/promises';
import path from 'node:path';
import type { RawImage } from '@huggingface/transformers';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import type { ToolExecutionContext, ToolExecutor } from '../job-runner';
import { safeExecFile, safeSpawnStreaming, stripExtension } from '../security';
import { inpaintHarmonicFast, inpaintLamaOnnx } from './inpaint';
import { probeMediaFile } from './media';

const RNNOISE_MODEL_URL =
  'https://raw.githubusercontent.com/GregorR/rnnoise-models/master/conjoined-burgers-2018-08-28/cb.rnnn';

type HfModule = typeof import('@huggingface/transformers');
let hfModule: HfModule | undefined;

/**
 * Carrega o Transformers.js (e o onnxruntime nativo) só quando uma ferramenta de IA é usada.
 * Assim, se a DLL nativa falhar no Windows, o app abre normalmente e só a ferramenta de IA mostra o erro.
 */
async function configureHfCache(modelsDir: string): Promise<HfModule> {
  hfModule ??= await import('@huggingface/transformers');
  const hfEnv = hfModule.env;
  hfEnv.cacheDir = path.join(modelsDir, 'hf');
  hfEnv.allowLocalModels = true;
  return hfModule;
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

async function decodeTo16kMonoFloat32(
  ctx: ToolExecutionContext,
  inputPath: string,
): Promise<Float32Array> {
  const ffmpeg = await ctx.engines.getBinaryPath('ffmpeg');
  if (!ffmpeg) {
    throw new Error('O motor FFmpeg é necessário para decodificar áudio.');
  }

  const pcmPath = path.join(ctx.workDir, 'audio-16k.f32');
  await safeExecFile(
    ffmpeg,
    ['-y', '-i', inputPath, '-vn', '-ar', '16000', '-ac', '1', '-f', 'f32le', pcmPath],
    { signal: ctx.signal, timeoutMs: 180_000 },
  );

  const raw = await fs.readFile(pcmPath);
  return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
}

async function runOcrOnImageBuffer(
  imageBuf: Buffer,
  language: string,
  modelsDir: string,
  onProgress?: (pct: number) => void,
): Promise<string> {
  const tessCache = path.join(modelsDir, 'tessdata');
  await fs.mkdir(tessCache, { recursive: true });

  const worker = await createWorker(language, 1, {
    cachePath: tessCache,
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(m.progress);
      }
    },
  });

  try {
    const result = await worker.recognize(imageBuf);
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}

interface WhisperChunk {
  text: string;
  timestamp: [number, number | null];
}

async function runWhisperTranscription(
  ctx: ToolExecutionContext,
  inputPath: string,
): Promise<{ text: string; chunks: WhisperChunk[] }> {
  const { AutoModel, AutoProcessor, pipeline, RawImage } = await configureHfCache(ctx.engines.modelsDir);
  const language = String(ctx.params.language ?? 'portuguese');
  const modelSize = String(ctx.params.modelSize ?? 'tiny') === 'base' ? 'base' : 'tiny';
  const modelId =
    modelSize === 'base' ? 'onnx-community/whisper-base' : 'onnx-community/whisper-tiny';

  ctx.reportProgress(12, 'Preparando áudio (16 kHz)…');
  const audioData = await decodeTo16kMonoFloat32(ctx, inputPath);

  ctx.reportProgress(25, `Carregando Whisper ${modelSize} local…`);
  const transcriber = await pipeline('automatic-speech-recognition', modelId, {
    dtype: 'q8',
    progress_callback: (info: { status?: string; progress?: number }) => {
      if (info.status === 'progress' && typeof info.progress === 'number') {
        ctx.reportProgress(25 + info.progress * 0.35, `Baixando modelo Whisper (${Math.round(info.progress)}%)…`);
      }
    },
  });

  ctx.reportProgress(65, 'Transcrevendo fala localmente…');
  const options: Record<string, unknown> = {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    task: 'transcribe',
  };
  if (language !== 'auto') {
    options.language = language;
  }

  const output = (await transcriber(audioData, options)) as {
    text?: string;
    chunks?: WhisperChunk[];
  };

  return {
    text: (output.text ?? '').trim(),
    chunks: Array.isArray(output.chunks) ? output.chunks : [],
  };
}

async function ensureRnnoiseModel(modelsDir: string, signal: AbortSignal): Promise<string | null> {
  const dir = path.join(modelsDir, 'rnnoise');
  const modelPath = path.join(dir, 'cb.rnnn');
  try {
    const stat = await fs.stat(modelPath);
    if (stat.size > 10_000) return modelPath;
  } catch {
    // download tiny ~100 KB neural model on demand
  }

  try {
    await fs.mkdir(dir, { recursive: true });
    const res = await fetch(RNNOISE_MODEL_URL, { signal, redirect: 'follow' });
    if (!res.ok) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length < 10_000) return null;
    await fs.writeFile(modelPath, data);
    return modelPath;
  } catch {
    return null;
  }
}

export const aiExecutors: Record<string, ToolExecutor> = {
  // #20 Extrair textos de PDF escaneado (OCR)
  'pdf-ocr': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF escaneado.');

    const language = String(ctx.params.language ?? 'por');
    const pdftoppm = await ctx.engines.getBinaryPath('pdftoppm');
    if (!pdftoppm) {
      throw new Error('O motor Poppler (pdftoppm) é necessário para rasterizar páginas do PDF antes do OCR.');
    }

    ctx.reportProgress(12, 'Renderizando páginas do PDF (200 DPI)…');
    const pagesDir = path.join(ctx.workDir, 'ocr-pages');
    await fs.mkdir(pagesDir, { recursive: true });
    await safeExecFile(pdftoppm, ['-png', '-r', '200', input.filePath, path.join(pagesDir, 'page')], {
      signal: ctx.signal,
    });

    const pageFiles = (await fs.readdir(pagesDir))
      .filter((f) => f.endsWith('.png'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    if (pageFiles.length === 0) {
      throw new Error('Nenhuma página encontrada neste PDF.');
    }

    const pageTexts: string[] = [];
    for (let i = 0; i < pageFiles.length; i += 1) {
      const imgBuf = await fs.readFile(path.join(pagesDir, pageFiles[i]!));
      ctx.reportProgress(
        20 + (i / pageFiles.length) * 75,
        `Reconhecendo texto (página ${i + 1}/${pageFiles.length})…`,
      );
      const text = await runOcrOnImageBuffer(imgBuf, language, ctx.engines.modelsDir);
      pageTexts.push(
        pageFiles.length > 1 ? `--- Página ${i + 1} ---\n${text}` : text,
      );
    }

    const combined = pageTexts.join('\n\n').trim();
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-ocr.txt`,
      combined,
      { pageCount: pageFiles.length, language },
    );
    artifact.textContent = combined;

    return {
      artifacts: [artifact],
      summary: `OCR concluído em ${pageFiles.length} página(s) (${combined.length} caracteres).`,
    };
  },

  // #64 Converter imagem em texto (OCR)
  'image-ocr': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para extrair texto.');

    const language = String(ctx.params.language ?? 'por');
    ctx.reportProgress(15, 'Preparando imagem para OCR…');

    const normalizedPng = await sharp(input.filePath)
      .rotate()
      .greyscale()
      .normalize()
      .png()
      .toBuffer();

    const text = await runOcrOnImageBuffer(
      normalizedPng,
      language,
      ctx.engines.modelsDir,
      (p) => ctx.reportProgress(20 + p * 75, `Reconhecendo texto (${Math.round(p * 100)}%)…`),
    );

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-ocr.txt`,
      text,
      { language, charCount: text.length },
    );
    artifact.textContent = text;

    return {
      artifacts: [artifact],
      summary: text ? `${text.length} caracteres extraídos.` : 'Nenhum texto legível detectado.',
    };
  },

  // #21 Remover fundo de imagem (ONNX RMBG-1.4 local)
  'image-remove-bg': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para remover o fundo.');

    const { AutoModel, AutoProcessor, pipeline, RawImage } = await configureHfCache(ctx.engines.modelsDir);
    ctx.reportProgress(15, 'Carregando modelo local de recorte (RMBG-1.4)…');

    const progressCb = (info: { status?: string; progress?: number }) => {
      if (info.status === 'progress' && typeof info.progress === 'number') {
        ctx.reportProgress(
          15 + info.progress * 0.45,
          `Baixando modelo RMBG-1.4 (${Math.round(info.progress)}%)…`,
        );
      }
    };

    const modelId = 'briaai/RMBG-1.4';
    const [model, processor] = await Promise.all([
      AutoModel.from_pretrained(modelId, { dtype: 'q8', progress_callback: progressCb }),
      AutoProcessor.from_pretrained(modelId, { progress_callback: progressCb }),
    ]);

    ctx.reportProgress(65, 'Recortando assunto principal…');
    const normalizedBuf = await sharp(input.filePath).rotate().png().toBuffer();
    const { data: origRgb, info } = await sharp(normalizedBuf)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const blob = new Blob([new Uint8Array(normalizedBuf)], { type: 'image/png' });
    const rawImage = await RawImage.fromBlob(blob);
    const { pixel_values } = await processor(rawImage);
    const { output } = await model({ input: pixel_values });

    // Extract mask tensor [1, 1, H, W] -> uint8 greyscale -> resize to original W×H
    const maskData = output.data as Float32Array;
    const dims = output.dims as number[];
    const maskH = dims[dims.length - 2] ?? 1024;
    const maskW = dims[dims.length - 1] ?? 1024;

    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < maskData.length; i += 1) {
      const v = maskData[i]!;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const range = maxV - minV || 1;
    const maskBytes = Buffer.alloc(maskW * maskH);
    for (let i = 0; i < maskBytes.length; i += 1) {
      maskBytes[i] = Math.max(0, Math.min(255, Math.round(((maskData[i]! - minV) / range) * 255)));
    }

    const resizedAlpha = await sharp(maskBytes, {
      raw: { width: maskW, height: maskH, channels: 1 },
    })
      .resize(info.width, info.height, { fit: 'fill', kernel: 'cubic' })
      .raw()
      .toBuffer();

    const outPng = await sharp(origRgb, {
      raw: { width: info.width, height: info.height, channels: 3 },
    })
      .joinChannel(resizedAlpha, {
        raw: { width: info.width, height: info.height, channels: 1 },
      })
      .png({ compressionLevel: 8 })
      .toBuffer();

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-sem-fundo.png`,
      outPng,
      { width: info.width, height: info.height },
    );

    return {
      artifacts: [artifact],
      summary: `Fundo removido com IA local (${info.width} × ${info.height} px, PNG transparente).`,
    };
  },

  // #29 Aumentar resolução de imagem com IA (Swin2SR ONNX local)
  'image-upscale': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para ampliar.');

    const targetScale = String(ctx.params.scale ?? '2') === '4' ? 4 : 2;
    const { AutoModel, AutoProcessor, pipeline, RawImage } = await configureHfCache(ctx.engines.modelsDir);

    ctx.reportProgress(15, 'Carregando modelo de super-resolução (Swin2SR)…');
    const upscaler = await pipeline('image-to-image', 'Xenova/swin2SR-classical-sr-x2-64', {
      dtype: 'fp32',
      progress_callback: (info: { status?: string; progress?: number }) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          ctx.reportProgress(
            15 + info.progress * 0.4,
            `Baixando modelo Swin2SR (${Math.round(info.progress)}%)…`,
          );
        }
      },
    });

    ctx.reportProgress(60, 'Aplicando super-resolução neural…');
    const origMeta = await sharp(input.filePath).rotate().metadata();
    const origW = origMeta.width ?? 256;
    const origH = origMeta.height ?? 256;

    // Keep neural input bounded to <= 512px max edge so CPU inference stays responsive in 14GB RAM
    const capScale = Math.min(1, 512 / Math.max(origW, origH));
    const neuralInW = Math.max(16, Math.round(origW * capScale));
    const neuralInH = Math.max(16, Math.round(origH * capScale));

    const preppedPng = await sharp(input.filePath)
      .rotate()
      .resize(neuralInW, neuralInH, { fit: 'fill' })
      .removeAlpha()
      .png()
      .toBuffer();

    const rawIn = await RawImage.fromBlob(new Blob([new Uint8Array(preppedPng)], { type: 'image/png' }));
    const neuralOut = (await upscaler(rawIn)) as RawImage;

    // Convert RawImage output to PNG via sharp, scaling cleanly to exact targetScale (2x or 4x)
    const outChannels = neuralOut.channels as 1 | 2 | 3 | 4;
    const finalW = origW * targetScale;
    const finalH = origH * targetScale;

    let sharpOut = sharp(Buffer.from(neuralOut.data), {
      raw: { width: neuralOut.width, height: neuralOut.height, channels: outChannels },
    });

    if (neuralOut.width !== finalW || neuralOut.height !== finalH) {
      sharpOut = sharpOut
        .resize(finalW, finalH, { kernel: 'lanczos3', fit: 'fill' })
        .sharpen({ sigma: 0.7 });
    }

    const outPng = await sharpOut.png({ compressionLevel: 8 }).toBuffer();
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-${targetScale}x.png`,
      outPng,
      { width: finalW, height: finalH, scale: targetScale },
    );

    return {
      artifacts: [artifact],
      summary: `Ampliada ${targetScale}× com IA (${origW}×${origH} → ${finalW}×${finalH} px).`,
    };
  },

  // #30 Remover objetos de fotos (Pincel + LaMa ONNX / Difusão rápida)
  'image-remove-object': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma foto.');

    const maskDataUrl = String(ctx.params.maskDataUrl ?? '');
    if (!maskDataUrl.startsWith('data:image/')) {
      throw new Error('Pinte sobre o objeto que deseja remover antes de executar.');
    }

    const base64 = maskDataUrl.split(',')[1];
    if (!base64) throw new Error('Máscara de remoção inválida.');
    const maskBuffer = Buffer.from(base64, 'base64');
    const engineMode = String(ctx.params.engineMode ?? 'lama');

    let outPng: Buffer;
    let usedEngine = 'difusão harmônica';

    if (engineMode === 'lama') {
      try {
        outPng = await inpaintLamaOnnx(
          input.filePath,
          maskBuffer,
          ctx.engines.modelsDir,
          ctx.signal,
          (pct, msg) => ctx.reportProgress(pct, msg),
        );
        usedEngine = 'LaMa ONNX';
      } catch {
        ctx.reportProgress(60, 'Usando preenchimento instantâneo offline…');
        outPng = await inpaintHarmonicFast(input.filePath, maskBuffer);
      }
    } else {
      ctx.reportProgress(40, 'Removendo objeto e reconstruindo fundo…');
      outPng = await inpaintHarmonicFast(input.filePath, maskBuffer);
    }

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-limpa.png`,
      outPng,
      { engine: usedEngine },
    );

    return {
      artifacts: [artifact],
      summary: `Objeto removido (${usedEngine}).`,
    };
  },

  // #49 Remover ruído de áudio (RNNoise neural via FFmpeg arnndn + fallback afftdn)
  'audio-denoise': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo de áudio.');

    const ffmpeg = await ctx.engines.getBinaryPath('ffmpeg');
    if (!ffmpeg) throw new Error('O motor FFmpeg não foi encontrado neste sistema.');

    const strength = String(ctx.params.strength ?? 'balanced');
    const meta = await probeMediaFile(ctx.engines, input.filePath, ctx.signal);

    ctx.reportProgress(15, 'Preparando rede neural RNNoise…');
    const modelPath = await ensureRnnoiseModel(ctx.engines.modelsDir, ctx.signal);

    let filter: string;
    let engineLabel: string;
    if (modelPath) {
      const mix = strength === 'strong' ? '1.0' : strength === 'light' ? '0.65' : '0.88';
      // Escape single quotes/colons safely in ffmpeg filter string
      const escapedModel = modelPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      filter = `highpass=f=70,arnndn=m='${escapedModel}':mix=${mix}`;
      engineLabel = 'RNNoise (rede neural)';
    } else {
      const nr = strength === 'strong' ? 22 : strength === 'light' ? 10 : 16;
      filter = `highpass=f=70,afftdn=nr=${nr}:nf=-30`;
      engineLabel = 'FFT adaptativo';
    }

    const ext = input.extension.toLowerCase();
    const outExt = ['mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(ext) ? ext : 'mp3';
    const outPath = path.join(ctx.workDir, `${stripExtension(input.name)}-sem-ruido.${outExt}`);
    const codecArgs =
      outExt === 'wav'
        ? ['-c:a', 'pcm_s16le']
        : outExt === 'flac'
          ? ['-c:a', 'flac']
          : outExt === 'm4a'
            ? ['-c:a', 'aac', '-b:a', '192k']
            : outExt === 'ogg'
              ? ['-c:a', 'libvorbis', '-q:a', '5']
              : ['-c:a', 'libmp3lame', '-b:a', '192k'];

    ctx.reportProgress(35, `Limpando ruído (${engineLabel})…`);
    await safeSpawnStreaming(
      ffmpeg,
      ['-y', '-hide_banner', '-i', input.filePath, '-af', filter, ...codecArgs, outPath],
      {
        signal: ctx.signal,
        onStderrLine: (line) => {
          const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
          if (m && meta.durationSec > 0) {
            const cur = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
            ctx.reportProgress(35 + Math.min(60, (cur / meta.durationSec) * 60), 'Limpando áudio…');
          }
        },
      },
    );

    const artifact = await ctx.storage.artifactFromPath(outPath);
    return {
      artifacts: [artifact],
      summary: `Ruído reduzido com ${engineLabel}.`,
    };
  },

  // #50 Transcrever áudio para texto (Whisper ONNX local)
  'audio-transcribe': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um áudio ou vídeo para transcrever.');

    const result = await runWhisperTranscription(ctx, input.filePath);
    const transcript = result.text || '(Nenhuma fala detectada neste áudio.)';

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-transcricao.txt`,
      transcript,
      { chunks: result.chunks, charCount: transcript.length },
    );
    artifact.textContent = transcript;

    return {
      artifacts: [artifact],
      summary: `Transcrição concluída (${result.chunks.length} trecho(s) · ${transcript.length} caracteres).`,
    };
  },

  // #67 Gerar legendas automáticas para vídeos (Whisper ONNX → SRT/VTT)
  'video-auto-subtitles': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um vídeo ou áudio para legendar.');

    const format = String(ctx.params.format ?? 'srt') === 'vtt' ? 'vtt' : 'srt';
    const result = await runWhisperTranscription(ctx, input.filePath);

    const chunks =
      result.chunks.length > 0
        ? result.chunks
        : result.text
          ? [{ text: result.text, timestamp: [0, 4] as [number, number] }]
          : [];

    const blocks: string[] = [];
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i]!;
      const start = chunk.timestamp[0] ?? 0;
      const end = chunk.timestamp[1] ?? start + 3;
      const lineText = chunk.text.trim();
      if (!lineText) continue;

      if (format === 'vtt') {
        blocks.push(`${formatVttTime(start)} --> ${formatVttTime(end)}\n${lineText}`);
      } else {
        blocks.push(`${blocks.length + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${lineText}`);
      }
    }

    const content = format === 'vtt' ? `WEBVTT\n\n${blocks.join('\n\n')}\n` : `${blocks.join('\n\n')}\n`;
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.${format}`,
      content,
      { cueCount: blocks.length, format },
    );
    artifact.textContent = content;

    return {
      artifacts: [artifact],
      summary: `${blocks.length} legenda(s) gerada(s) em ${format.toUpperCase()} via Whisper local.`,
    };
  },
};
