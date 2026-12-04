import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTextArtifact } from '@shared/handoff';
import { EngineManager } from '@main/engine-manager';
import { JobRunner } from '@main/job-runner';
import { LocalStorageManager } from '@main/storage';
import { WAVE_1_EXECUTORS } from '@main/tools/registry';

describe('Wave 1 Format Tools (#68, #70) & Batch Runner', () => {
  let tmpDir: string;
  let storage: LocalStorageManager;
  let runner: JobRunner;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-fmt-'));
    storage = new LocalStorageManager(tmpDir);
    await storage.init();
    runner = new JobRunner(storage, new EngineManager(), WAVE_1_EXECUTORS);
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('#68 converts SRT subtitles to valid WebVTT', async () => {
    const srt = `1\r\n00:00:01,500 --> 00:00:04,250\r\nOlá Universe!\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,800\r\nSegunda legenda.\r\n`;
    const res = await runner.runBatch({
      toolId: 'srt-to-vtt',
      artifacts: [createTextArtifact(srt, 'subtitle')],
      params: {},
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const vtt = res.jobs[0]?.outputArtifacts[0]?.textContent ?? '';
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:01.500 --> 00:00:04.250');
    expect(vtt).toContain('00:00:05.000 --> 00:00:07.800');
  });

  it('#70 converts semicolon-delimited Brazilian CSV into a styled Excel workbook', async () => {
    const csv = 'Produto;Preço;Estoque\nMacBook;12999;5\niPad;5499;12\n';
    const res = await runner.runBatch({
      toolId: 'csv-to-excel',
      artifacts: [createTextArtifact(csv, 'csv')],
      params: { sheetName: 'Produtos' },
      mode: 'single-job',
    });
    expect(res.jobs[0]?.status).toBe('completed');
    const xlsxPath = res.jobs[0]!.outputArtifacts[0]!.filePath!;

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(xlsxPath);
    const sheet = wb.getWorksheet('Produtos');
    expect(sheet).toBeDefined();
    expect(sheet?.rowCount).toBe(3);
    expect(sheet?.getRow(1).getCell(1).value).toBe('Produto');
    expect(sheet?.getRow(2).getCell(2).value).toBe('12999');
  });

  it('executes per-artifact Batch jobs concurrently and records them in Recents', async () => {
    const csv1 = createTextArtifact('a,b\n1,2', 'csv');
    const csv2 = createTextArtifact('x,y\n3,4', 'csv');
    const batch = await runner.runBatch({
      toolId: 'csv-to-excel',
      artifacts: [csv1, csv2],
      params: { sheetName: 'Dados' },
      mode: 'per-artifact',
    });
    expect(batch.jobs).toHaveLength(2);
    expect(batch.jobs.every((j) => j.status === 'completed')).toBe(true);

    const recents = await storage.listRecents();
    expect(recents.length).toBeGreaterThanOrEqual(2);
  });
});
