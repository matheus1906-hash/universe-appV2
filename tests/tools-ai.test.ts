import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { safeExecFile } from '@main/security';
import { LocalStorageManager } from '@main/storage';
import { probeMediaFile } from '@main/tools/media';
import { ALL_EXECUTORS } from '@main/tools/registry';

describe('Wave 4 Local CPU/ONNX AI Tools (#20, #21, #29, #30, #49, #50, #64, #67)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let engines: EngineManager;
  let runner: JobRunner;

  let ocrImgPath: string;
  let scannedPdfPath: string;
  let subjectImgPath: string;
  let objectImgPath: string;
  let smallImgPath: string;
  let noisyWavPath: string;
  let shortAudioPath: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-ai-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    // Use default EngineManager cache (~/.universe-app/models) so downloaded ONNX models persist cleanly
    engines = new EngineManager();
    runner = new JobRunner(storage, engines, ALL_EXECUTORS);

    ocrImgPath = path.join(tmpDir, 'ocr-sample.png');
    scannedPdfPath = path.join(tmpDir, 'scanned.pdf');
    subjectImgPath = path.join(tmpDir, 'subject.png');
    objectImgPath = path.join(tmpDir, 'object.png');
    smallImgPath = path.join(tmpDir, 'small.png');
    noisyWavPath = path.join(tmpDir, 'noisy.wav');
    shortAudioPath = path.join(tmpDir, 'speech.wav');

    // 1. High-contrast text PNG for OCR (#64 & #20)
    const textSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="140">
        <rect width="100%" height="100%" fill="#ffffff"/>
        <text x="40" y="90" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="52" fill="#000000">UNIVERSE 2026</text>
      </svg>`,
    );
    const ocrPng = await sharp(textSvg).png().toBuffer();
    await fs.writeFile(ocrImgPath, ocrPng);

    // Scanned image-only PDF (no selectable text layer) for #20
    const pdfDoc = await PDFDocument.create();
    const emb = await pdfDoc.embedPng(ocrPng);
    const page = pdfDoc.addPage([560, 200]);
    page.drawImage(emb, { x: 20, y: 30, width: 520, height: 140 });
    await fs.writeFile(scannedPdfPath, await pdfDoc.save());

    // 2. Subject-on-background PNG for #21
    const subjSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
        <rect width="256" height="256" fill="#f0f4f8"/>
        <circle cx="128" cy="110" r="52" fill="#1d1d1f"/>
        <rect x="68" y="162" width="120" height="80" rx="28" fill="#0071e3"/>
      </svg>`,
    );
    await sharp(subjSvg).png().toFile(subjectImgPath);

    // 3. Blue background with bright red square in center for #30 object removal
    const objSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
        <rect width="160" height="160" fill="#0071e3"/>
        <rect x="64" y="64" width="32" height="32" fill="#ff0000"/>
      </svg>`,
    );
    await sharp(objSvg).png().toFile(objectImgPath);

    // 4. Small 64x64 PNG for #29 neural 2x upscale
    await sharp(subjSvg).resize(64, 64).png().toFile(smallImgPath);

    // 5. Noisy WAV audio for #49
    await safeExecFile('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5',
      '-f', 'lavfi', '-i', 'anoisesrc=color=white:amplitude=0.08:duration=1.5',
      '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=shortest',
      noisyWavPath,
    ]);

    // 6. Short WAV for Whisper pipeline (#50 & #67)
    await safeExecFile('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=320:duration=1.2', shortAudioPath,
    ]);
  }, 30_000);

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#64 image-ocr and #20 pdf-ocr extract real text via Tesseract WASM', async () => {
    const imgArt = await storage.artifactFromPath(ocrImgPath);
    const r64 = await runner.runBatch({
      toolId: 'image-ocr',
      artifacts: [imgArt],
      params: { language: 'eng' },
      mode: 'single-job',
    });
    expect(r64.jobs[0]?.status).toBe('completed');
    const txt64 = (r64.jobs[0]?.outputArtifacts[0]?.textContent ?? '').toUpperCase();
    expect(txt64).toContain('UNIVERSE');
    expect(txt64).toContain('2026');

    const pdfArt = await storage.artifactFromPath(scannedPdfPath);
    const r20 = await runner.runBatch({
      toolId: 'pdf-ocr',
      artifacts: [pdfArt],
      params: { language: 'eng' },
      mode: 'single-job',
    });
    expect(r20.jobs[0]?.status).toBe('completed');
    const txt20 = (r20.jobs[0]?.outputArtifacts[0]?.textContent ?? '').toUpperCase();
    expect(txt20).toContain('UNIVERSE');
  }, 90_000);

  it('#30 image-remove-object removes the painted red square and reconstructs blue background', async () => {
    const maskSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
        <rect width="160" height="160" fill="#000000"/>
        <rect x="60" y="60" width="40" height="40" fill="#ffffff"/>
      </svg>`,
    );
    const maskPng = await sharp(maskSvg).png().toBuffer();
    const maskDataUrl = `data:image/png;base64,${maskPng.toString('base64')}`;

    const objArt = await storage.artifactFromPath(objectImgPath);
    const r30 = await runner.runBatch({
      toolId: 'image-remove-object',
      artifacts: [objArt],
      params: { maskDataUrl, engineMode: 'fast' },
      mode: 'single-job',
    });
    expect(r30.jobs[0]?.status).toBe('completed');

    // Verify center pixel (80, 80) is now blue instead of red!
    const { data, info } = await sharp(r30.jobs[0]!.outputArtifacts[0]!.filePath!)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const centerIdx = (80 * info.width + 80) * 4;
    const red = data[centerIdx]!;
    const blue = data[centerIdx + 2]!;
    expect(blue).toBeGreaterThan(180);
    expect(red).toBeLessThan(60);
  });

  it('#49 audio-denoise cleans noisy audio with RNNoise / FFmpeg neural filter', async () => {
    const wavArt = await storage.artifactFromPath(noisyWavPath);
    const r49 = await runner.runBatch({
      toolId: 'audio-denoise',
      artifacts: [wavArt],
      params: { strength: 'balanced' },
      mode: 'single-job',
    });
    expect(r49.jobs[0]?.status).toBe('completed');
    const meta = await probeMediaFile(engines, r49.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(meta.hasAudio).toBe(true);
    expect(meta.durationSec).toBeGreaterThan(1.0);
  }, 45_000);

  it('#21 image-remove-bg runs real RMBG-1.4 ONNX and outputs transparent RGBA PNG', async () => {
    const subjArt = await storage.artifactFromPath(subjectImgPath);
    const r21 = await runner.runBatch({
      toolId: 'image-remove-bg',
      artifacts: [subjArt],
      params: {},
      mode: 'single-job',
    });
    expect(r21.jobs[0]?.status).toBe('completed');
    const outPath = r21.jobs[0]!.outputArtifacts[0]!.filePath!;
    const meta = await sharp(outPath).metadata();
    expect(meta.format).toBe('png');
    expect(meta.channels).toBe(4);
    expect(meta.width).toBe(256);
    expect(meta.height).toBe(256);
  }, 180_000);

  it('#29 image-upscale runs real Swin2SR ONNX and doubles resolution cleanly', async () => {
    const smallArt = await storage.artifactFromPath(smallImgPath);
    const r29 = await runner.runBatch({
      toolId: 'image-upscale',
      artifacts: [smallArt],
      params: { scale: '2' },
      mode: 'single-job',
    });
    expect(r29.jobs[0]?.status).toBe('completed');
    const meta = await sharp(r29.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(meta.width).toBe(128);
    expect(meta.height).toBe(128);
  }, 180_000);

  it('#50 audio-transcribe and #67 video-auto-subtitles run real Whisper ONNX locally', async () => {
    const audioArt = await storage.artifactFromPath(shortAudioPath);

    const r50 = await runner.runBatch({
      toolId: 'audio-transcribe',
      artifacts: [audioArt],
      params: { language: 'portuguese', modelSize: 'tiny' },
      mode: 'single-job',
    });
    expect(r50.jobs[0]?.status).toBe('completed');
    expect(typeof r50.jobs[0]?.outputArtifacts[0]?.textContent).toBe('string');

    const r67 = await runner.runBatch({
      toolId: 'video-auto-subtitles',
      artifacts: [audioArt],
      params: { format: 'vtt', language: 'portuguese', modelSize: 'tiny' },
      mode: 'single-job',
    });
    expect(r67.jobs[0]?.status).toBe('completed');
    const vtt = r67.jobs[0]?.outputArtifacts[0]?.textContent ?? '';
    expect(vtt.startsWith('WEBVTT')).toBe(true);
  }, 180_000);
});
