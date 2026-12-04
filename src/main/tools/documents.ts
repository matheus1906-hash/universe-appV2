import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PptxGenJS from 'pptxgenjs';
import type { ToolExecutionContext, ToolExecutor } from '../job-runner';
import { safeExecFile, stripExtension } from '../security';

interface PositionedTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ExtractedPdfPage {
  pageNumber: number;
  width: number;
  height: number;
  lines: PositionedTextItem[][];
  plainText: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeWinAnsi(text: string): string {
  return text.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ');
}

async function renderFallbackTextPdf(
  plainText: string,
  pageSize: 'A4' | 'Letter' = 'A4',
): Promise<Buffer> {
  const [pageW, pageH] = pageSize === 'Letter' ? [612, 792] : [595.28, 841.89];
  const margin = 50;
  const fontSize = 11;
  const lineHeight = fontSize * 1.45;
  const maxChars = Math.floor((pageW - margin * 2) / (fontSize * 0.54));

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  const rawLines = sanitizeWinAnsi(plainText).split(/\r?\n/);
  const lines: string[] = [];
  for (const raw of rawLines) {
    if (!raw.trim()) {
      lines.push('');
      continue;
    }
    const words = raw.split(/\s+/);
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin - fontSize;
  for (const line of lines) {
    if (y < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin - fontSize;
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.11, 0.11, 0.12) });
    }
    y -= lineHeight;
  }

  return Buffer.from(await doc.save());
}

async function renderHtmlOrFallback(
  ctx: ToolExecutionContext,
  html: string,
  fallbackPlainText: string,
  options?: { pageSize?: 'A4' | 'Letter'; landscape?: boolean },
): Promise<Buffer> {
  const pageSize = options?.pageSize ?? 'A4';
  if (ctx.renderHtmlToPdf) {
    return ctx.renderHtmlToPdf(html, {
      pageSize,
      landscape: options?.landscape ?? false,
      printBackground: true,
    });
  }
  return renderFallbackTextPdf(fallbackPlainText || 'Documento', pageSize);
}

/**
 * Runs LibreOffice headless with an isolated per-job user profile directory so
 * concurrent Batch conversions or an open desktop LibreOffice window never conflict.
 */
async function convertWithLibreOffice(
  ctx: ToolExecutionContext,
  inputPath: string,
  targetFormat: string,
  extraArgs: string[] = [],
): Promise<string | null> {
  const soffice = await ctx.engines.getBinaryPath('libreoffice');
  if (!soffice) return null;

  const profileDir = path.join(ctx.workDir, 'lo-profile');
  const outDir = path.join(ctx.workDir, 'lo-out');
  await fs.mkdir(profileDir, { recursive: true });
  await fs.mkdir(outDir, { recursive: true });

  const profileUrl = pathToFileURL(profileDir).href;
  await safeExecFile(
    soffice,
    [
      '--headless',
      '--nologo',
      '--nodefault',
      '--nofirststartwizard',
      `-env:UserInstallation=${profileUrl}`,
      ...extraArgs,
      '--convert-to',
      targetFormat,
      '--outdir',
      outDir,
      inputPath,
    ],
    { signal: ctx.signal, timeoutMs: 120_000 },
  );

  const ext = targetFormat.split(':')[0]!.toLowerCase();
  const files = (await fs.readdir(outDir)).filter((f) => f.toLowerCase().endsWith(`.${ext}`));
  if (files.length === 0) return null;
  return path.join(outDir, files[0]!);
}

/**
 * Extracts positioned text lines from every page of a PDF using pdfjs-dist legacy build
 * (100% pure Node.js, zero Python/worker dependency).
 */
async function extractPdfPages(filePath: string): Promise<ExtractedPdfPage[]> {
  const rawBytes = await fs.readFile(filePath);
  const loadingTask = getDocument({
    data: new Uint8Array(rawBytes),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
  });

  const pdf = await loadingTask.promise;
  const pages: ExtractedPdfPage[] = [];

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();

    const items: PositionedTextItem[] = [];
    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const text = rawItem.str.trim();
      if (!text) continue;
      const tx = rawItem.transform;
      items.push({
        text,
        x: Number(tx[4] ?? 0),
        y: Number(tx[5] ?? 0),
        width: Number(rawItem.width ?? 0),
        height: Math.abs(Number(rawItem.height ?? tx[0] ?? 12)) || 12,
      });
    }

    // Group items into horizontal lines (PDF y increases upward, so sort descending by y)
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: PositionedTextItem[][] = [];
    for (const item of items) {
      const tolerance = Math.max(4, item.height * 0.45);
      const existing = lines.find((line) => Math.abs(line[0]!.y - item.y) <= tolerance);
      if (existing) {
        existing.push(item);
      } else {
        lines.push([item]);
      }
    }

    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
    }

    const plainText = lines.map((line) => line.map((it) => it.text).join(' ')).join('\n');
    pages.push({
      pageNumber: p,
      width: viewport.width,
      height: viewport.height,
      lines,
      plainText,
    });
  }

  await pdf.destroy();
  return pages;
}

/**
 * Splits a positioned line into table columns whenever horizontal gap between tokens
 * exceeds a sensible column threshold.
 */
function lineToCells(line: PositionedTextItem[]): string[] {
  if (line.length === 0) return [];
  const cells: string[] = [];
  let current = line[0]!.text;
  let prevRight = line[0]!.x + line[0]!.width;

  for (let i = 1; i < line.length; i += 1) {
    const item = line[i]!;
    const gap = item.x - prevRight;
    const colThreshold = Math.max(14, item.height * 1.15);
    if (gap > colThreshold) {
      cells.push(current.trim());
      current = item.text;
    } else {
      current += ` ${item.text}`;
    }
    prevRight = Math.max(prevRight, item.x + item.width);
  }
  cells.push(current.trim());
  return cells;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

function resolveSafeZipPath(baseDir: string, relHref: string): string | null {
  const cleanHref = decodeURIComponent(relHref.split('#')[0]!.split('?')[0]!);
  const joined = path.posix.normalize(path.posix.join(baseDir, cleanHref)).replace(/^\/+/, '');
  if (!joined || joined.startsWith('..') || joined.includes('/../')) return null;
  return joined;
}

export const documentExecutors: Record<string, ToolExecutor> = {
  // #1 Word → PDF
  'word-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um documento Word (.docx, .doc, .odt, .rtf).');

    ctx.reportProgress(25, 'Convertendo documento para PDF…');
    const loOutput = await convertWithLibreOffice(ctx, input.filePath, 'pdf');
    if (loOutput) {
      const targetName = `${stripExtension(input.name)}.pdf`;
      const finalPath = path.join(ctx.workDir, targetName);
      await fs.copyFile(loOutput, finalPath);
      const artifact = await ctx.storage.artifactFromPath(finalPath);
      return { artifacts: [artifact], summary: 'Documento convertido para PDF com LibreOffice.' };
    }

    // Built-in pure-JS fallback for DOCX when LibreOffice isn't installed
    if (input.extension.toLowerCase() === 'docx') {
      ctx.reportProgress(45, 'Renderizando DOCX (motor interno)…');
      const { value: bodyHtml } = await mammoth.convertToHtml({ path: input.filePath });
      const { value: rawText } = await mammoth.extractRawText({ path: input.filePath });
      const styledHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; color: #1d1d1f; line-height: 1.55; margin: 44px; font-size: 14px; }
        h1, h2, h3 { letter-spacing: -0.02em; }
        table { border-collapse: collapse; width: 100%; margin: 14px 0; }
        td, th { border: 1px solid #d2d2d7; padding: 6px 10px; text-align: left; }
        img { max-width: 100%; height: auto; }
      </style></head><body>${bodyHtml}</body></html>`;
      const pdfBytes = await renderHtmlOrFallback(ctx, styledHtml, rawText);
      const artifact = await ctx.storage.writeOutputFile(
        ctx.workDir,
        `${stripExtension(input.name)}.pdf`,
        pdfBytes,
      );
      return { artifacts: [artifact], summary: 'DOCX convertido para PDF (motor interno).' };
    }

    throw new Error(
      'Instale o LibreOffice para converter arquivos .doc/.odt/.rtf (arquivos .docx funcionam sem instalação externa).',
    );
  },

  // #2 PDF → Word (.docx)
  'pdf-to-word': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para converter em Word.');

    const mode = String(ctx.params.mode ?? 'structured');
    if (mode === 'libreoffice') {
      ctx.reportProgress(30, 'Convertendo PDF → DOCX via LibreOffice…');
      const loOut = await convertWithLibreOffice(ctx, input.filePath, 'docx', [
        '--infilter=writer_pdf_import',
      ]);
      if (loOut) {
        const finalPath = path.join(ctx.workDir, `${stripExtension(input.name)}.docx`);
        await fs.copyFile(loOut, finalPath);
        const artifact = await ctx.storage.artifactFromPath(finalPath);
        return { artifacts: [artifact], summary: 'PDF convertido para Word (LibreOffice).' };
      }
    }

    ctx.reportProgress(30, 'Extraindo estrutura do PDF…');
    const pages = await extractPdfPages(input.filePath);
    const children: Paragraph[] = [];

    for (let i = 0; i < pages.length; i += 1) {
      const page = pages[i]!;
      const avgFontSize =
        page.lines.length > 0
          ? page.lines.reduce((s, l) => s + (l[0]?.height ?? 12), 0) / page.lines.length
          : 12;

      for (const line of page.lines) {
        const text = line.map((it) => it.text).join(' ').trim();
        if (!text) continue;
        const maxH = Math.max(...line.map((it) => it.height));
        const isHeading = maxH >= avgFontSize * 1.32 && text.length < 120;

        children.push(
          new Paragraph({
            heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
            spacing: { after: isHeading ? 160 : 100 },
            children: [
              new TextRun({
                text,
                size: Math.round(Math.max(18, Math.min(40, maxH * 1.8))),
                bold: isHeading,
              }),
            ],
          }),
        );
      }

      if (i < pages.length - 1) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      ctx.reportProgress(35 + ((i + 1) / Math.max(1, pages.length)) * 45, `Página ${i + 1}/${pages.length}…`);
    }

    if (children.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun('PDF sem camada de texto selecionável (use OCR na Onda 4 para PDFs escaneados).')],
        }),
      );
    }

    const doc = new Document({
      creator: 'Universe',
      sections: [{ children }],
    });

    const buffer = await Packer.toBuffer(doc);
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.docx`,
      buffer,
      { pageCount: pages.length },
    );

    return {
      artifacts: [artifact],
      summary: `DOCX editável gerado a partir de ${pages.length} página(s).`,
    };
  },

  // #3 Excel → PDF
  'excel-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma planilha Excel (.xlsx, .xls, .ods).');

    ctx.reportProgress(25, 'Convertendo planilha para PDF…');
    const loOutput = await convertWithLibreOffice(ctx, input.filePath, 'pdf');
    if (loOutput) {
      const finalPath = path.join(ctx.workDir, `${stripExtension(input.name)}.pdf`);
      await fs.copyFile(loOutput, finalPath);
      const artifact = await ctx.storage.artifactFromPath(finalPath);
      return { artifacts: [artifact], summary: 'Planilha convertida para PDF com LibreOffice.' };
    }

    if (input.extension.toLowerCase() === 'xlsx') {
      ctx.reportProgress(45, 'Renderizando XLSX (motor interno)…');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(input.filePath);

      const sectionsHtml: string[] = [];
      const plainLines: string[] = [];

      wb.eachSheet((sheet) => {
        const rowsHtml: string[] = [];
        plainLines.push(`=== ${sheet.name} ===`);
        sheet.eachRow((row, rowIdx) => {
          const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
          const cells = vals.map((v) => {
            if (v === null || v === undefined) return '';
            if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
            return String(v);
          });
          plainLines.push(cells.join(' | '));
          const tag = rowIdx === 1 ? 'th' : 'td';
          rowsHtml.push(
            `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`,
          );
        });
        sectionsHtml.push(
          `<section class="sheet"><h2>${escapeHtml(sheet.name)}</h2><table>${rowsHtml.join('')}</table></section>`,
        );
      });

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; color: #1d1d1f; margin: 28px; font-size: 12px; }
        h2 { font-size: 16px; margin: 0 0 10px; }
        .sheet { page-break-after: always; }
        .sheet:last-child { page-break-after: auto; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #d2d2d7; padding: 5px 8px; text-align: left; }
        th { background: #f2f2f7; font-weight: 600; }
      </style></head><body>${sectionsHtml.join('')}</body></html>`;

      const pdfBytes = await renderHtmlOrFallback(ctx, html, plainLines.join('\n'), {
        landscape: true,
      });
      const artifact = await ctx.storage.writeOutputFile(
        ctx.workDir,
        `${stripExtension(input.name)}.pdf`,
        pdfBytes,
      );
      return { artifacts: [artifact], summary: 'XLSX convertido para PDF (motor interno).' };
    }

    throw new Error('Instale o LibreOffice para converter arquivos .xls/.ods.');
  },

  // #4 PDF → Excel (.xlsx)
  'pdf-to-excel': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para extrair para Excel.');

    const sheetMode = String(ctx.params.sheetMode ?? 'per-page');
    ctx.reportProgress(25, 'Extraindo tabelas e linhas do PDF…');
    const pages = await extractPdfPages(input.filePath);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Universe';
    workbook.created = new Date();

    let totalRows = 0;

    const styleSheet = (sheet: ExcelJS.Worksheet, rowCount: number, colCount: number) => {
      if (rowCount > 0) {
        const header = sheet.getRow(1);
        header.font = { bold: true, color: { argb: 'FF1D1D1F' } };
        header.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF2F2F7' },
        };
      }
      for (let c = 1; c <= colCount; c += 1) {
        let maxLen = 10;
        sheet.eachRow((r) => {
          const val = r.getCell(c).value;
          maxLen = Math.max(maxLen, Math.min(48, String(val ?? '').length + 3));
        });
        sheet.getColumn(c).width = maxLen;
      }
    };

    if (sheetMode === 'single') {
      const sheet = workbook.addWorksheet('Dados', { views: [{ state: 'frozen', ySplit: 1 }] });
      let maxCols = 1;
      for (const page of pages) {
        for (const line of page.lines) {
          const cells = lineToCells(line);
          if (cells.length === 0) continue;
          maxCols = Math.max(maxCols, cells.length);
          sheet.addRow(cells);
          totalRows += 1;
        }
      }
      styleSheet(sheet, totalRows, maxCols);
    } else {
      for (const page of pages) {
        const sheet = workbook.addWorksheet(`Página ${page.pageNumber}`, {
          views: [{ state: 'frozen', ySplit: 1 }],
        });
        let pageRows = 0;
        let maxCols = 1;
        for (const line of page.lines) {
          const cells = lineToCells(line);
          if (cells.length === 0) continue;
          maxCols = Math.max(maxCols, cells.length);
          sheet.addRow(cells);
          pageRows += 1;
          totalRows += 1;
        }
        styleSheet(sheet, pageRows, maxCols);
      }
    }

    ctx.reportProgress(80, 'Gerando arquivo XLSX…');
    const outBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.xlsx`,
      outBuffer,
      { pageCount: pages.length, rowCount: totalRows },
    );

    return {
      artifacts: [artifact],
      summary: `${totalRows} linha(s) extraída(s) de ${pages.length} página(s) para Excel.`,
    };
  },

  // #5 PowerPoint → PDF
  'ppt-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma apresentação (.pptx, .ppt, .odp).');

    ctx.reportProgress(25, 'Convertendo apresentação para PDF…');
    const loOutput = await convertWithLibreOffice(ctx, input.filePath, 'pdf');
    if (loOutput) {
      const finalPath = path.join(ctx.workDir, `${stripExtension(input.name)}.pdf`);
      await fs.copyFile(loOutput, finalPath);
      const artifact = await ctx.storage.artifactFromPath(finalPath);
      return { artifacts: [artifact], summary: 'Apresentação convertida para PDF com LibreOffice.' };
    }

    // Pure-JS PPTX slide text fallback when LibreOffice isn't installed
    if (input.extension.toLowerCase() === 'pptx') {
      const zip = new AdmZip(input.filePath);
      const slideEntries = zip
        .getEntries()
        .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName))
        .sort((a, b) => a.entryName.localeCompare(b.entryName, undefined, { numeric: true }));

      const slidesHtml: string[] = [];
      const plainSlides: string[] = [];

      for (let i = 0; i < slideEntries.length; i += 1) {
        const xml = slideEntries[i]!.getData().toString('utf8');
        const texts = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((m) =>
          decodeXmlEntities(m[1] ?? '').trim(),
        );
        const nonEmpty = texts.filter(Boolean);
        plainSlides.push(`Slide ${i + 1}\n${nonEmpty.join('\n')}`);
        const heading = nonEmpty[0] ? `<h1>${escapeHtml(nonEmpty[0])}</h1>` : '';
        const rest = nonEmpty
          .slice(1)
          .map((t) => `<p>${escapeHtml(t)}</p>`)
          .join('');
        slidesHtml.push(`<section class="slide">${heading}${rest}</section>`);
      }

      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; color: #1d1d1f; }
        .slide { padding: 48px 56px; min-height: 85vh; page-break-after: always; }
        .slide:last-child { page-break-after: auto; }
        h1 { font-size: 28px; letter-spacing: -0.02em; margin-bottom: 18px; }
        p { font-size: 16px; line-height: 1.5; margin: 8px 0; }
      </style></head><body>${slidesHtml.join('')}</body></html>`;

      const pdfBytes = await renderHtmlOrFallback(ctx, html, plainSlides.join('\n\n'), {
        landscape: true,
      });
      const artifact = await ctx.storage.writeOutputFile(
        ctx.workDir,
        `${stripExtension(input.name)}.pdf`,
        pdfBytes,
      );
      return {
        artifacts: [artifact],
        summary: `PPTX convertido para PDF (${slideEntries.length} slides).`,
      };
    }

    throw new Error('Instale o LibreOffice para converter arquivos .ppt/.odp.');
  },

  // #6 PDF → PowerPoint (.pptx)
  'pdf-to-ppt': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um PDF para converter em PowerPoint.');

    const requestedMode = String(ctx.params.mode ?? 'visual');
    const pdftoppm = await ctx.engines.getBinaryPath('pdftoppm');
    const useVisual = requestedMode === 'visual' && Boolean(pdftoppm);

    ctx.reportProgress(20, 'Analisando páginas do PDF…');
    const pages = await extractPdfPages(input.filePath);

    const pptx = new PptxGenJS();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.author = 'Universe';
    pptx.title = stripExtension(input.name);

    if (useVisual && pdftoppm) {
      const imgDir = path.join(ctx.workDir, 'slides-img');
      await fs.mkdir(imgDir, { recursive: true });
      const prefix = path.join(imgDir, 'slide');
      ctx.reportProgress(35, 'Renderizando páginas em alta nitidez…');
      await safeExecFile(pdftoppm, ['-png', '-r', '150', input.filePath, prefix], {
        signal: ctx.signal,
      });

      const slideFiles = (await fs.readdir(imgDir))
        .filter((f) => f.endsWith('.png'))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      for (let i = 0; i < slideFiles.length; i += 1) {
        const slide = pptx.addSlide();
        slide.addImage({
          path: path.join(imgDir, slideFiles[i]!),
          x: 0,
          y: 0,
          w: '100%',
          h: '100%',
          sizing: { type: 'contain', w: 13.33, h: 7.5 },
        });
        const notes = pages[i]?.plainText?.trim();
        if (notes) slide.addNotes(notes);
        ctx.reportProgress(55 + ((i + 1) / Math.max(1, slideFiles.length)) * 35, `Montando slide ${i + 1}…`);
      }
    } else {
      for (let i = 0; i < pages.length; i += 1) {
        const page = pages[i]!;
        const slide = pptx.addSlide();
        const textLines = page.lines.map((l) => l.map((it) => it.text).join(' ').trim()).filter(Boolean);
        const title = textLines[0] ?? `Slide ${i + 1}`;
        const body = textLines.slice(1).join('\n');

        slide.addText(title, {
          x: 0.6,
          y: 0.5,
          w: 12.1,
          h: 0.9,
          fontSize: 24,
          bold: true,
          color: '1D1D1F',
        });
        if (body) {
          slide.addText(body, {
            x: 0.6,
            y: 1.5,
            w: 12.1,
            h: 5.5,
            fontSize: 15,
            color: '3A3A3C',
            valign: 'top',
          });
        }
        ctx.reportProgress(40 + ((i + 1) / Math.max(1, pages.length)) * 45, `Montando slide ${i + 1}…`);
      }
    }

    const outBuffer = Buffer.from((await pptx.write({ outputType: 'nodebuffer' })) as Buffer);
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.pptx`,
      outBuffer,
      { slideCount: pages.length, mode: useVisual ? 'visual' : 'editable' },
    );

    return {
      artifacts: [artifact],
      summary: `Apresentação PPTX gerada com ${pages.length} slide(s).`,
    };
  },

  // #69 EPUB → PDF
  'epub-to-pdf': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo EPUB.');

    const pageSize = String(ctx.params.pageSize ?? 'A4') === 'Letter' ? 'Letter' : 'A4';
    const fontSize = Math.max(11, Math.min(22, Number(ctx.params.fontSize ?? 15)));

    ctx.reportProgress(20, 'Lendo estrutura do livro EPUB…');
    const zip = new AdmZip(input.filePath);

    // 1. Locate OPF package from META-INF/container.xml
    const containerEntry = zip.getEntry('META-INF/container.xml');
    if (!containerEntry) {
      throw new Error('Arquivo EPUB inválido: META-INF/container.xml ausente.');
    }
    const containerXml = containerEntry.getData().toString('utf8');
    const rootfileMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
    const opfPath = rootfileMatch?.[1];
    if (!opfPath) {
      throw new Error('Arquivo EPUB inválido: pacote OPF não encontrado.');
    }

    const opfEntry = zip.getEntry(opfPath);
    if (!opfEntry) {
      throw new Error(`Pacote OPF ausente dentro do EPUB (${opfPath}).`);
    }

    const opfXml = opfEntry.getData().toString('utf8');
    const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);

    const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    const bookTitle = titleMatch ? decodeXmlEntities(titleMatch[1]!.trim()) : stripExtension(input.name);

    // 2. Parse manifest id -> { href, mediaType }
    const manifest = new Map<string, { href: string; mediaType: string }>();
    for (const m of opfXml.matchAll(/<item\b([^>]+)\/?>/gi)) {
      const attrs = m[1] ?? '';
      const id = attrs.match(/\bid=["']([^"']+)["']/i)?.[1];
      const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
      const mediaType = attrs.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] ?? '';
      if (id && href) {
        manifest.set(id, { href, mediaType });
      }
    }

    // 3. Parse spine reading order
    const spineIds: string[] = [];
    for (const m of opfXml.matchAll(/<itemref\b([^>]+)\/?>/gi)) {
      const idref = (m[1] ?? '').match(/\bidref=["']([^"']+)["']/i)?.[1];
      if (idref) spineIds.push(idref);
    }

    if (spineIds.length === 0) {
      throw new Error('Nenhum capítulo encontrado na espinha (spine) do EPUB.');
    }

    // 4. Inline CSS styles if present
    const cssChunks: string[] = [];
    for (const item of manifest.values()) {
      if (item.mediaType.includes('css')) {
        const safeCssPath = resolveSafeZipPath(opfDir, item.href);
        if (safeCssPath) {
          const cssEntry = zip.getEntry(safeCssPath);
          if (cssEntry) cssChunks.push(cssEntry.getData().toString('utf8'));
        }
      }
    }

    // 5. Assemble chapters safely (inlining local images as data URIs)
    const chapterHtmls: string[] = [];
    const plainChapters: string[] = [bookTitle];

    for (let i = 0; i < spineIds.length; i += 1) {
      const item = manifest.get(spineIds[i]!);
      if (!item) continue;
      const chapPath = resolveSafeZipPath(opfDir, item.href);
      if (!chapPath) continue;
      const chapEntry = zip.getEntry(chapPath);
      if (!chapEntry) continue;

      const chapDir = path.posix.dirname(chapPath) === '.' ? '' : path.posix.dirname(chapPath);
      const rawHtml = chapEntry.getData().toString('utf8');
      const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      let body = (bodyMatch ? bodyMatch[1]! : rawHtml)
        .replace(/<script[\s\S]*?<\/script>/gi, '');

      // Inline local <img src="..."> safely as base64 data URLs
      body = body.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (_full, pre, src, post) => {
        if (/^(data:|https?:)/i.test(src)) return `${pre}${src}${post}`;
        const imgZipPath = resolveSafeZipPath(chapDir, src);
        if (!imgZipPath) return `${pre}${src}${post}`;
        const imgEntry = zip.getEntry(imgZipPath);
        if (!imgEntry) return `${pre}${src}${post}`;
        const ext = path.posix.extname(imgZipPath).slice(1).toLowerCase();
        const mime =
          ext === 'png'
            ? 'image/png'
            : ext === 'svg'
              ? 'image/svg+xml'
              : ext === 'webp'
                ? 'image/webp'
                : 'image/jpeg';
        return `${pre}data:${mime};base64,${imgEntry.getData().toString('base64')}${post}`;
      });

      chapterHtmls.push(`<article class="chapter">${body}</article>`);
      const plain = body
        .replace(/<\/(p|div|h[1-6]|li|br)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (plain) plainChapters.push(decodeXmlEntities(plain));
      ctx.reportProgress(25 + ((i + 1) / spineIds.length) * 45, `Capítulo ${i + 1}/${spineIds.length}…`);
    }

    const fullHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(bookTitle)}</title><style>
      ${cssChunks.join('\n')}
      @page { margin: 20mm 18mm; }
      body {
        font-family: Georgia, "New York", "Iowan Old Style", serif;
        color: #1d1d1f;
        font-size: ${fontSize}px;
        line-height: 1.65;
        margin: 0;
      }
      .chapter { page-break-after: always; }
      .chapter:last-child { page-break-after: auto; }
      h1, h2, h3 { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; letter-spacing: -0.02em; }
      img { max-width: 100%; height: auto; }
    </style></head><body>${chapterHtmls.join('\n')}</body></html>`;

    ctx.reportProgress(78, 'Renderizando livro em PDF…');
    const pdfBytes = await renderHtmlOrFallback(ctx, fullHtml, plainChapters.join('\n\n'), {
      pageSize,
    });
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}.pdf`,
      pdfBytes,
      { chapterCount: chapterHtmls.length, title: bookTitle },
    );

    return {
      artifacts: [artifact],
      summary: `EPUB "${bookTitle}" convertido em PDF (${chapterHtmls.length} capítulos).`,
    };
  },
};
