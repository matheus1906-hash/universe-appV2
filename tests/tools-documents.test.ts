import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import PptxGenJS from 'pptxgenjs';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { LocalStorageManager } from '@main/storage';
import { ALL_EXECUTORS } from '@main/tools/registry';

describe('Wave 3 Office & EPUB Tools (#1 - #6, #69)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let engines: EngineManager;
  let runner: JobRunner;

  let sampleDocx: string;
  let sampleXlsx: string;
  let samplePptx: string;
  let sampleTabularPdf: string;
  let sampleEpub: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-docs-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    engines = new EngineManager(tmpDir);
    runner = new JobRunner(storage, engines, ALL_EXECUTORS);

    sampleDocx = path.join(tmpDir, 'relatorio.docx');
    sampleXlsx = path.join(tmpDir, 'planilha.xlsx');
    samplePptx = path.join(tmpDir, 'apresentacao.pptx');
    sampleTabularPdf = path.join(tmpDir, 'tabela.pdf');
    sampleEpub = path.join(tmpDir, 'livro.epub');

    // 1. Real DOCX
    const docxDoc = new Document({
      sections: [
        {
          children: [
            new Paragraph({ children: [new TextRun({ text: 'Relatório Universe', bold: true, size: 32 })] }),
            new Paragraph({ children: [new TextRun('Conversão local de documentos com qualidade profissional.')] }),
          ],
        },
      ],
    });
    await fs.writeFile(sampleDocx, await Packer.toBuffer(docxDoc));

    // 2. Real XLSX
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Vendas');
    ws.addRow(['Item', 'Qtd', 'Total']);
    ws.addRow(['Universe Pro', 10, 990]);
    ws.addRow(['Addon', 5, 250]);
    await wb.xlsx.writeFile(sampleXlsx);

    // 3. Real PPTX
    const pptx = new PptxGenJS();
    const s1 = pptx.addSlide();
    s1.addText('Universe Desktop', { x: 1, y: 1, fontSize: 28, bold: true });
    s1.addText('70 ferramentas locais no seu PC', { x: 1, y: 2.2, fontSize: 18 });
    const s2 = pptx.addSlide();
    s2.addText('Slide 2', { x: 1, y: 1, fontSize: 24 });
    await fs.writeFile(samplePptx, Buffer.from((await pptx.write({ outputType: 'nodebuffer' })) as Buffer));

    // 4. Real 2-page PDF with headings and spaced table columns
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p1 = pdf.addPage([595, 842]);
    p1.drawText('Relatorio Mensal', { x: 50, y: 760, size: 22, font });
    p1.drawText('Produto', { x: 50, y: 700, size: 12, font });
    p1.drawText('Preco', { x: 220, y: 700, size: 12, font });
    p1.drawText('Status', { x: 380, y: 700, size: 12, font });
    p1.drawText('MacBook', { x: 50, y: 675, size: 12, font });
    p1.drawText('12999', { x: 220, y: 675, size: 12, font });
    p1.drawText('Ativo', { x: 380, y: 675, size: 12, font });

    const p2 = pdf.addPage([595, 842]);
    p2.drawText('Conclusao da segunda pagina.', { x: 50, y: 760, size: 14, font });
    await fs.writeFile(sampleTabularPdf, await pdf.save());

    // 5. Real multi-chapter EPUB with embedded PNG image
    const coverPng = await sharp({
      create: { width: 100, height: 140, channels: 4, background: { r: 0, g: 113, b: 227, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const epubZip = new AdmZip();
    epubZip.addFile('mimetype', Buffer.from('application/epub+zip', 'utf8'));
    epubZip.addFile(
      'META-INF/container.xml',
      Buffer.from(
        `<?xml version="1.0"?>
        <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
          <rootfiles>
            <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
          </rootfiles>
        </container>`,
        'utf8',
      ),
    );
    epubZip.addFile(
      'OEBPS/content.opf',
      Buffer.from(
        `<?xml version="1.0" encoding="utf-8"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
            <dc:title>Guia Universe</dc:title>
          </metadata>
          <manifest>
            <item id="css" href="style.css" media-type="text/css"/>
            <item id="cover" href="cover.png" media-type="image/png"/>
            <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
            <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine>
            <itemref idref="ch1"/>
            <itemref idref="ch2"/>
          </spine>
        </package>`,
        'utf8',
      ),
    );
    epubZip.addFile('OEBPS/style.css', Buffer.from('body { color: #1d1d1f; }', 'utf8'));
    epubZip.addFile('OEBPS/cover.png', coverPng);
    epubZip.addFile(
      'OEBPS/ch1.xhtml',
      Buffer.from(
        '<html><body><h1>Capítulo 1</h1><img src="cover.png" alt="Capa"/><p>Início da leitura.</p></body></html>',
        'utf8',
      ),
    );
    epubZip.addFile(
      'OEBPS/ch2.xhtml',
      Buffer.from('<html><body><h1>Capítulo 2</h1><p>Continuação do livro digital.</p></body></html>', 'utf8'),
    );
    await fs.writeFile(sampleEpub, epubZip.toBuffer());
  }, 30_000);

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#1 Word -> PDF, #3 Excel -> PDF, and #5 PowerPoint -> PDF produce valid PDFs', async () => {
    const docxArt = await storage.artifactFromPath(sampleDocx);
    const r1 = await runner.runBatch({
      toolId: 'word-to-pdf',
      artifacts: [docxArt],
      params: {},
      mode: 'single-job',
    });
    expect(r1.jobs[0]?.status).toBe('completed');
    const pdf1 = await PDFDocument.load(await fs.readFile(r1.jobs[0]!.outputArtifacts[0]!.filePath!));
    expect(pdf1.getPageCount()).toBeGreaterThanOrEqual(1);

    const xlsxArt = await storage.artifactFromPath(sampleXlsx);
    const r3 = await runner.runBatch({
      toolId: 'excel-to-pdf',
      artifacts: [xlsxArt],
      params: {},
      mode: 'single-job',
    });
    expect(r3.jobs[0]?.status).toBe('completed');
    const pdf3 = await PDFDocument.load(await fs.readFile(r3.jobs[0]!.outputArtifacts[0]!.filePath!));
    expect(pdf3.getPageCount()).toBeGreaterThanOrEqual(1);

    const pptxArt = await storage.artifactFromPath(samplePptx);
    const r5 = await runner.runBatch({
      toolId: 'ppt-to-pdf',
      artifacts: [pptxArt],
      params: {},
      mode: 'single-job',
    });
    expect(r5.jobs[0]?.status).toBe('completed');
    const pdf5 = await PDFDocument.load(await fs.readFile(r5.jobs[0]!.outputArtifacts[0]!.filePath!));
    expect(pdf5.getPageCount()).toBe(2);
  }, 45_000);

  it('#2 PDF -> Word produces an editable DOCX preserving extracted text', async () => {
    const pdfArt = await storage.artifactFromPath(sampleTabularPdf);
    const r2 = await runner.runBatch({
      toolId: 'pdf-to-word',
      artifacts: [pdfArt],
      params: { mode: 'structured' },
      mode: 'single-job',
    });
    expect(r2.jobs[0]?.status).toBe('completed');
    const docxPath = r2.jobs[0]!.outputArtifacts[0]!.filePath!;
    const extracted = await mammoth.extractRawText({ path: docxPath });
    expect(extracted.value).toContain('Relatorio Mensal');
    expect(extracted.value).toContain('MacBook');
    expect(extracted.value).toContain('Conclusao da segunda pagina.');
  });

  it('#4 PDF -> Excel extracts spaced tabular columns into styled XLSX worksheets', async () => {
    const pdfArt = await storage.artifactFromPath(sampleTabularPdf);
    const r4 = await runner.runBatch({
      toolId: 'pdf-to-excel',
      artifacts: [pdfArt],
      params: { sheetMode: 'per-page' },
      mode: 'single-job',
    });
    expect(r4.jobs[0]?.status).toBe('completed');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(r4.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(wb.worksheets).toHaveLength(2);
    const s1 = wb.getWorksheet('Página 1');
    expect(s1).toBeDefined();
    // Row 2 has Produto | Preco | Status across 3 columns
    const headerCells = [
      s1?.getRow(2).getCell(1).value,
      s1?.getRow(2).getCell(2).value,
      s1?.getRow(2).getCell(3).value,
    ];
    expect(headerCells).toEqual(['Produto', 'Preco', 'Status']);
  });

  it('#6 PDF -> PowerPoint creates valid PPTX slides in both visual and editable modes', async () => {
    const pdfArt = await storage.artifactFromPath(sampleTabularPdf);

    const r6Visual = await runner.runBatch({
      toolId: 'pdf-to-ppt',
      artifacts: [pdfArt],
      params: { mode: 'visual' },
      mode: 'single-job',
    });
    expect(r6Visual.jobs[0]?.status).toBe('completed');
    const zipVisual = new AdmZip(r6Visual.jobs[0]!.outputArtifacts[0]!.filePath!);
    const visualSlides = zipVisual
      .getEntries()
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName));
    expect(visualSlides).toHaveLength(2);

    const r6Edit = await runner.runBatch({
      toolId: 'pdf-to-ppt',
      artifacts: [pdfArt],
      params: { mode: 'editable' },
      mode: 'single-job',
    });
    expect(r6Edit.jobs[0]?.status).toBe('completed');
    const zipEdit = new AdmZip(r6Edit.jobs[0]!.outputArtifacts[0]!.filePath!);
    const slide1Xml = zipEdit.readAsText('ppt/slides/slide1.xml');
    expect(slide1Xml).toContain('Relatorio Mensal');
  });

  it('#69 EPUB -> PDF parses container, spine, chapters, and embedded images into a valid PDF', async () => {
    const epubArt = await storage.artifactFromPath(sampleEpub);
    const r69 = await runner.runBatch({
      toolId: 'epub-to-pdf',
      artifacts: [epubArt],
      params: { pageSize: 'A4', fontSize: 15 },
      mode: 'single-job',
    });
    expect(r69.jobs[0]?.status).toBe('completed');
    const outPdf = r69.jobs[0]!.outputArtifacts[0]!;
    expect(outPdf.metadata?.chapterCount).toBe(2);
    expect(outPdf.metadata?.title).toBe('Guia Universe');
    const parsedPdf = await PDFDocument.load(await fs.readFile(outPdf.filePath!));
    expect(parsedPdf.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
