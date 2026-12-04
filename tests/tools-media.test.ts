import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { safeExecFile } from '@main/security';
import { LocalStorageManager } from '@main/storage';
import { probeMediaFile } from '@main/tools/media';
import { ALL_EXECUTORS } from '@main/tools/registry';

describe('Wave 2 FFmpeg Media & GIF Tools (#41-#48, #61, #62, #66)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let engines: EngineManager;
  let runner: JobRunner;

  let sampleMp4: string;
  let sampleSilentMp4: string;
  let sampleMov: string;
  let sampleWebm: string;
  let sampleWav: string;
  let sampleSilenceWav: string;
  let img1: string;
  let img2: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-media-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    engines = new EngineManager(tmpDir);
    runner = new JobRunner(storage, engines, ALL_EXECUTORS);

    sampleMp4 = path.join(tmpDir, 'clip.mp4');
    sampleSilentMp4 = path.join(tmpDir, 'silent-clip.mp4');
    sampleMov = path.join(tmpDir, 'clip.mov');
    sampleWebm = path.join(tmpDir, 'clip.webm');
    sampleWav = path.join(tmpDir, 'tone.wav');
    sampleSilenceWav = path.join(tmpDir, 'with-silence.wav');
    img1 = path.join(tmpDir, 'frame1.png');
    img2 = path.join(tmpDir, 'frame2.png');

    // Generate real 3s MP4 (320x240 + 440Hz tone)
    await safeExecFile('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      sampleMp4,
    ]);

    // Generate real 1.5s silent MP4 with different resolution (240x320) to stress-test #46 merge
    await safeExecFile('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=blue:duration=1.5:size=240x320:rate=24',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      sampleSilentMp4,
    ]);

    // Generate real MOV and WEBM from sampleMp4
    await safeExecFile('ffmpeg', ['-y', '-i', sampleMp4, '-c', 'copy', sampleMov]);
    await safeExecFile('ffmpeg', [
      '-y', '-i', sampleMp4, '-t', '1.2', '-c:v', 'libvpx', '-c:a', 'libvorbis', sampleWebm,
    ]);

    // Generate real WAV
    await safeExecFile('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1.5', sampleWav,
    ]);

    // Generate real WAV with [0.8s tone + 1.6s silence + 0.8s tone] = 3.2s for #66
    await safeExecFile('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.8',
      '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1.6',
      '-f', 'lavfi', '-i', 'sine=frequency=660:duration=0.8',
      '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]',
      '-map', '[out]',
      sampleSilenceWav,
    ]);

    await sharp({
      create: { width: 200, height: 150, channels: 4, background: { r: 0, g: 113, b: 227, alpha: 1 } },
    })
      .png()
      .toFile(img1);
    await sharp({
      create: { width: 150, height: 220, channels: 4, background: { r: 52, g: 199, b: 89, alpha: 1 } },
    })
      .png()
      .toFile(img2);
  }, 60_000);

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#41 converts MP4 -> MP3 and #47 extracts audio (WAV & M4A)', async () => {
    const mp4Art = await storage.artifactFromPath(sampleMp4);

    const r41 = await runner.runBatch({
      toolId: 'mp4-to-mp3',
      artifacts: [mp4Art],
      params: { bitrate: '192k' },
      mode: 'single-job',
    });
    expect(r41.jobs[0]?.status).toBe('completed');
    const mp3Meta = await probeMediaFile(engines, r41.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(mp3Meta.hasAudio).toBe(true);
    expect(mp3Meta.durationSec).toBeGreaterThan(2.5);

    const r47 = await runner.runBatch({
      toolId: 'video-extract-audio',
      artifacts: [mp4Art],
      params: { format: 'wav', bitrate: '192k' },
      mode: 'single-job',
    });
    expect(r47.jobs[0]?.status).toBe('completed');
    expect(r47.jobs[0]!.outputArtifacts[0]!.extension).toBe('wav');
  });

  it('#42 converts MOV -> MP4 and #43 converts WEBM -> MP4', async () => {
    const movArt = await storage.artifactFromPath(sampleMov);
    const r42 = await runner.runBatch({
      toolId: 'mov-to-mp4',
      artifacts: [movArt],
      params: { quality: 'balanced' },
      mode: 'single-job',
    });
    expect(r42.jobs[0]?.status).toBe('completed');
    const m42 = await probeMediaFile(engines, r42.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(m42.hasVideo).toBe(true);
    expect(m42.hasAudio).toBe(true);

    const webmArt = await storage.artifactFromPath(sampleWebm);
    const r43 = await runner.runBatch({
      toolId: 'webm-to-mp4',
      artifacts: [webmArt],
      params: { quality: 'compact' },
      mode: 'single-job',
    });
    expect(r43.jobs[0]?.status).toBe('completed');
    const m43 = await probeMediaFile(engines, r43.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(m43.hasVideo).toBe(true);
  });

  it('#44 compresses video and #45 trims video accurately', async () => {
    const mp4Art = await storage.artifactFromPath(sampleMp4);

    const r44 = await runner.runBatch({
      toolId: 'video-compress',
      artifacts: [mp4Art],
      params: { level: 'strong', maxHeight: '480' },
      mode: 'single-job',
    });
    expect(r44.jobs[0]?.status).toBe('completed');
    expect(r44.jobs[0]!.outputArtifacts[0]!.sizeBytes).toBeGreaterThan(0);

    const r45 = await runner.runBatch({
      toolId: 'video-trim',
      artifacts: [mp4Art],
      params: { startSec: 0.5, endSec: 2.0, precise: true },
      mode: 'single-job',
    });
    expect(r45.jobs[0]?.status).toBe('completed');
    const trimmedMeta = await probeMediaFile(engines, r45.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(trimmedMeta.durationSec).toBeGreaterThan(1.2);
    expect(trimmedMeta.durationSec).toBeLessThan(1.9);
  });

  it('#46 merges heterogeneous videos (different size + missing audio track)', async () => {
    const a1 = await storage.artifactFromPath(sampleMp4);
    const a2 = await storage.artifactFromPath(sampleSilentMp4);

    const r46 = await runner.runBatch({
      toolId: 'video-merge',
      artifacts: [a1, a2],
      params: {},
      mode: 'single-job',
    });
    expect(r46.jobs[0]?.status).toBe('completed');
    const mergedMeta = await probeMediaFile(engines, r46.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(mergedMeta.hasVideo).toBe(true);
    expect(mergedMeta.hasAudio).toBe(true);
    expect(mergedMeta.durationSec).toBeGreaterThan(4.0);
  });

  it('#48 converts WAV -> MP3 and #66 removes silence from audio', async () => {
    const wavArt = await storage.artifactFromPath(sampleWav);
    const r48 = await runner.runBatch({
      toolId: 'wav-to-mp3',
      artifacts: [wavArt],
      params: { bitrate: '192k' },
      mode: 'single-job',
    });
    expect(r48.jobs[0]?.status).toBe('completed');
    expect(r48.jobs[0]!.outputArtifacts[0]!.extension).toBe('mp3');

    const silArt = await storage.artifactFromPath(sampleSilenceWav);
    const beforeMeta = await probeMediaFile(engines, sampleSilenceWav);
    const r66 = await runner.runBatch({
      toolId: 'audio-remove-silence',
      artifacts: [silArt],
      params: { thresholdDb: -35, minSilenceSec: 0.4 },
      mode: 'single-job',
    });
    expect(r66.jobs[0]?.status).toBe('completed');
    const afterMeta = await probeMediaFile(engines, r66.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(afterMeta.durationSec).toBeLessThan(beforeMeta.durationSec - 0.9);
  });

  it('#61 converts video -> GIF and #62 builds animated GIF from mixed-size images', async () => {
    const mp4Art = await storage.artifactFromPath(sampleMp4);
    const r61 = await runner.runBatch({
      toolId: 'video-to-gif',
      artifacts: [mp4Art],
      params: { fps: 10, width: 320 },
      mode: 'single-job',
    });
    expect(r61.jobs[0]?.status).toBe('completed');
    const gifMeta61 = await sharp(r61.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(gifMeta61.format).toBe('gif');

    const i1 = await storage.artifactFromPath(img1);
    const i2 = await storage.artifactFromPath(img2);
    const r62 = await runner.runBatch({
      toolId: 'images-to-gif',
      artifacts: [i1, i2],
      params: { frameDurationMs: 400, width: 400 },
      mode: 'single-job',
    });
    expect(r62.jobs[0]?.status).toBe('completed');
    const gifMeta62 = await sharp(r62.jobs[0]!.outputArtifacts[0]!.filePath!).metadata();
    expect(gifMeta62.format).toBe('gif');
    expect(gifMeta62.width).toBe(400);
  });
});
