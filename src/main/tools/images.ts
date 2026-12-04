import fs from 'node:fs/promises';
import convertHeic from 'heic-convert';
import sharp from 'sharp';
import type { ToolExecutor } from '../job-runner';
import { stripExtension } from '../security';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const imageExecutors: Record<string, ToolExecutor> = {
  // #22 Comprimir imagem sem perder muita qualidade
  'image-compress': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para comprimir.');

    const quality = Math.max(20, Math.min(95, Number(ctx.params.quality ?? 80)));
    ctx.reportProgress(30, 'Otimizando imagem…');

    const meta = await sharp(input.filePath).metadata();
    const pipeline = sharp(input.filePath).rotate();
    const fmt = (meta.format ?? input.extension).toLowerCase();

    let outExt = fmt === 'jpeg' ? 'jpg' : fmt;
    let outBuffer: Buffer;
    if (fmt === 'png') {
      outBuffer = await pipeline.png({ quality, compressionLevel: 9, palette: true }).toBuffer();
      outExt = 'png';
    } else if (fmt === 'webp') {
      outBuffer = await pipeline.webp({ quality, effort: 5 }).toBuffer();
      outExt = 'webp';
    } else if (fmt === 'avif') {
      outBuffer = await pipeline.avif({ quality }).toBuffer();
      outExt = 'avif';
    } else {
      outBuffer = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
      outExt = 'jpg';
    }

    const savedPct =
      input.sizeBytes > 0
        ? Math.max(0, Math.round(((input.sizeBytes - outBuffer.length) / input.sizeBytes) * 100))
        : 0;

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-otimizada.${outExt}`,
      outBuffer,
      { originalBytes: input.sizeBytes, compressedBytes: outBuffer.length, savedPct },
    );

    return {
      artifacts: [artifact],
      summary: `${formatBytes(input.sizeBytes)} → ${formatBytes(outBuffer.length)} (${savedPct}% menor)`,
    };
  },

  // #23 Redimensionar imagem
  'image-resize': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para redimensionar.');

    const width = Number(ctx.params.width ?? 1280);
    const height = Number(ctx.params.height ?? 0);
    const fitRaw = String(ctx.params.fit ?? 'inside');
    const fit = (['inside', 'cover', 'fill'].includes(fitRaw) ? fitRaw : 'inside') as
      | 'inside'
      | 'cover'
      | 'fill';

    if ((!width || width <= 0) && (!height || height <= 0)) {
      throw new Error('Informe largura ou altura maior que zero.');
    }

    ctx.reportProgress(35, 'Redimensionando…');
    const resized = sharp(input.filePath)
      .rotate()
      .resize({
        width: width > 0 ? Math.round(width) : undefined,
        height: height > 0 ? Math.round(height) : undefined,
        fit,
      });

    const { data, info } = await resized.toBuffer({ resolveWithObject: true });
    const outExt = info.format === 'jpeg' ? 'jpg' : info.format;
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-${info.width}x${info.height}.${outExt}`,
      data,
      { width: info.width, height: info.height },
    );

    return {
      artifacts: [artifact],
      summary: `Redimensionada para ${info.width} × ${info.height} px.`,
    };
  },

  // #24 Converter PNG → JPG
  'png-to-jpg': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem PNG.');

    const quality = Math.max(40, Math.min(100, Number(ctx.params.quality ?? 88)));
    const background = String(ctx.params.background ?? '#ffffff');

    ctx.reportProgress(40, 'Convertendo para JPG…');
    const outBuffer = await sharp(input.filePath)
      .rotate()
      .flatten({ background })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.jpg`,
      outBuffer,
    );
    return { artifacts: [artifact], summary: `Convertida para JPG (${formatBytes(outBuffer.length)}).` };
  },

  // #25 Converter JPG → PNG
  'jpg-to-png': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem JPG.');

    ctx.reportProgress(40, 'Convertendo para PNG…');
    const outBuffer = await sharp(input.filePath)
      .rotate()
      .png({ compressionLevel: 8 })
      .toBuffer();

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.png`,
      outBuffer,
    );
    return { artifacts: [artifact], summary: `Convertida para PNG (${formatBytes(outBuffer.length)}).` };
  },

  // #26 Converter HEIC → JPG
  'heic-to-jpg': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma foto HEIC ou HEIF.');

    const quality = Math.max(50, Math.min(100, Number(ctx.params.quality ?? 90)));
    ctx.reportProgress(30, 'Decodificando HEIC…');

    const inputBuffer = await fs.readFile(input.filePath);
    let jpegBytes: Buffer;
    try {
      const converted = await convertHeic({
        buffer: inputBuffer,
        format: 'JPEG',
        quality: quality / 100,
      });
      jpegBytes = Buffer.isBuffer(converted)
        ? converted
        : Buffer.from(new Uint8Array(converted));
    } catch {
      // Fallback if the file is actually a misnamed JPEG/PNG/HEIF supported by libvips
      jpegBytes = await sharp(inputBuffer)
        .rotate()
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
    }

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.jpg`,
      jpegBytes,
    );
    return { artifacts: [artifact], summary: `HEIC convertida para JPG (${formatBytes(jpegBytes.length)}).` };
  },

  // #27 Converter WEBP → PNG
  'webp-to-png': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem WEBP.');

    ctx.reportProgress(40, 'Convertendo para PNG…');
    const outBuffer = await sharp(input.filePath)
      .rotate()
      .png({ compressionLevel: 8 })
      .toBuffer();

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.png`,
      outBuffer,
    );
    return { artifacts: [artifact], summary: `WEBP convertida para PNG (${formatBytes(outBuffer.length)}).` };
  },

  // #28 Converter SVG → PNG
  'svg-to-png': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo SVG.');

    const density = Math.max(72, Math.min(1200, Number(ctx.params.density ?? 300)));
    ctx.reportProgress(40, `Rasterizando SVG (${density} DPI)…`);

    const { data, info } = await sharp(input.filePath, { density })
      .png({ compressionLevel: 8 })
      .toBuffer({ resolveWithObject: true });

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.png`,
      data,
      { width: info.width, height: info.height, density },
    );
    return {
      artifacts: [artifact],
      summary: `SVG exportado em PNG (${info.width} × ${info.height} px).`,
    };
  },

  // #63 Remover metadados de fotos (EXIF/IPTC/XMP)
  'image-strip-metadata': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para remover metadados.');

    ctx.reportProgress(30, 'Inspecionando e removendo metadados…');
    const before = await sharp(input.filePath).metadata();
    const removedFields: string[] = [];
    if (before.exif) removedFields.push('EXIF');
    if (before.icc) removedFields.push('ICC');
    if (before.iptc) removedFields.push('IPTC');
    if (before.xmp) removedFields.push('XMP');

    // Sharp strips all metadata by default unless .withMetadata() is called.
    // Calling .rotate() bakes orientation into pixels before stripping EXIF.
    const { data, info } = await sharp(input.filePath)
      .rotate()
      .toBuffer({ resolveWithObject: true });

    const outExt = info.format === 'jpeg' ? 'jpg' : info.format;
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-sem-metadados.${outExt}`,
      data,
      { removedFields },
    );

    const summary =
      removedFields.length > 0
        ? `Metadados removidos: ${removedFields.join(', ')}.`
        : 'Imagem limpa (nenhum bloco EXIF/XMP encontrado).';

    return { artifacts: [artifact], summary };
  },

  // #65 Adicionar marca-d'água em imagens
  'image-watermark': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem para aplicar marca-d’água.');

    const text = String(ctx.params.text ?? '© Universe').trim();
    if (!text) throw new Error('Informe o texto da marca-d’água.');

    const position = String(ctx.params.position ?? 'bottom-right');
    const opacity = Math.max(0.1, Math.min(1, Number(ctx.params.opacity ?? 45) / 100));

    ctx.reportProgress(35, 'Aplicando marca-d’água…');
    const oriented = sharp(input.filePath).rotate();
    const { data: baseBuf, info } = await oriented.toBuffer({ resolveWithObject: true });

    const width = info.width;
    const height = info.height;
    const fontSize = Math.max(16, Math.round(Math.min(width, height) * 0.048));
    const pad = Math.round(fontSize * 1.1);
    const safeText = escapeXml(text);

    let svgBody = '';
    if (position === 'tile') {
      const stepX = Math.max(160, Math.round(fontSize * safeText.length * 0.85));
      const stepY = Math.max(110, Math.round(fontSize * 3.2));
      const items: string[] = [];
      for (let y = -height * 0.2; y < height * 1.2; y += stepY) {
        for (let x = -width * 0.2; x < width * 1.2; x += stepX) {
          items.push(
            `<text x="${Math.round(x)}" y="${Math.round(y)}" transform="rotate(-24 ${Math.round(x)} ${Math.round(y)})" fill="rgba(255,255,255,${opacity.toFixed(2)})" stroke="rgba(0,0,0,${(opacity * 0.35).toFixed(2)})" stroke-width="1" font-family="sans-serif" font-weight="600" font-size="${fontSize}">${safeText}</text>`,
          );
        }
      }
      svgBody = items.join('');
    } else {
      let x = width - pad;
      let y = height - pad;
      let anchor = 'end';
      if (position === 'center') {
        x = Math.round(width / 2);
        y = Math.round(height / 2);
        anchor = 'middle';
      } else if (position === 'bottom-left') {
        x = pad;
        y = height - pad;
        anchor = 'start';
      } else if (position === 'top-right') {
        x = width - pad;
        y = pad + fontSize;
        anchor = 'end';
      }
      svgBody = `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="rgba(255,255,255,${opacity.toFixed(2)})" stroke="rgba(0,0,0,${(opacity * 0.45).toFixed(2)})" stroke-width="1.5" paint-order="stroke" font-family="sans-serif" font-weight="600" font-size="${fontSize}">${safeText}</text>`;
    }

    const overlaySvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svgBody}</svg>`,
    );

    const outExt = info.format === 'jpeg' ? 'jpg' : info.format;
    const outBuffer = await sharp(baseBuf)
      .composite([{ input: overlaySvg, top: 0, left: 0 }])
      .toBuffer();

    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-marca.${outExt}`,
      outBuffer,
    );

    return { artifacts: [artifact], summary: `Marca-d’água "${text}" aplicada.` };
  },
};
