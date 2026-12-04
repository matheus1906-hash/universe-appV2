import fs from 'node:fs/promises';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { ToolExecutor } from '../job-runner';
import { sanitizeFilename, stripExtension } from '../security';

export const formatExecutors: Record<string, ToolExecutor> = {
  // #68 Converter arquivos de legenda SRT → VTT
  'srt-to-vtt': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input) throw new Error('Selecione um arquivo de legenda .srt.');

    const raw =
      typeof input.textContent === 'string'
        ? input.textContent
        : input.filePath
          ? await fs.readFile(input.filePath, 'utf8')
          : '';

    if (!raw.trim()) throw new Error('O arquivo SRT está vazio.');

    ctx.reportProgress(40, 'Convertendo timestamps SRT → WebVTT…');
    const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.trim().split(/\n{2,}/);
    const vttBlocks: string[] = [];

    for (const block of blocks) {
      const lines = block.split('\n');
      if (lines.length === 0) continue;
      // Drop pure numeric SRT index line when followed by timestamp
      const startIndex =
        lines.length >= 2 && /^\d+$/.test(lines[0]!.trim()) && lines[1]!.includes('-->') ? 1 : 0;
      const cueLines = lines.slice(startIndex).map((line, idx) => {
        if (idx === 0 && line.includes('-->')) {
          return line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
        }
        return line;
      });
      if (cueLines.length > 0) {
        vttBlocks.push(cueLines.join('\n'));
      }
    }

    const vtt = `WEBVTT\n\n${vttBlocks.join('\n\n')}\n`;
    const baseName = input.name ? stripExtension(input.name) : 'legenda';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.vtt`, vtt, {
      cueCount: vttBlocks.length,
    });
    artifact.textContent = vtt;

    return {
      artifacts: [artifact],
      summary: `${vttBlocks.length} legenda(s) convertida(s) para WebVTT.`,
    };
  },

  // #70 Converter CSV → Excel (.xlsx)
  'csv-to-excel': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input) throw new Error('Selecione um arquivo CSV.');

    const raw =
      typeof input.textContent === 'string'
        ? input.textContent
        : input.filePath
          ? await fs.readFile(input.filePath, 'utf8')
          : '';

    if (!raw.trim()) throw new Error('O arquivo CSV está vazio.');

    ctx.reportProgress(30, 'Lendo colunas CSV…');
    const parsed = Papa.parse<string[]>(raw.replace(/^\uFEFF/, ''), {
      skipEmptyLines: true,
      delimitersToGuess: [',', ';', '\t', '|'],
    });

    const rows = parsed.data;
    if (rows.length === 0) {
      throw new Error('Nenhuma linha válida encontrada no CSV.');
    }

    const rawSheetName = String(ctx.params.sheetName ?? 'Dados').trim() || 'Dados';
    const sheetName = sanitizeFilename(rawSheetName, 'Dados').slice(0, 31);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Universe';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    rows.forEach((row) => sheet.addRow(row));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FF1D1D1F' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2F2F7' },
    };

    const colCount = Math.max(...rows.map((r) => r.length));
    for (let c = 1; c <= colCount; c += 1) {
      let maxLen = 10;
      for (const row of rows) {
        const val = row[c - 1] ?? '';
        maxLen = Math.max(maxLen, Math.min(48, String(val).length + 3));
      }
      sheet.getColumn(c).width = maxLen;
    }

    if (colCount > 0) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: colCount },
      };
    }

    ctx.reportProgress(75, 'Gerando arquivo XLSX…');
    const outBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const baseName = input.name ? stripExtension(input.name) : 'planilha';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.xlsx`, outBuffer, {
      rowCount: rows.length,
      columnCount: colCount,
    });

    return {
      artifacts: [artifact],
      summary: `Planilha Excel gerada (${rows.length} linhas × ${colCount} colunas).`,
    };
  },
};
