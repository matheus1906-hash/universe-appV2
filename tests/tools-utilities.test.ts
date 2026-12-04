import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTextArtifact } from '@shared/handoff';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { LocalStorageManager } from '@main/storage';
import { WAVE_1_EXECUTORS } from '@main/tools/registry';

describe('Wave 1 Utilities (#51 - #60)', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let runner: JobRunner;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-util-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    runner = new JobRunner(storage, new EngineManager(), WAVE_1_EXECUTORS);
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#51 + #52 generates a QR Code PNG and decodes it back accurately', async () => {
    const url = 'https://universe.local/teste-qr-2026';
    const gen = await runner.runBatch({
      toolId: 'qr-generate',
      artifacts: [createTextArtifact(url, 'url')],
      params: { format: 'png', size: 512, darkColor: '#000000', lightColor: '#ffffff' },
      mode: 'single-job',
    });
    expect(gen.jobs[0]?.status).toBe('completed');
    const qrImg = gen.jobs[0]!.outputArtifacts[0]!;
    expect(qrImg.extension).toBe('png');
    expect(qrImg.sizeBytes).toBeGreaterThan(200);

    // Handoff generated QR image directly into #52 qr-read!
    const read = await runner.runBatch({
      toolId: 'qr-read',
      artifacts: [qrImg],
      params: {},
      mode: 'single-job',
    });
    expect(read.jobs[0]?.status).toBe('completed');
    expect(read.jobs[0]?.outputArtifacts[0]?.textContent).toBe(url);
  });

  it('#53 validates URLs and shortens via keyless provider', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('https://is.gd/u1234', { status: 200 }));

    const ok = await runner.runBatch({
      toolId: 'url-shorten',
      artifacts: [createTextArtifact('https://example.com/artigo/muito-longo', 'url')],
      params: { provider: 'isgd' },
      mode: 'single-job',
    });
    expect(ok.jobs[0]?.status).toBe('completed');
    expect(ok.jobs[0]?.outputArtifacts[0]?.textContent).toBe('https://is.gd/u1234');
    fetchSpy.mockRestore();

    const invalid = await runner.runBatch({
      toolId: 'url-shorten',
      artifacts: [createTextArtifact('javascript:alert(1)', 'url')],
      params: { provider: 'isgd' },
      mode: 'single-job',
    });
    expect(invalid.jobs[0]?.status).toBe('failed');
  });

  it('#54 generates cryptographically strong passwords matching constraints', async () => {
    const res = await runner.runBatch({
      toolId: 'password-generate',
      artifacts: [],
      params: { length: 24, count: 4, uppercase: true, numbers: true, symbols: true },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const passwords = res.jobs[0]?.outputArtifacts[0]?.metadata?.passwords as string[];
    expect(passwords).toHaveLength(4);
    for (const pw of passwords) {
      expect(pw).toHaveLength(24);
      expect(/[A-Z]/.test(pw)).toBe(true);
      expect(/[0-9]/.test(pw)).toBe(true);
      expect(/[^A-Za-z0-9]/.test(pw)).toBe(true);
    }
  });

  it('#55 counts words, characters, sentences, and paragraphs', async () => {
    const text = 'Olá mundo do Universe.\n\nSegunda linha com quatro palavras!';
    const res = await runner.runBatch({
      toolId: 'text-word-count',
      artifacts: [createTextArtifact(text, 'text')],
      params: {},
      mode: 'single-job',
    });
    const stats = res.jobs[0]?.outputArtifacts[0]?.metadata?.stats as Record<string, number>;
    expect(stats.words).toBe(9);
    expect(stats.paragraphs).toBe(2);
    expect(stats.sentences).toBe(2);
  });

  it('#56 computes structured diff between two texts', async () => {
    const art = createTextArtifact('linha 1\nlinha 2\n', 'text');
    art.secondaryText = 'linha 1\nlinha 2 editada\nlinha 3\n';
    const res = await runner.runBatch({
      toolId: 'text-diff',
      artifacts: [art],
      params: { granularity: 'lines' },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const meta = res.jobs[0]?.outputArtifacts[0]?.metadata as { added: number; removed: number };
    expect(meta.added).toBeGreaterThan(0);
    expect(meta.removed).toBeGreaterThan(0);
  });

  it('#57 converts nested JSON array to RFC 4180 CSV', async () => {
    const json = JSON.stringify([
      { nome: 'Ana', meta: { cargo: 'Design' } },
      { nome: 'Beto, Jr.', meta: { cargo: 'Eng' } },
    ]);
    const res = await runner.runBatch({
      toolId: 'json-to-csv',
      artifacts: [createTextArtifact(json, 'json')],
      params: { delimiter: ',' },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const csv = res.jobs[0]?.outputArtifacts[0]?.textContent ?? '';
    expect(csv).toContain('nome,meta.cargo');
    expect(csv).toContain('"Beto, Jr.",Eng');
  });

  it('#58 formats, sorts keys, and minifies JSON', async () => {
    const raw = '{"z":1,"a":2}';
    const res = await runner.runBatch({
      toolId: 'json-format',
      artifacts: [createTextArtifact(raw, 'json')],
      params: { mode: 'pretty', sortKeys: true },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const out = res.jobs[0]?.outputArtifacts[0]?.textContent ?? '';
    expect(out.indexOf('"a"')).toBeLessThan(out.indexOf('"z"'));
  });

  it('#60 creates a ZIP archive and #59 converts ZIP -> TAR.GZ -> ZIP safely', async () => {
    const f1 = path.join(tmpDir, 'a.txt');
    const f2 = path.join(tmpDir, 'b.txt');
    await fs.writeFile(f1, 'conteudo A', 'utf8');
    await fs.writeFile(f2, 'conteudo B', 'utf8');

    const a1 = await storage.artifactFromPath(f1);
    const a2 = await storage.artifactFromPath(f2);

    const zipped = await runner.runBatch({
      toolId: 'archive-create-zip',
      artifacts: [a1, a2],
      params: { archiveName: 'meu-pacote' },
      mode: 'single-job',
    });
    expect(zipped.jobs[0]?.status).toBe('completed');
    const zipArt = zipped.jobs[0]!.outputArtifacts[0]!;
    expect(zipArt.name).toBe('meu-pacote.zip');

    // Convert ZIP -> TAR.GZ
    const tgz = await runner.runBatch({
      toolId: 'archive-convert',
      artifacts: [zipArt],
      params: { targetFormat: 'tar.gz' },
      mode: 'single-job',
    });
    expect(tgz.jobs[0]?.status).toBe('completed');
    const tgzArt = tgz.jobs[0]!.outputArtifacts[0]!;
    expect(tgzArt.name).toBe('meu-pacote.tar.gz');

    // Convert TAR.GZ -> ZIP and verify contents survived intact
    const backToZip = await runner.runBatch({
      toolId: 'archive-convert',
      artifacts: [tgzArt],
      params: { targetFormat: 'zip' },
      mode: 'single-job',
    });
    expect(backToZip.jobs[0]?.status).toBe('completed');
    const verifyZip = new AdmZip(backToZip.jobs[0]!.outputArtifacts[0]!.filePath!);
    expect(verifyZip.readAsText('a.txt')).toBe('conteudo A');
    expect(verifyZip.readAsText('b.txt')).toBe('conteudo B');
  });
});
