import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import AdmZip from 'adm-zip';
import { diffLines, diffWords } from 'diff';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import sharp from 'sharp';
import tar from 'tar-stream';
import type { ToolExecutor } from '../job-runner';
import { sanitizeFilename, stripExtension, validateHttpUrl } from '../security';

async function readArtifactText(artifact?: { filePath?: string; textContent?: string }): Promise<string> {
  if (!artifact) return '';
  if (typeof artifact.textContent === 'string') return artifact.textContent;
  if (artifact.filePath) {
    return fs.readFile(artifact.filePath, 'utf8');
  }
  return '';
}

function flattenObject(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenObject(value as Record<string, unknown>, fullKey));
    } else if (Array.isArray(value)) {
      result[fullKey] = JSON.stringify(value);
    } else if (value === null || value === undefined) {
      result[fullKey] = '';
    } else {
      result[fullKey] = String(value);
    }
  }
  return result;
}

function escapeCsvCell(value: string, delimiter: string): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');
  if (!needsQuotes) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonKeys);
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortJsonKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function sanitizeArchiveEntryName(rawName: string): string | null {
  const normalized = path.posix.normalize(rawName.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!normalized || normalized === '.' || normalized.startsWith('..') || normalized.includes('/../')) {
    return null;
  }
  return normalized;
}

interface ArchiveEntry {
  name: string;
  data: Buffer;
}

async function readTarBuffer(tarBuffer: Buffer): Promise<ArchiveEntry[]> {
  return new Promise((resolve, reject) => {
    const extract = tar.extract();
    const entries: ArchiveEntry[] = [];

    extract.on('entry', (header, stream, next) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: unknown) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
      });
      stream.on('end', () => {
        if (header.type === 'file') {
          const safeName = sanitizeArchiveEntryName(header.name);
          if (safeName) {
            entries.push({ name: safeName, data: Buffer.concat(chunks) });
          }
        }
        next();
      });
      stream.on('error', reject);
    });

    extract.on('finish', () => resolve(entries));
    extract.on('error', reject);

    Readable.from(tarBuffer).pipe(extract);
  });
}

async function packTarBuffer(entries: ArchiveEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pack = tar.pack();
    const chunks: Buffer[] = [];
    pack.on('data', (chunk: unknown) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    });
    pack.on('end', () => resolve(Buffer.concat(chunks)));
    pack.on('error', reject);

    for (const entry of entries) {
      pack.entry({ name: entry.name, size: entry.data.length }, entry.data);
    }
    pack.finalize();
  });
}

export const utilityExecutors: Record<string, ToolExecutor> = {
  // #51 Gerar QR Code
  'qr-generate': async (ctx) => {
    const text = (await readArtifactText(ctx.artifacts[0])).trim();
    if (!text) throw new Error('Informe um link ou texto para gerar o QR Code.');

    const format = String(ctx.params.format ?? 'png');
    const size = Math.max(128, Math.min(2048, Number(ctx.params.size ?? 512)));
    const darkColor = String(ctx.params.darkColor ?? '#1d1d1f');
    const lightColor = String(ctx.params.lightColor ?? '#ffffff');

    ctx.reportProgress(40, 'Gerando QR Code…');

    if (format === 'svg') {
      const svg = await QRCode.toString(text, {
        type: 'svg',
        width: size,
        margin: 2,
        color: { dark: darkColor, light: lightColor },
      });
      const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'qrcode.svg', svg, {
        encodedText: text,
      });
      return { artifacts: [artifact], summary: 'QR Code SVG gerado.' };
    }

    const buffer = await QRCode.toBuffer(text, {
      type: 'png',
      width: size,
      margin: 2,
      color: { dark: darkColor, light: lightColor },
    });
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'qrcode.png', buffer, {
      encodedText: text,
      width: size,
    });
    return { artifacts: [artifact], summary: `QR Code PNG (${size}×${size}px) gerado.` };
  },

  // #52 Ler QR Code de uma imagem
  'qr-read': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione uma imagem contendo um QR Code.');

    ctx.reportProgress(35, 'Analisando imagem…');
    const { data, info } = await sharp(input.filePath)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    if (!decoded) {
      throw new Error('Nenhum QR Code encontrado nesta imagem. Tente uma foto mais nítida ou com melhor contraste.');
    }

    const text = decoded.data;
    const isUrl = /^https?:\/\/\S+$/i.test(text.trim());
    const artifact = await ctx.storage.writeOutputFile(
      ctx.workDir,
      `${stripExtension(input.name)}-qr.txt`,
      text,
      { decodedText: text, isUrl },
    );
    artifact.textContent = text;
    if (isUrl) artifact.kind = 'url';

    return { artifacts: [artifact], summary: text };
  },

  // #53 Encurtar links
  'url-shorten': async (ctx) => {
    const raw = (await readArtifactText(ctx.artifacts[0])).trim();
    const validUrl = validateHttpUrl(raw);
    const provider = String(ctx.params.provider ?? 'isgd');

    ctx.reportProgress(30, 'Encurtando link…');

    const tryIsGd = async (): Promise<string> => {
      const endpoint = `https://is.gd/create.php?format=simple&url=${encodeURIComponent(validUrl.toString())}`;
      const res = await fetch(endpoint, { signal: ctx.signal });
      const body = (await res.text()).trim();
      if (!res.ok || !body.startsWith('http')) {
        throw new Error(body || 'is.gd não retornou um link curto.');
      }
      return body;
    };

    const tryTinyUrl = async (): Promise<string> => {
      const endpoint = `https://tinyurl.com/api-create.php?url=${encodeURIComponent(validUrl.toString())}`;
      const res = await fetch(endpoint, { signal: ctx.signal });
      const body = (await res.text()).trim();
      if (!res.ok || !body.startsWith('http')) {
        throw new Error(body || 'TinyURL não retornou um link curto.');
      }
      return body;
    };

    let shortUrl = '';
    const order = provider === 'tinyurl' ? [tryTinyUrl, tryIsGd] : [tryIsGd, tryTinyUrl];
    let lastError: Error | undefined;
    for (const fn of order) {
      try {
        shortUrl = await fn();
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (!shortUrl) {
      throw new Error(
        `Não foi possível encurtar o link (verifique sua conexão): ${lastError?.message ?? 'erro de rede'}`,
      );
    }

    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'link-curto.txt', shortUrl, {
      originalUrl: validUrl.toString(),
      shortUrl,
    });
    artifact.kind = 'url';
    artifact.textContent = shortUrl;

    return { artifacts: [artifact], summary: shortUrl };
  },

  // #54 Gerar senhas fortes
  'password-generate': async (ctx) => {
    const length = Math.max(8, Math.min(64, Number(ctx.params.length ?? 20)));
    const count = Math.max(1, Math.min(20, Number(ctx.params.count ?? 5)));
    const useUpper = ctx.params.uppercase !== false;
    const useNumbers = ctx.params.numbers !== false;
    const useSymbols = ctx.params.symbols !== false;

    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const numbers = '23456789';
    const symbols = '!@#$%^&*()-_=+[]{}';

    const groups = [lower];
    if (useUpper) groups.push(upper);
    if (useNumbers) groups.push(numbers);
    if (useSymbols) groups.push(symbols);

    const pool = groups.join('');
    const passwords: string[] = [];

    for (let i = 0; i < count; i += 1) {
      const chars: string[] = [];
      for (const group of groups) {
        chars.push(group[crypto.randomInt(0, group.length)]!);
      }
      while (chars.length < length) {
        chars.push(pool[crypto.randomInt(0, pool.length)]!);
      }
      // Fisher-Yates shuffle with CSPRNG
      for (let j = chars.length - 1; j > 0; j -= 1) {
        const k = crypto.randomInt(0, j + 1);
        const tmp = chars[j]!;
        chars[j] = chars[k]!;
        chars[k] = tmp;
      }
      passwords.push(chars.join(''));
    }

    const entropyBits = Math.round(length * Math.log2(pool.length));
    const text = passwords.join('\n');
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'senhas.txt', text, {
      passwords,
      entropyBits,
      length,
    });
    artifact.textContent = text;

    return {
      artifacts: [artifact],
      summary: `${count} senha(s) de ${length} caracteres (~${entropyBits} bits de entropia).`,
    };
  },

  // #55 Contar palavras e caracteres
  'text-word-count': async (ctx) => {
    const text = await readArtifactText(ctx.artifacts[0]);
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const characters = text.length;
    const charactersNoSpaces = text.replace(/\s/g, '').length;
    const lines = text ? text.split(/\r?\n/).length : 0;
    const paragraphs = trimmed ? trimmed.split(/\r?\n\s*\r?\n/).filter((p) => p.trim()).length : 0;
    const sentences = trimmed
      ? trimmed.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim()).length
      : 0;
    const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0;

    const stats = {
      words,
      characters,
      charactersNoSpaces,
      lines,
      paragraphs,
      sentences,
      readingMinutes,
    };

    const report = [
      `Palavras: ${words}`,
      `Caracteres: ${characters}`,
      `Caracteres (sem espaços): ${charactersNoSpaces}`,
      `Frases: ${sentences}`,
      `Parágrafos: ${paragraphs}`,
      `Linhas: ${lines}`,
      `Tempo de leitura estimado: ${readingMinutes} min`,
    ].join('\n');

    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'contagem.txt', report, {
      stats,
    });
    artifact.textContent = report;

    return {
      artifacts: [artifact],
      summary: `${words} palavras · ${characters} caracteres · ${readingMinutes} min de leitura`,
    };
  },

  // #56 Comparar diferenças entre dois textos
  'text-diff': async (ctx) => {
    const first = ctx.artifacts[0];
    const leftText = await readArtifactText(first);
    const rightText =
      typeof first?.secondaryText === 'string'
        ? first.secondaryText
        : await readArtifactText(ctx.artifacts[1]);

    const granularity = String(ctx.params.granularity ?? 'lines');
    const parts = granularity === 'words' ? diffWords(leftText, rightText) : diffLines(leftText, rightText);

    let added = 0;
    let removed = 0;
    let unchanged = 0;
    const formattedLines: string[] = [];

    for (const part of parts) {
      const count = part.count ?? 1;
      if (part.added) {
        added += count;
        formattedLines.push(`+ ${part.value}`);
      } else if (part.removed) {
        removed += count;
        formattedLines.push(`- ${part.value}`);
      } else {
        unchanged += count;
        formattedLines.push(`  ${part.value}`);
      }
    }

    const report = formattedLines.join(granularity === 'words' ? '' : '');
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, 'diferencas.diff.txt', report, {
      parts: parts.map((p) => ({
        value: p.value,
        added: Boolean(p.added),
        removed: Boolean(p.removed),
      })),
      added,
      removed,
      unchanged,
    });
    artifact.textContent = report;

    return {
      artifacts: [artifact],
      summary: `+${added} adições · -${removed} remoções`,
    };
  },

  // #57 Converter JSON → CSV
  'json-to-csv': async (ctx) => {
    const raw = await readArtifactText(ctx.artifacts[0]);
    if (!raw.trim()) throw new Error('Cole ou selecione um JSON válido.');

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`JSON inválido: ${err instanceof Error ? err.message : 'erro de sintaxe'}`);
    }

    let rows: unknown[];
    if (Array.isArray(parsed)) {
      rows = parsed;
    } else if (parsed !== null && typeof parsed === 'object') {
      const firstArrayVal = Object.values(parsed as Record<string, unknown>).find((v) =>
        Array.isArray(v),
      );
      rows = Array.isArray(firstArrayVal) ? firstArrayVal : [parsed];
    } else {
      throw new Error('O JSON precisa conter um objeto ou uma lista de objetos.');
    }

    if (rows.length === 0) {
      throw new Error('A lista JSON está vazia.');
    }

    const flatRows = rows.map((row) => {
      if (row !== null && typeof row === 'object' && !Array.isArray(row)) {
        return flattenObject(row as Record<string, unknown>);
      }
      return { value: String(row ?? '') };
    });

    const headers: string[] = [];
    const headerSet = new Set<string>();
    for (const row of flatRows) {
      for (const key of Object.keys(row)) {
        if (!headerSet.has(key)) {
          headerSet.add(key);
          headers.push(key);
        }
      }
    }

    const delimiter = String(ctx.params.delimiter ?? ',');
    const lines = [
      headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
      ...flatRows.map((row) =>
        headers.map((h) => escapeCsvCell(row[h] ?? '', delimiter)).join(delimiter),
      ),
    ];

    const csv = `\uFEFF${lines.join('\r\n')}`;
    const baseName = ctx.artifacts[0]?.name ? stripExtension(ctx.artifacts[0].name) : 'dados';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.csv`, csv, {
      rowCount: flatRows.length,
      columnCount: headers.length,
    });
    artifact.textContent = csv;

    return {
      artifacts: [artifact],
      summary: `${flatRows.length} linha(s) e ${headers.length} coluna(s) exportadas em CSV.`,
    };
  },

  // #58 Formatar JSON
  'json-format': async (ctx) => {
    const raw = await readArtifactText(ctx.artifacts[0]);
    if (!raw.trim()) throw new Error('Cole ou selecione um JSON para formatar.');

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`JSON inválido: ${err instanceof Error ? err.message : 'erro de sintaxe'}`);
    }

    const mode = String(ctx.params.mode ?? 'pretty');
    const sortKeys = Boolean(ctx.params.sortKeys);
    const data = sortKeys ? sortJsonKeys(parsed) : parsed;
    const indent = mode === 'minify' ? 0 : mode === 'pretty4' ? 4 : 2;
    const formatted = JSON.stringify(data, null, indent);

    const baseName = ctx.artifacts[0]?.name ? stripExtension(ctx.artifacts[0].name) : 'formatado';
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.json`, formatted);
    artifact.textContent = formatted;

    return {
      artifacts: [artifact],
      summary: mode === 'minify' ? 'JSON validado e minificado.' : 'JSON validado e formatado.',
    };
  },

  // #59 Converter arquivos ZIP ↔ TAR / TAR.GZ
  'archive-convert': async (ctx) => {
    const input = ctx.artifacts[0];
    if (!input?.filePath) throw new Error('Selecione um arquivo .zip, .tar ou .tar.gz.');

    const targetFormat = String(ctx.params.targetFormat ?? 'tar.gz');
    const lowerName = input.name.toLowerCase();
    ctx.reportProgress(25, 'Lendo pacote compactado…');

    let entries: ArchiveEntry[] = [];
    if (lowerName.endsWith('.zip')) {
      const zip = new AdmZip(input.filePath);
      for (const entry of zip.getEntries()) {
        if (entry.isDirectory) continue;
        const safeName = sanitizeArchiveEntryName(entry.entryName);
        if (safeName) {
          entries.push({ name: safeName, data: entry.getData() });
        }
      }
    } else if (lowerName.endsWith('.tar.gz') || lowerName.endsWith('.tgz')) {
      const gzData = await fs.readFile(input.filePath);
      const tarData = zlib.gunzipSync(gzData);
      entries = await readTarBuffer(tarData);
    } else if (lowerName.endsWith('.tar')) {
      const tarData = await fs.readFile(input.filePath);
      entries = await readTarBuffer(tarData);
    } else if (lowerName.endsWith('.gz')) {
      const gzData = await fs.readFile(input.filePath);
      const decompressed = zlib.gunzipSync(gzData);
      const innerName = stripExtension(input.name) || 'arquivo';
      entries = [{ name: innerName, data: decompressed }];
    } else {
      throw new Error('Formato não suportado. Use .zip, .tar, .tar.gz ou .tgz.');
    }

    if (entries.length === 0) {
      throw new Error('O pacote selecionado não contém arquivos.');
    }

    ctx.reportProgress(65, `Convertendo para ${targetFormat.toUpperCase()}…`);
    const baseName = stripExtension(input.name);

    if (targetFormat === 'zip') {
      const outZip = new AdmZip();
      for (const entry of entries) {
        outZip.addFile(entry.name, entry.data);
      }
      const artifact = await ctx.storage.writeOutputFile(
        ctx.workDir,
        `${baseName}.zip`,
        outZip.toBuffer(),
        { entryCount: entries.length },
      );
      return { artifacts: [artifact], summary: `${entries.length} arquivo(s) convertidos para ZIP.` };
    }

    const tarBuf = await packTarBuffer(entries);
    if (targetFormat === 'tar') {
      const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.tar`, tarBuf, {
        entryCount: entries.length,
      });
      return { artifacts: [artifact], summary: `${entries.length} arquivo(s) convertidos para TAR.` };
    }

    const gzBuf = zlib.gzipSync(tarBuf, { level: 6 });
    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, `${baseName}.tar.gz`, gzBuf, {
      entryCount: entries.length,
    });
    return { artifacts: [artifact], summary: `${entries.length} arquivo(s) convertidos para TAR.GZ.` };
  },

  // #60 Criar arquivos ZIP a partir de vários arquivos
  'archive-create-zip': async (ctx) => {
    const fileArtifacts = ctx.artifacts.filter((a) => Boolean(a.filePath));
    if (fileArtifacts.length === 0) {
      throw new Error('Adicione pelo menos um arquivo para compactar em ZIP.');
    }

    const rawName = String(ctx.params.archiveName ?? 'arquivos').trim() || 'arquivos';
    const zipName = `${stripExtension(sanitizeFilename(rawName, 'arquivos'))}.zip`;
    const zip = new AdmZip();
    const usedNames = new Set<string>();

    for (let i = 0; i < fileArtifacts.length; i += 1) {
      const item = fileArtifacts[i]!;
      let entryName = sanitizeFilename(item.name, `arquivo-${i + 1}`);
      if (usedNames.has(entryName)) {
        const ext = path.extname(entryName);
        const stem = ext ? entryName.slice(0, -ext.length) : entryName;
        let counter = 2;
        while (usedNames.has(`${stem}-${counter}${ext}`)) counter += 1;
        entryName = `${stem}-${counter}${ext}`;
      }
      usedNames.add(entryName);
      const data = await fs.readFile(item.filePath!);
      zip.addFile(entryName, data);
      ctx.reportProgress(15 + ((i + 1) / fileArtifacts.length) * 70, `Compactando ${entryName}…`);
    }

    const artifact = await ctx.storage.writeOutputFile(ctx.workDir, zipName, zip.toBuffer(), {
      fileCount: fileArtifacts.length,
    });
    return {
      artifacts: [artifact],
      summary: `${fileArtifacts.length} arquivo(s) compactados em ${zipName}.`,
    };
  },
};
