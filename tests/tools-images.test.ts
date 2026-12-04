import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { LocalStorageManager } from '@main/storage';
import { WAVE_1_EXECUTORS } from '@main/tools/registry';

describe('Wave 1 Image Tools (#22-#28, #63, #65)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let runner: JobRunner;
  let samplePngPath: string;
  let sampleJpgPath: string;
  let sampleWebpPath: string;
  let sampleSvgPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-img-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    runner = new JobRunner(storage, new EngineManager(), WAVE_1_EXECUTORS);

    samplePngPath = path.join(tmpDir, 'sample.png');
    sampleJpgPath = path.join(tmpDir, 'sample.jpg');
    sampleWebpPath = path.join(tmpDir, 'sample.webp');
    sampleSvgPath = path.join(tmpDir, 'icon.svg');

    // Create real gradient image with sharp
    const raw = sharp({
      create: { width: 320, height: 240, channels: 4, background: { r: 0, g: 113, b: 227, alpha: 0.9 } },
    });
    await raw.clone().png().toFile(samplePngPath);
    await raw
      .clone()
      .flatten({ background: '#ffffff' })
      .withExif({ IFD0: { Make: 'TestCamera', Model: 'ModelX' } })
      .jpeg({ quality: 95 })
      .toFile(sampleJpgPath);
    await raw.clone().webp({ quality: 90 }).toFile(sampleWebpPath);
    await fs.writeFile(
      sampleSvgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="#0071e3"/></svg>',
      'utf8',
    );
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#22 compresses JPEG images', async () => {
    const art = await storage.artifactFromPath(sampleJpgPath);
    const res = await runner.runBatch({
      toolId: 'image-compress',
      artifacts: [art],
      params: { quality: 60 },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const out = res.jobs[0]!.outputArtifacts[0]!;
    expect(out.extension).toBe('jpg');
    expect(out.sizeBytes).toBeGreaterThan(0);
  });

  it('#23 resizes image to requested dimensions', async () => {
    const art = await storage.artifactFromPath(samplePngPath);
    const res = await runner.runBatch({
      toolId: 'image-resize',
      artifacts: [art],
      params: { width: 160, height: 0, fit: 'inside' },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const meta = await sharp(res.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(meta.width).toBe(160);
    expect(meta.height).toBe(120);
  });

  it('#24 PNG -> JPG, #25 JPG -> PNG, #27 WEBP -> PNG, #28 SVG -> PNG, #26 HEIC -> JPG fallback', async () => {
    const pngArt = await storage.artifactFromPath(samplePngPath);
    const r24 = await runner.runBatch({
      toolId: 'png-to-jpg',
      artifacts: [pngArt],
      params: { quality: 85, background: '#ffffff' },
      mode: 'single-job',
    });
    expect((await sharp(r24.jobs[0]!.outputArtifacts[0]!.filePath!).metadata()).format).toBe('jpeg');

    const jpgArt = await storage.artifactFromPath(sampleJpgPath);
    const r25 = await runner.runBatch({
      toolId: 'jpg-to-png',
      artifacts: [jpgArt],
      params: {},
      mode: 'single-job',
    });
    expect((await sharp(r25.jobs[0]!.outputArtifacts[0]!.filePath!).metadata()).format).toBe('png');

    const webpArt = await storage.artifactFromPath(sampleWebpPath);
    const r27 = await runner.runBatch({
      toolId: 'webp-to-png',
      artifacts: [webpArt],
      params: {},
      mode: 'single-job',
    });
    expect((await sharp(r27.jobs[0]!.outputArtifacts[0]!.filePath!).metadata()).format).toBe('png');

    const svgArt = await storage.artifactFromPath(sampleSvgPath);
    const r28 = await runner.runBatch({
      toolId: 'svg-to-png',
      artifacts: [svgArt],
      params: { density: 300 },
      mode: 'single-job',
    });
    const svgMeta = await sharp(r28.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(svgMeta.format).toBe('png');
    expect(svgMeta.width).toBeGreaterThan(200);

    // #26 HEIC -> JPG (verifying converter handles fallback buffer cleanly)
    const r26 = await runner.runBatch({
      toolId: 'heic-to-jpg',
      artifacts: [jpgArt],
      params: { quality: 88 },
      mode: 'single-job',
    });
    expect(r26.jobs[0]?.status).toBe('completed');
    expect((await sharp(r26.jobs[0]!.outputArtifacts[0]!.filePath!).metadata()).format).toBe('jpeg');
  });

  it('#63 strips EXIF metadata completely', async () => {
    const before = await sharp(sampleJpgPath).metadata();
    expect(before.exif).toBeDefined();

    const art = await storage.artifactFromPath(sampleJpgPath);
    const res = await runner.runBatch({
      toolId: 'image-strip-metadata',
      artifacts: [art],
      params: {},
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');

    const after = await sharp(res.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(after.exif).toBeUndefined();
  });

  it('#65 applies watermark overlay cleanly (corner and tile)', async () => {
    const art = await storage.artifactFromPath(samplePngPath);
    const r1 = await runner.runBatch({
      toolId: 'image-watermark',
      artifacts: [art],
      params: { text: '© Universe', position: 'bottom-right', opacity: 50 },
      mode: 'single-job',
    });
    expect(r1.jobs[0]?.status).toBe('completed');

    const r2 = await runner.runBatch({
      toolId: 'image-watermark',
      artifacts: [art],
      params: { text: 'CONFIDENCIAL', position: 'tile', opacity: 35 },
      mode: 'single-job',
    });
    expect(r2.jobs[0]?.status).toBe('completed');
  });
});
