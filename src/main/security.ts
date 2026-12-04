import { execFile, spawn } from 'node:child_process';
import path from 'node:path';

export interface ExecFileResult {
  stdout: string;
  stderr: string;
}

export interface SpawnStreamOptions {
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

/**
 * Spawns an external binary with shell: false, streaming stdout/stderr line-by-line
 * for live progress reporting and deterministic SIGTERM/SIGKILL cancellation.
 */
export function safeSpawnStreaming(
  command: string,
  args: string[],
  options?: SpawnStreamOptions,
): Promise<ExecFileResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options?.cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let stdoutBuf = '';
    let stderrBuf = '';
    let settled = false;

    const flushLines = (
      buf: string,
      chunk: string,
      cb?: (line: string) => void,
    ): string => {
      const combined = buf + chunk;
      const lines = combined.split(/\r\n|\n|\r/);
      const tail = lines.pop() ?? '';
      if (cb) {
        for (const line of lines) {
          if (line.length > 0) cb(line);
        }
      }
      return tail;
    };

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 1500);
      } catch {
        // ignore
      }
    };

    const timeoutMs = options?.timeoutMs ?? 600_000;
    const timer = setTimeout(() => {
      onAbort();
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('Tempo limite excedido ao executar o motor externo.'));
      }
    }, timeoutMs);

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    child.stdout.on('data', (data: Buffer) => {
      const text = data.toString('utf8');
      stdoutChunks.push(text);
      stdoutBuf = flushLines(stdoutBuf, text, options?.onStdoutLine);
    });

    child.stderr.on('data', (data: Buffer) => {
      const text = data.toString('utf8');
      stderrChunks.push(text);
      stderrBuf = flushLines(stderrBuf, text, options?.onStderrLine);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (stdoutBuf && options?.onStdoutLine) options.onStdoutLine(stdoutBuf);
      if (stderrBuf && options?.onStderrLine) options.onStderrLine(stderrBuf);

      const stdout = stdoutChunks.join('');
      const stderr = stderrChunks.join('');

      if (options?.signal?.aborted) {
        reject(new Error('Execução cancelada pelo usuário.'));
        return;
      }

      if (code !== 0) {
        const lastErrLine = stderr
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-3)
          .join(' | ');
        reject(new Error(lastErrLine || `Processo encerrado com código ${code}.`));
        return;
      }

      resolve({ stdout, stderr });
    });
  });
}

/**
 * Executes an external binary with an explicit argument array (never via shell)
 * and supports real cancellation via AbortSignal.
 */
export function safeExecFile(
  command: string,
  args: string[],
  options?: {
    cwd?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxBuffer?: number;
  },
): Promise<ExecFileResult> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        cwd: options?.cwd,
        timeout: options?.timeoutMs ?? 120_000,
        maxBuffer: options?.maxBuffer ?? 20 * 1024 * 1024,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
        if (error) {
          if (options?.signal?.aborted) {
            reject(new Error('Execução cancelada pelo usuário.'));
            return;
          }
          const detail = stderr?.trim() || error.message;
          reject(new Error(detail));
          return;
        }
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore if already exited
      }
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }
  });
}

export function validateHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL inválida. Informe um link completo começando com https:// ou http://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas links HTTP e HTTPS são suportados.');
  }
  return parsed;
}

export function sanitizeFilename(name: string, fallback = 'arquivo'): string {
  const base = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  const cleaned = base.replace(/^\.+/, '');
  return cleaned || fallback;
}

export function stripExtension(filename: string): string {
  const safe = sanitizeFilename(filename);
  if (safe.toLowerCase().endsWith('.tar.gz')) {
    return safe.slice(0, -7);
  }
  const idx = safe.lastIndexOf('.');
  return idx > 0 ? safe.slice(0, idx) : safe;
}

export function isPathInside(targetPath: string, parentDir: string): boolean {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
