import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import type { Artifact } from '@shared/types';
import type { ToolExecutor } from '../job-runner';
import { safeExecFile, stripExtension } from '../security';

const PAGE_DIMS: Record<string, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

function sanitizeWinAnsi(text: string): string {
  // Replace non-WinAnsi characters safely while preserving Portuguese Latin-1 accents
  return text.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ');
}

function wrapLine(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function renderTextToPdfBuffer(
  text: string,
  options: { fontSize: number; pageSize: 'a4' | 'letter' },
): Promise<Buffer> {
  const [pageW, pageH] = PAGE_DIMS[options.pageSize] ?? PAGE_DIMS.a4!;
  const margin = 52;
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const lineHeight = options.fontSize * 1.45;
  const usableWidth = pageW - margin * 2;
  const approxCharWidth = options.fontSize * 0.54;
  const maxChars = Math.max(20, Math.floor(usableWidth / approxCharWidth));

  const rawLines = sanitizeWinAnsi(text).split(/\r?\n/);
  const wrapped: string[] = [];
  for (const raw of rawLines) {
    if (raw.trim() === '') {
      wrapped.push('');
    } else {
      wrapped.push(...wrapLine(raw, maxChars));
    }
  }

  let page = pdfDoc.addPage([pageW, pageH]);
  let y = pageH - margin - options.fontSize;

  for (const line of wrapped) {
    if (y < margin) {
      page = pdfDoc.addPage([pageW, pageH]);
      y = pageH - margin - options.fontSize;
    }
    if (line.length > 0) {
      page.drawText(line, {
        x: margin,
        y,
        size: options.fontSize,
        font,
        color: rgb(0.11, 0.11, 0.12),
      });
    }
    y -= lineHeight;
  }

  return Buffer.from(await pdfDoc.save());
}

function parsePageRanges(rangesSpec: string, totalPages: number): number[][] {
  const segments = rangesSpec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    throw new Error('Informe ao menos um intervalo válido (ex: 1-3, 4-5).');
  }

  const groups: number[][] = [];
  for (const seg of segments) {
    if (seg.includes('-')) {
      const [startStr, endStr] = seg.split('-').map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end > totalPages ||
        start > end
      ) {
        throw new Error(`Intervalo inválido "${seg}" para um PDF de ${totalPages} páginas.`);
      }
      const pages: number[] = [];
      for (let p = start; p <= end; p += 1) pages.push(p - 1);
      groups.push(pages);
    } else {
      const p = Number(seg);
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        throw new Error(`Página inválida "${seg}" para um PDF de ${totalPages} páginas.`);
      }
      groups.push([p - 1]);
    }
  }
  return groups;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const pdfExecutors: Record<string, ToolExecutor> = {
  // #7 JPG/PNG → PDF
  'image-to-pdf': async (ctx) => {
    const inputs = ctx.artifacts.filter((a) => Boolean(a.filePath));
    if (inputs.length === 0) throw new Error('Adicione pelo menos uma imagem.');

    const pageSize = String(ctx.params.pageSize ?? 'fit');
    const margin = Math.max(0, Math.min(72, Number(ctx.params.margin ?? 16)));
    const pdfDoc = await PDFDocument.create();

    for (let i = 0; i < inputs.length; i += 1) {
      const imgArt = inputs[i]!;
      ctx.reportProgress(15 + ((i + 1) / inputs.length) * 70, `Processando ${imgArt.name}…`);

      const pngBuf = await sharp(imgArt.filePath!).rotate().png().toBuffer();
      const embedded = await pdfDoc.embedPng(pngBuf);
      const imgW = embedded.width;
      const imgH = embedded.height;

      if (pageSize === 'fit') {
        const page = pdfDoc.addPage([imgW + margin * 2, imgH + margin * 2]);
        page.drawImage(embedded, { x: margin, y: margin, width: imgW, height: imgH });
      } else {
        const [pw, ph] = PAGE_DIMS[pageSize] ?? PAGE_DIMS.a4!;
        const page = pdfDoc.addPage([pw, ph]);
        const maxW = pw - margin * 2;
        const maxH = ph - margin * 2;
        const scale = Math.min(maxW / imgW, maxH / imgH);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        page.drawImage(embedded, {
          x: (pw - drawW) / 2,
          y: (ph - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }
    }

    const pdfBytes = Buffer.from(await pdfDoc.save());
    const baseName = inputs.length === 1 ? stripExtension(inputs[0]!.name) : 'imagens-combinadas';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.pdf`, pdfBytes, {
      pageCount: inputs.length,
    });
    return { artifacts: [artifact], summary: `PDF criado com ${inputs.length} página(s).` };
  },

  // #8 PDF → JPG/PNG
  'pdf-to-image': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para converter em imagens.');

    const format = String(ctx.params.format ?? 'png') === 'jpg' ? 'jpg' : 'png';
    const dpi = Math.max(72, Math.min(300, Number(ctx.params.dpi ?? 150)));
    const pdftoppm = await ctx.engines.getBinaryPath('pdftoppm');
    if (!pdftoppm) {
      throw new Error(
        'O motor Poppler (pdftoppm) não foi encontrado neste sistema. Instale poppler-utils para exportar páginas PDF como imagem.',
      );
    }

    ctx.reportProgress(25, `Renderizando páginas (${dpi} DPI)…`);
    const prefix = path.join(ctx.workDir, `${stripExtension(input.name)}-pagina`);
    const formatFlag = format === 'jpg' ? '-jpeg' : '-png';

    await safeExecFile(pdftoppm, [formatFlag, '-r', String(dpi), input.filePath, prefix], {
      signal: ctx.signal,
    });

    const files = (await fs.readdir(ctx.workDir))
      .filter((f) => f.endsWith(`.${format}`) || (format === 'jpg' && f.endsWith('.jpeg')))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    if (files.length === 0) {
      throw new Error('Nenhuma página foi gerada a partir deste PDF.');
    }

    const outputs: Artifact[] = [];
    for (const file of files) {
      outputs.push(await ctx.storage.artifactFromPath(path.join(ctx.workDir, file)));
    }

    return {
      artifacts: outputs,
      summary: `${outputs.length} página(s) exportada(s) em ${format.toUpperCase()} (${dpi} DPI).`,
    };
  },

  // #9 HTML → PDF
  'html-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input) throw new Error('Selecione um arquivo HTML ou cole código HTML.');

    const html =
      typeof input.textContent === 'string'
        ? input.textContent
        : input.filePath
          ? await fs.readFile(input.filePath, 'utf8')
          : '';

    if (!html.trim()) throw new Error('O conteúdo HTML está vazio.');

    const pageSize = String(ctx.params.pageSize ?? 'A4') === 'Letter' ? 'Letter' : 'A4';
    const landscape = Boolean(ctx.params.landscape);
    const printBackground = ctx.params.printBackground !== false;

    ctx.reportProgress(35, 'Renderizando HTML em PDF…');
    let pdfBuffer: Buffer;
    if (ctx.renderHtmlToPdf) {
      pdfBuffer = await ctx.renderHtmlToPdf(html, { pageSize, landscape, printBackground });
    } else {
      // Deterministic headless fallback for non-Electron Node test environments
      const plainText = html
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
      pdfBuffer = await renderTextToPdfBuffer(plainText || 'Documento HTML', {
        fontSize: 11,
        pageSize: pageSize === 'Letter' ? 'letter' : 'a4',
      });
    }

    const baseName = input.name ? stripExtension(input.name) : 'documento';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.pdf`, pdfBuffer);
    return { artifacts: [artifact], summary: `HTML convertido em PDF (${pageSize}).` };
  },

  // #10 TXT → PDF
  'txt-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input) throw new Error('Selecione um arquivo TXT ou informe o texto.');

    const text =
      typeof input.textContent === 'string'
        ? input.textContent
        : input.filePath
          ? await fs.readFile(input.filePath, 'utf8')
          : '';

    const fontSize = Math.max(8, Math.min(20, Number(ctx.params.fontSize ?? 11)));
    const pageSize = String(ctx.params.pageSize ?? 'a4') === 'letter' ? 'letter' : 'a4';

    ctx.reportProgress(40, 'Formatando páginas…');
    const pdfBuffer = await renderTextToPdfBuffer(text, { fontSize, pageSize });
    const baseName = input.name ? stripExtension(input.name) : 'texto';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.pdf`, pdfBuffer);

    return { artifacts: [artifact], summary: `TXT convertido em PDF (${pageSize.toUpperCase()}).` };
  },

  // #11 Juntar vários PDFs em um só
  'pdf-merge': async (ctx) => {
    const inputs = ctx.artifacts.filter((a) => Boolean(a.filePath));
    if (inputs.length < 2) {
      throw new Error('Selecione pelo menos 2 arquivos PDF para juntar.');
    }

    const merged = await PDFDocument.create();
    let totalPages = 0;

    for (let i = 0; i < inputs.length; i += 1) {
      const item = inputs[i]!;
      ctx.reportProgress(15 + ((i + 1) / inputs.length) * 70, `Unindo ${item.name}…`);
      const bytes = await fs.readFile(item.filePath!);
      const doc = await PDFDocument.load(bytes);
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      for (const page of copied) merged.addPage(page);
      totalPages += copied.length;
    }

    const outBytes = Buffer.from(await merged.save());
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'pdfs-unidos.pdf', outBytes, {
      pageCount: totalPages,
      mergedFiles: inputs.length,
    });

    return {
      artifacts: [artifact],
      summary: `${inputs.length} PDFs unidos em um documento de ${totalPages} páginas.`,
    };
  },

  // #12 Dividir PDF em vários arquivos
  'pdf-split': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para dividir.');

    const srcBytes = await fs.readFile(input.filePath);
    const srcDoc = await PDFDocument.load(srcBytes);
    const totalPages = srcDoc.getPageCount();
    const mode = String(ctx.params.mode ?? 'every-page');

    const pageGroups: number[][] =
      mode === 'ranges'
        ? parsePageRanges(String(ctx.params.ranges ?? '1-1'), totalPages)
        : Array.from({ length: totalPages }, (_, idx) => [idx]);

    const stem = stripExtension(input.name);
    const outputs: Artifact[] = [];

    for (let i = 0; i < pageGroups.length; i += 1) {
      const indices = pageGroups[i]!;
      const partDoc = await PDFDocument.create();
      const copied = await partDoc.copyPages(srcDoc, indices);
      for (const p of copied) partDoc.addPage(p);
      const partBytes = Buffer.from(await partDoc.save());
      const label =
        indices.length === 1
          ? `pagina-${indices[0]! + 1}`
          : `paginas-${indices[0]! + 1}-${indices[indices.length - 1]! + 1}`;
      outputs.push(
        await ctx.storage.writeOutputFile(ctx.workDir, `${stem}-${label}.pdf`, partBytes, {
          pageCount: indices.length,
        }),
      );
      ctx.reportProgress(15 + ((i + 1) / pageGroups.length) * 80, `Gerando parte ${i + 1}…`);
    }

    return {
      artifacts: outputs,
      summary: `PDF dividido em ${outputs.length} arquivo(s).`,
    };
  },

  // #13 Comprimir PDF
  'pdf-compress': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para comprimir.');

    const levelRaw = String(ctx.params.level ?? 'ebook');
    const level = ['screen', 'ebook', 'printer'].includes(levelRaw) ? levelRaw : 'ebook';
    const gsPath = await ctx.engines.getBinaryPath('ghostscript');
    const outName = `${stripExtension(input.name)}-comprimido.pdf`;
    const outPath = path.join(ctx.workDir, outName);

    ctx.reportProgress(35, 'Comprimindo PDF…');
    if (gsPath) {
      await safeExecFile(
        gsPath,
        [
          '-sDEVICE=pdfwrite',
          '-dCompatibilityLevel=1.4',
          `-dPDFSETTINGS=/${level}`,
          '-dNOPAUSE',
          '-dQUIET',
          '-dBATCH',
          `-sOutputFile=${outPath}`,
          input.filePath,
        ],
        { signal: ctx.signal },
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
    }

    // Pure JS fallback when Ghostscript is absent
    const srcBytes = await fs.readFile(input.filePath);
    const doc = await PDFDocument.load(srcBytes);
    const saved = Buffer.from(await doc.save({ useObjectStreams: true }));
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, outName, saved);
    return {
      artifacts: [artifact],
      summary: `${formatBytes(input.sizeBytes)} → ${formatBytes(artifact.sizeBytes)} (otimização estrutural).`,
    };
  },

  // #14 Remover páginas de PDF
  'pdf-remove-pages': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF.');

    const removedPages = Array.isArray(ctx.params.removedPages)
      ? (ctx.params.removedPages as number[]).map(Number)
      : [];

    if (removedPages.length === 0) {
      throw new Error('Marque pelo menos uma página para remover.');
    }

    const srcBytes = await fs.readFile(input.filePath);
    const srcDoc = await PDFDocument.load(srcBytes);
    const total = srcDoc.getPageCount();
    const removeSet = new Set(removedPages.map((p) => p - 1));
    const keepIndices = Array.from({ length: total }, (_, idx) => idx).filter(
      (idx) => !removeSet.has(idx),
    );

    if (keepIndices.length === 0) {
      throw new Error('Não é possível remover todas as páginas do PDF.');
    }

    ctx.reportProgress(50, 'Reconstruindo PDF…');
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, keepIndices);
    for (const page of copied) outDoc.addPage(page);

    const outBytes = Buffer.from(await outDoc.save());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-editado.pdf`,
      outBytes,
      { remainingPages: keepIndices.length, removedCount: total - keepIndices.length },
    );

    return {
      artifacts: [artifact],
      summary: `${total - keepIndices.length} página(s) removida(s) · ${keepIndices.length} mantida(s).`,
    };
  },

  // #15 Reorganizar páginas de PDF
  'pdf-reorder-pages': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF.');

    const srcBytes = await fs.readFile(input.filePath);
    const srcDoc = await PDFDocument.load(srcBytes);
    const total = srcDoc.getPageCount();

    const pageOrder = Array.isArray(ctx.params.pageOrder)
      ? (ctx.params.pageOrder as number[]).map((p) => Number(p) - 1)
      : Array.from({ length: total }, (_, idx) => idx);

    if (pageOrder.length === 0 || pageOrder.some((i) => !Number.isInteger(i) || i < 0 || i >= total)) {
      throw new Error('Ordem de páginas inválida.');
    }

    ctx.reportProgress(50, 'Reorganizando páginas…');
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, pageOrder);
    for (const page of copied) outDoc.addPage(page);

    const outBytes = Buffer.from(await outDoc.save());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-reorganizado.pdf`,
      outBytes,
      { pageCount: pageOrder.length },
    );
    return { artifacts: [artifact], summary: `${pageOrder.length} página(s) reorganizada(s).` };
  },

  // #16 Girar páginas de PDF
  'pdf-rotate-pages': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF.');

    const srcBytes = await fs.readFile(input.filePath);
    const doc = await PDFDocument.load(srcBytes);
    const pages = doc.getPages();
    const rotations = (ctx.params.rotations as Record<string, number> | undefined) ?? {};
    const globalAngle = Number(ctx.params.globalAngle ?? 0);

    let rotatedCount = 0;
    for (let i = 0; i < pages.length; i += 1) {
      const page = pages[i]!;
      const delta = Number(rotations[String(i + 1)] ?? globalAngle ?? 0);
      if (delta % 360 !== 0) {
        const current = page.getRotation().angle;
        page.setRotation(degrees((current + delta) % 360));
        rotatedCount += 1;
      }
    }

    ctx.reportProgress(60, 'Salvando PDF girado…');
    const outBytes = Buffer.from(await doc.save());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-girado.pdf`,
      outBytes,
      { rotatedCount },
    );
    return {
      artifacts: [artifact],
      summary: rotatedCount > 0 ? `${rotatedCount} página(s) girada(s).` : 'Nenhuma rotação aplicada.',
    };
  },

  // #17 Adicionar assinatura a PDF
  'pdf-sign': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para assinar.');

    const signatureDataUrl = String(ctx.params.signatureDataUrl ?? '');
    if (!signatureDataUrl.startsWith('data:image/')) {
      throw new Error('Desenhe ou digite sua assinatura antes de aplicar.');
    }

    const base64Part = signatureDataUrl.split(',')[1];
    if (!base64Part) throw new Error('Dados da assinatura inválidos.');
    const rawSigBuffer = Buffer.from(base64Part, 'base64');
    const pngSigBuffer = await sharp(rawSigBuffer).png().toBuffer();

    const srcBytes = await fs.readFile(input.filePath);
    const doc = await PDFDocument.load(srcBytes);
    const pages = doc.getPages();
    const pageNumber = Math.max(1, Math.min(pages.length, Number(ctx.params.pageNumber ?? 1)));
    const page = pages[pageNumber - 1]!;

    // Normalized coordinates (0..1) from top-left UI space
    const normX = Math.max(0, Math.min(0.95, Number(ctx.params.x ?? 0.62)));
    const normY = Math.max(0, Math.min(0.95, Number(ctx.params.y ?? 0.8)));
    const normW = Math.max(0.05, Math.min(0.9, Number(ctx.params.width ?? 0.28)));
    const normH = Math.max(0.03, Math.min(0.5, Number(ctx.params.height ?? 0.1)));

    const { width: pageW, height: pageH } = page.getSize();
    const drawW = normW * pageW;
    const drawH = normH * pageH;
    const drawX = normX * pageW;
    const drawY = pageH - normY * pageH - drawH;

    ctx.reportProgress(55, 'Aplicando assinatura no PDF…');
    const sigImage = await doc.embedPng(pngSigBuffer);
    page.drawImage(sigImage, {
      x: drawX,
      y: Math.max(0, drawY),
      width: drawW,
      height: drawH,
    });

    const outBytes = Buffer.from(await doc.save());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-assinado.pdf`,
      outBytes,
      { signedPage: pageNumber },
    );

    return { artifacts: [artifact], summary: `Assinatura aplicada na página ${pageNumber}.` };
  },

  // #18 Proteger PDF com senha
  'pdf-protect': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para proteger.');

    const userPassword = String(ctx.params.userPassword ?? '');
    const ownerPassword = String(ctx.params.ownerPassword ?? '') || userPassword;
    if (!userPassword) {
      throw new Error('Defina uma senha de abertura para proteger o PDF.');
    }

    ctx.reportProgress(40, 'Criptografando PDF…');
    const srcBytes = await fs.readFile(input.filePath);
    const doc = await PDFDocument.load(srcBytes);
    await doc.encrypt({
      userPassword,
      ownerPassword,
      permissions: {
        printing: 'highResolution',
        modifying: false,
        copying: false,
        annotating: false,
        fillingForms: true,
        contentAccessibility: true,
        documentAssembly: false,
      },
    });

    const outBytes = Buffer.from(await doc.save({ useObjectStreams: false }));
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-protegido.pdf`,
      outBytes,
      { encrypted: true },
    );

    return { artifacts: [artifact], summary: 'PDF protegido com senha.' };
  },

  // #19 Remover senha de PDF (com autorização)
  'pdf-unlock': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF protegido.');

    const password = String(ctx.params.password ?? '');
    if (!password) {
      throw new Error('Informe a senha atual do PDF para removê-la.');
    }

    ctx.reportProgress(40, 'Desbloqueando PDF…');
    const outName = `${stripExtension(input.name)}-desbloqueado.pdf`;
    const srcBytes = await fs.readFile(input.filePath);

    try {
      const doc = await PDFDocument.load(srcBytes, { password });
      const cleanDoc = await PDFDocument.create();
      const copied = await cleanDoc.copyPages(doc, doc.getPageIndices());
      for (const page of copied) cleanDoc.addPage(page);
      const outBytes = Buffer.from(await cleanDoc.save());
      const artifact = await ctx.storage.writeOutputFile(ctx.workDir, outName, outBytes, {
        unlocked: true,
      });
      return { artifacts: [artifact], summary: 'Senha removida do PDF.' };
    } catch {
      const gsPath = await ctx.engines.getBinaryPath('ghostscript');
      if (!gsPath) {
        throw new Error('Senha incorreta ou criptografia não suportada.');
      }
      const outPath = path.join(ctx.workDir, outName);
      await safeExecFile(
        gsPath,
        [
          '-q',
          '-dNOPAUSE',
          '-dBATCH',
          '-sDEVICE=pdfwrite',
          `-sPDFPassword=${password}`,
          `-sOutputFile=${outPath}`,
          input.filePath,
        ],
        { signal: ctx.signal },
      );
      const artifact = await ctx.storage.artifactFromPath(outPath);
      return { artifacts: [artifact], summary: 'Senha removida do PDF.' };
    }
  },
};
