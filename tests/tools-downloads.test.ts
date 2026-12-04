import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTextArtifact } from '@shared/handoff';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { safeExecFile } from '@main/security';
import { LocalStorageManager } from '@main/storage';
import { ALL_EXECUTORS } from '@main/tools/registry';

describe('Wave 2 Media Downloaders (#31 - #40)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let engines: EngineManager;
  let runner: JobRunner;
  let server: http.Server;
  let baseUrl: string;
  let samplePngBytes: Buffer;
  let sampleMp4Bytes: Buffer;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-dl-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    engines = new EngineManager(tmpDir);
    runner = new JobRunner(storage, engines, ALL_EXECUTORS);

    samplePngBytes = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 255, g: 45, b: 85, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const mp4Path = path.join(tmpDir, 'fixture.mp4');
    await safeExecFile('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=black:duration=1:size=160x120:rate=24',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      mp4Path,
    ]);
    sampleMp4Bytes = await fs.readFile(mp4Path);

    server = http.createServer((req, res) => {
      if (req.url === '/pin-page') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><head><meta property="og:image" content="${baseUrl}/photo.png" /></head><body>Pin</body></html>`);
        return;
      }
      if (req.url === '/photo.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(samplePngBytes);
        return;
      }
      if (req.url === '/sample.mp4') {
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(sampleMp4Bytes.length) });
        res.end(sampleMp4Bytes);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  }, 30_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('rejects non-HTTP URLs and CLI option-injection strings safely across downloaders', async () => {
    const bad1 = await runner.runBatch({
      toolId: 'dl-youtube',
      artifacts: [createTextArtifact('file:///etc/passwd', 'url')],
      params: {},
      mode: 'single-job',
    });
    expect(bad1.jobs[0]?.status).toBe('failed');

    const bad2 = await runner.runBatch({
      toolId: 'dl-tiktok',
      artifacts: [createTextArtifact('--exec=echo hacked', 'url')],
      params: {},
      mode: 'single-job',
    });
    expect(bad2.jobs[0]?.status).toBe('failed');
  });

  it('#34 Instagram photo & #37 Pinterest image extract OG images cleanly without login', async () => {
    const r37 = await runner.runBatch({
      toolId: 'dl-pinterest-image',
      artifacts: [createTextArtifact(`${baseUrl}/pin-page`, 'url')],
      params: {},
      mode: 'single-job',
    });
    expect(r37.jobs[0]?.status).toBe('completed');
    const out37 = r37.jobs[0]!.outputArtifacts[0]!;
    expect(out37.extension).toBe('png');
    expect((await sharp(out37.filePath!).metadata()).width).toBe(120);

    const r34 = await runner.runBatch({
      toolId: 'dl-instagram-photo',
      artifacts: [createTextArtifact(`${baseUrl}/photo.png`, 'url')],
      params: {},
      mode: 'single-job',
    });
    expect(r34.jobs[0]?.status).toBe('completed');
    expect(r34.jobs[0]!.outputArtifacts[0]!.sizeBytes).toBe(samplePngBytes.length);
  });

  it('executes real yt-dlp binary end-to-end against local media URL', async () => {
    const r31 = await runner.runBatch({
      toolId: 'dl-youtube',
      artifacts: [createTextArtifact(`${baseUrl}/sample.mp4`, 'url')],
      params: { quality: 'best' },
      mode: 'single-job',
    });
    expect(r31.jobs[0]?.status).toBe('completed');
    const out = r31.jobs[0]!.outputArtifacts[0]!;
    expect(out.extension).toBe('mp4');
    expect(out.sizeBytes).toBeGreaterThan(500);
  });
});
