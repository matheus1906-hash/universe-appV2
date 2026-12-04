import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTextArtifact } from '@shared/handoff';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { LocalStorageManager } from '@main/storage';
import { WAVE_1_EXECUTORS } from '@main/tools/registry';

async function createSamplePdf(filePath: string, pageCount: number): Promise<void> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Pagina ${i + 1}`, { x: 40, y: 520, size: 18 });
  }
  await fs.writeFile(filePath, await doc.save());
}

describe('Wave 1 PDF & Document Tools (#7 - #19)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let runner: JobRunner;
  let pdf3Pages: string;
  let pdf2Pages: string;
  let sampleImg: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-pdf-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    runner = new JobRunner(storage, new EngineManager(), WAVE_1_EXECUTORS);

    pdf3Pages = path.join(tmpDir, 'tres.pdf');
    pdf2Pages = path.join(tmpDir, 'dois.pdf');
    sampleImg = path.join(tmpDir, 'foto.png');

    await createSamplePdf(pdf3Pages, 3);
    await createSamplePdf(pdf2Pages, 2);
    await sharp({
      create: { width: 200, height: 150, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 1 } },
    })
      .png()
      .toFile(sampleImg);
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#7 converts images to PDF and #8 exports PDF pages to PNG', async () => {
    const imgArt = await storage.artifactFromPath(sampleImg);
    const toPdf = await runner.runBatch({
      toolId: 'image-to-pdf',
      artifacts: [imgArt, imgArt],
      params: { pageSize: 'a4', margin: 20 },
      mode: 'single-job',
    });
    expect(toPdf.jobs[0]?.status).toBe('completed');
    const pdfArt = toPdf.jobs[0]!.outputArtifacts[0]!;
    const loaded = await PDFDocument.load(await fs.readFile(pdfArt.filePath!));
    expect(loaded.getPageCount()).toBe(2);

    const toImg = await runner.runBatch({
      toolId: 'pdf-to-image',
      artifacts: [pdfArt],
      params: { format: 'png', dpi: 100 },
      mode: 'single-job',
    });
    expect(toImg.jobs[0]?.status).toBe('completed');
    expect(toImg.jobs[0]!.outputArtifacts).toHaveLength(2);
  });

  it('#9 HTML -> PDF and #10 TXT -> PDF (with Portuguese accents)', async () => {
    const htmlRes = await runner.runBatch({
      toolId: 'html-to-pdf',
      artifacts: [createTextArtifact('<html><body><h1>Relatório</h1><p>Ação concluída.</p></body></html>', 'html')],
      params: { pageSize: 'A4', landscape: false, printBackground: true },
      mode: 'single-job',
    });
    expect(htmlRes.jobs[0]?.status).toBe('completed');
    const htmlPdf = await PDFDocument.load(
      await fs.readFile(htmlRes.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(htmlPdf.getPageCount()).toBeGreaterThanOrEqual(1);

    const txtRes = await runner.runBatch({
      toolId: 'txt-to-pdf',
      artifacts: [createTextArtifact('Olá! Coração, ação, programação e café.', 'text')],
      params: { fontSize: 12, pageSize: 'a4' },
      mode: 'single-job',
    });
    expect(txtRes.jobs[0]?.status).toBe('completed');
    const txtPdf = await PDFDocument.load(
      await fs.readFile(txtRes.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(txtPdf.getPageCount()).toBe(1);
  });

  it('#11 merges PDFs and #12 splits by ranges', async () => {
    const a1 = await storage.artifactFromPath(pdf3Pages);
    const a2 = await storage.artifactFromPath(pdf2Pages);

    const merged = await runner.runBatch({
      toolId: 'pdf-merge',
      artifacts: [a1, a2],
      params: {},
      mode: 'single-job',
    });
    expect(merged.jobs[0]?.status).toBe('completed');
    const mergedArt = merged.jobs[0]!.outputArtifacts[0]!;
    const mergedDoc = await PDFDocument.load(await fs.readFile(mergedArt.filePath!));
    expect(mergedDoc.getPageCount()).toBe(5);

    const split = await runner.runBatch({
      toolId: 'pdf-split',
      artifacts: [mergedArt],
      params: { mode: 'ranges', ranges: '1-2, 3-5' },
      mode: 'single-job',
    });
    expect(split.jobs[0]?.status).toBe('completed');
    expect(split.jobs[0]!.outputArtifacts).toHaveLength(2);
    const part1 = await PDFDocument.load(
      await fs.readFile(split.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    const part2 = await PDFDocument.load(
      await fs.readFile(split.jobs[0]!.outputArtifacts[1]!.filePath!),
    );
    expect(part1.getPageCount()).toBe(2);
    expect(part2.getPageCount()).toBe(3);
  });

  it('#13 compresses PDF, #14 removes pages, #15 reorders pages, #16 rotates pages', async () => {
    const art = await storage.artifactFromPath(pdf3Pages);

    const comp = await runner.runBatch({
      toolId: 'pdf-compress',
      artifacts: [art],
      params: { level: 'ebook' },
      mode: 'single-job',
    });
    expect(comp.jobs[0]?.status).toBe('completed');

    const rem = await runner.runBatch({
      toolId: 'pdf-remove-pages',
      artifacts: [art],
      params: { removedPages: [2] },
      mode: 'single-job',
    });
    expect(rem.jobs[0]?.status).toBe('completed');
    const remDoc = await PDFDocument.load(
      await fs.readFile(rem.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(remDoc.getPageCount()).toBe(2);

    const reord = await runner.runBatch({
      toolId: 'pdf-reorder-pages',
      artifacts: [art],
      params: { pageOrder: [3, 1, 2] },
      mode: 'single-job',
    });
    expect(reord.jobs[0]?.status).toBe('completed');
    const reordDoc = await PDFDocument.load(
      await fs.readFile(reord.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(reordDoc.getPageCount()).toBe(3);

    const rot = await runner.runBatch({
      toolId: 'pdf-rotate-pages',
      artifacts: [art],
      params: { rotations: { '1': 90, '3': 180 } },
      mode: 'single-job',
    });
    expect(rot.jobs[0]?.status).toBe('completed');
    const rotDoc = await PDFDocument.load(
      await fs.readFile(rot.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(rotDoc.getPage(0).getRotation().angle).toBe(90);
    expect(rotDoc.getPage(1).getRotation().angle).toBe(0);
    expect(rotDoc.getPage(2).getRotation().angle).toBe(180);
  });

  it('#17 embeds a visual signature onto a PDF page', async () => {
    const art = await storage.artifactFromPath(pdf3Pages);
    const sigPng = await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 20, g: 20, b: 30, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const sigDataUrl = `data:image/png;base64,${sigPng.toString('base64')}`;

    const signed = await runner.runBatch({
      toolId: 'pdf-sign',
      artifacts: [art],
      params: { signatureDataUrl: sigDataUrl, pageNumber: 2, x: 0.5, y: 0.75, width: 0.3, height: 0.1 },
      mode: 'single-job',
    });
    expect(signed.jobs[0]?.status).toBe('completed');
    expect(signed.jobs[0]!.outputArtifacts[0]!.sizeBytes).toBeGreaterThan(art.sizeBytes);
  });

  it('#18 protects PDF with password and #19 unlocks with authorized password', async () => {
    const art = await storage.artifactFromPath(pdf2Pages);
    const protectedRes = await runner.runBatch({
      toolId: 'pdf-protect',
      artifacts: [art],
      params: { userPassword: 'segredo-123' },
      mode: 'single-job',
    });
    expect(protectedRes.jobs[0]?.status).toBe('completed');
    const lockedArt = protectedRes.jobs[0]!.outputArtifacts[0]!;

    // Wrong password should fail
    const badUnlock = await runner.runBatch({
      toolId: 'pdf-unlock',
      artifacts: [lockedArt],
      params: { password: 'senha-errada' },
      mode: 'single-job',
    });
    expect(badUnlock.jobs[0]?.status).toBe('failed');

    // Authorized password should succeed and yield readable unencrypted PDF
    const goodUnlock = await runner.runBatch({
      toolId: 'pdf-unlock',
      artifacts: [lockedArt],
      params: { password: 'segredo-123' },
      mode: 'single-job',
    });
    expect(goodUnlock.jobs[0]?.status).toBe('completed');
    const unlockedDoc = await PDFDocument.load(
      await fs.readFile(goodUnlock.jobs[0]!.outputArtifacts[0]!.filePath!),
    );
    expect(unlockedDoc.getPageCount()).toBe(2);
  });
});
