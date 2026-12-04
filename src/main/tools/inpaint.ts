import fs from 'node:fs/promises';
import path from 'node:path';
import type * as OrtTypes from 'onnxruntime-node';
import sharp from 'sharp';

const LAMA_MODEL_URL =
  'https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx';

/**
 * Multi-scale harmonic diffusion inpainting (pure TypeScript, 100% offline, instant).
 * Works cleanly for removing text, spots, wires, and moderate objects with zero model download.
 */
export async function inpaintHarmonicFast(
  imagePath: string,
  maskPngBuffer: Buffer,
): Promise<Buffer> {
  const { data: imgRaw, info } = await sharp(imagePath)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const maskRaw = await sharp(maskPngBuffer)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .greyscale()
    .toColourspace('b-w')
    .raw()
    .toBuffer();

  // Build binary mask (dilated by 2px for clean edge transitions)
  const rawMask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    rawMask[i] = maskRaw[i]! > 32 ? 1 : 0;
  }

  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let hit = 0;
      for (let dy = -2; dy <= 2 && !hit; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -2; dx <= 2; dx += 1) {
          const nx = x + dx;
          if (nx >= 0 && nx < width && rawMask[ny * width + nx]) {
            hit = 1;
            break;
          }
        }
      }
      mask[y * width + x] = hit;
    }
  }

  // Work on a bounded working grid (max 512px) for fast multi-grid convergence, then blend into full-res
  const scale = Math.min(1, 512 / Math.max(width, height));
  const w = Math.max(8, Math.round(width * scale));
  const h = Math.max(8, Math.round(height * scale));

  const workImg = await sharp(imgRaw, { raw: { width, height, channels: 4 } })
    .resize(w, h, { fit: 'fill' })
    .raw()
    .toBuffer();

  const workMaskBuf = await sharp(Buffer.from(mask.map((v) => v * 255)), {
    raw: { width, height, channels: 1 },
  })
    .resize(w, h, { fit: 'fill' })
    .toColourspace('b-w')
    .raw()
    .toBuffer();

  const wMask = new Uint8Array(w * h);
  const maskedIndices: number[] = [];
  for (let i = 0; i < w * h; i += 1) {
    if (workMaskBuf[i]! > 32) {
      wMask[i] = 1;
      maskedIndices.push(i);
    }
  }

  if (maskedIndices.length === 0) {
    return sharp(imgRaw, { raw: { width, height, channels: 4 } }).png().toBuffer();
  }

  // Initialize masked pixels with average of boundary pixels
  const r = new Float32Array(w * h);
  const g = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i < w * h; i += 1) {
    r[i] = workImg[i * 4]!;
    g[i] = workImg[i * 4 + 1]!;
    b[i] = workImg[i * 4 + 2]!;
    if (!wMask[i]) {
      sumR += r[i]!;
      sumG += g[i]!;
      sumB += b[i]!;
      count += 1;
    }
  }

  const avgR = count > 0 ? sumR / count : 128;
  const avgG = count > 0 ? sumG / count : 128;
  const avgB = count > 0 ? sumB / count : 128;
  for (const idx of maskedIndices) {
    r[idx] = avgR;
    g[idx] = avgG;
    b[idx] = avgB;
  }

  // Gauss-Seidel SOR harmonic relaxation (smoothly propagates surrounding colors & gradients inward)
  const omega = 1.65;
  const iterations = Math.min(240, Math.max(80, Math.round(Math.sqrt(maskedIndices.length) * 3)));
  for (let iter = 0; iter < iterations; iter += 1) {
    for (let k = 0; k < maskedIndices.length; k += 1) {
      const idx = maskedIndices[k]!;
      const x = idx % w;
      const y = (idx - x) / w;
      let nr = 0;
      let ng = 0;
      let nb = 0;
      let nCount = 0;

      if (x > 0) {
        const l = idx - 1;
        nr += r[l]!;
        ng += g[l]!;
        nb += b[l]!;
        nCount += 1;
      }
      if (x < w - 1) {
        const ri = idx + 1;
        nr += r[ri]!;
        ng += g[ri]!;
        nb += b[ri]!;
        nCount += 1;
      }
      if (y > 0) {
        const u = idx - w;
        nr += r[u]!;
        ng += g[u]!;
        nb += b[u]!;
        nCount += 1;
      }
      if (y < h - 1) {
        const d = idx + w;
        nr += r[d]!;
        ng += g[d]!;
        nb += b[d]!;
        nCount += 1;
      }

      if (nCount > 0) {
        r[idx] = r[idx]! + omega * (nr / nCount - r[idx]!);
        g[idx] = g[idx]! + omega * (ng / nCount - g[idx]!);
        b[idx] = b[idx]! + omega * (nb / nCount - b[idx]!);
      }
    }
  }

  const outWork = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    outWork[i * 4] = Math.max(0, Math.min(255, Math.round(r[i]!)));
    outWork[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g[i]!)));
    outWork[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b[i]!)));
    outWork[i * 4 + 3] = 255;
  }

  const upscaledFill = await sharp(outWork, { raw: { width: w, height: h, channels: 4 } })
    .resize(width, height, { fit: 'fill', kernel: 'cubic' })
    .raw()
    .toBuffer();

  // Feathered alpha composite: untouched pixels keep 100% original crisp data
  const softMask = await sharp(Buffer.from(mask.map((v) => v * 255)), {
    raw: { width, height, channels: 1 },
  })
    .blur(1.5)
    .toColourspace('b-w')
    .raw()
    .toBuffer();

  const finalRaw = Buffer.from(imgRaw);
  for (let i = 0; i < width * height; i += 1) {
    const alpha = softMask[i]! / 255;
    if (alpha <= 0.004) continue;
    const inv = 1 - alpha;
    finalRaw[i * 4] = Math.round(finalRaw[i * 4]! * inv + upscaledFill[i * 4]! * alpha);
    finalRaw[i * 4 + 1] = Math.round(finalRaw[i * 4 + 1]! * inv + upscaledFill[i * 4 + 1]! * alpha);
    finalRaw[i * 4 + 2] = Math.round(finalRaw[i * 4 + 2]! * inv + upscaledFill[i * 4 + 2]! * alpha);
  }

  return sharp(finalRaw, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function ensureLamaModel(
  modelsDir: string,
  signal: AbortSignal,
  onProgress: (pct: number, msg: string) => void,
): Promise<string> {
  const lamaDir = path.join(modelsDir, 'lama');
  const modelPath = path.join(lamaDir, 'lama_fp32.onnx');
  try {
    const stat = await fs.stat(modelPath);
    if (stat.size > 10_000_000) return modelPath;
  } catch {
    // download on demand
  }

  await fs.mkdir(lamaDir, { recursive: true });
  onProgress(15, 'Baixando modelo neural LaMa ONNX (apenas no 1º uso)…');

  const res = await fetch(LAMA_MODEL_URL, { signal, redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} ao baixar modelo LaMa.`);
  }

  const total = Number(res.headers.get('content-length') ?? 0);
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    received += value.byteLength;
    if (total > 0) {
      const pct = 15 + (received / total) * 45;
      onProgress(pct, `Baixando LaMa ONNX (${Math.round((received / total) * 100)}%)…`);
    }
  }

  const tmpPath = `${modelPath}.tmp`;
  await fs.writeFile(tmpPath, Buffer.concat(chunks));
  await fs.rename(tmpPath, modelPath);
  return modelPath;
}

/**
 * Neural LaMa ONNX inpainting (512x512 inference composited with feathered alpha onto full-res original).
 */
export async function inpaintLamaOnnx(
  imagePath: string,
  maskPngBuffer: Buffer,
  modelsDir: string,
  signal: AbortSignal,
  onProgress: (pct: number, msg: string) => void,
): Promise<Buffer> {
  const modelPath = await ensureLamaModel(modelsDir, signal, onProgress);

  onProgress(65, 'Executando inpainting neural (LaMa)…');
  const { data: origRaw, info } = await sharp(imagePath)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const SIZE = 512;
  const img512 = await sharp(origRaw, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize(SIZE, SIZE, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const mask512 = await sharp(maskPngBuffer)
    .resize(SIZE, SIZE, { fit: 'fill' })
    .removeAlpha()
    .greyscale()
    .toColourspace('b-w')
    .raw()
    .toBuffer();

  // Prepare NCHW float32 tensors [1, 3, 512, 512] and [1, 1, 512, 512]
  const imgTensorData = new Float32Array(3 * SIZE * SIZE);
  const maskTensorData = new Float32Array(SIZE * SIZE);
  const area = SIZE * SIZE;
  for (let i = 0; i < area; i += 1) {
    imgTensorData[i] = img512[i * 3]! / 255;
    imgTensorData[area + i] = img512[i * 3 + 1]! / 255;
    imgTensorData[area * 2 + i] = img512[i * 3 + 2]! / 255;
    maskTensorData[i] = mask512[i]! > 32 ? 1.0 : 0.0;
  }

  // Carregado sob demanda: evita que uma falha da DLL nativa impeça o app de abrir.
  const ort: typeof OrtTypes = await import('onnxruntime-node');
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
  });

  const feeds: Record<string, OrtTypes.Tensor> = {
    [session.inputNames[0] ?? 'image']: new ort.Tensor('float32', imgTensorData, [1, 3, SIZE, SIZE]),
    [session.inputNames[1] ?? 'mask']: new ort.Tensor('float32', maskTensorData, [1, 1, SIZE, SIZE]),
  };

  const results = await session.run(feeds);
  const outTensor = results[session.outputNames[0] ?? 'output'];
  if (!outTensor) {
    throw new Error('Modelo LaMa não retornou tensor de saída.');
  }

  const outData = outTensor.data as Float32Array;
  const maxVal = outData.reduce((m, v) => (v > m ? v : m), 0);
  const scaleOut = maxVal <= 1.5 ? 255 : 1;

  const predRgba = Buffer.alloc(area * 4);
  for (let i = 0; i < area; i += 1) {
    predRgba[i * 4] = Math.max(0, Math.min(255, Math.round(outData[i]! * scaleOut)));
    predRgba[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(outData[area + i]! * scaleOut)));
    predRgba[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(outData[area * 2 + i]! * scaleOut)));
    predRgba[i * 4 + 3] = 255;
  }

  onProgress(88, 'Mesclando resultado em resolução original…');
  const fullPred = await sharp(predRgba, { raw: { width: SIZE, height: SIZE, channels: 4 } })
    .resize(info.width, info.height, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();

  const softMask = await sharp(maskPngBuffer)
    .resize(info.width, info.height, { fit: 'fill' })
    .removeAlpha()
    .greyscale()
    .toColourspace('b-w')
    .blur(2)
    .raw()
    .toBuffer();

  const finalRaw = Buffer.from(origRaw);
  for (let i = 0; i < info.width * info.height; i += 1) {
    const a = softMask[i]! / 255;
    if (a <= 0.01) continue;
    const inv = 1 - a;
    finalRaw[i * 4] = Math.round(finalRaw[i * 4]! * inv + fullPred[i * 4]! * a);
    finalRaw[i * 4 + 1] = Math.round(finalRaw[i * 4 + 1]! * inv + fullPred[i * 4 + 1]! * a);
    finalRaw[i * 4 + 2] = Math.round(finalRaw[i * 4 + 2]! * inv + fullPred[i * 4 + 2]! * a);
  }

  return sharp(finalRaw, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}
