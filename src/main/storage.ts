import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractExtension, inferArtifactKind, mimeForExtension } from '@shared/handoff';
import type { Artifact, JobRecord, UserPreferences } from '@shared/types';
import { sanitizeFilename } from './security';

const MAX_RECENTS = 40;
const TEMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export class LocalStorageManager {
  readonly dataDir: string;
  readonly tempDir: string;
  private readonly prefsPath: string;
  private readonly recentsPath: string;
  private recentsLock: Promise<void> = Promise.resolve();

  constructor(baseDataDir?: string) {
    this.dataDir = baseDataDir ?? path.join(os.homedir(), '.universe-app');
    this.tempDir = path.join(this.dataDir, 'temp');
    this.prefsPath = path.join(this.dataDir, 'preferences.json');
    this.recentsPath = path.join(this.dataDir, 'recents.json');
  }

  async init(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.mkdir(this.tempDir, { recursive: true });
  }

  async createJobWorkDir(jobId: string): Promise<string> {
    const dir = path.join(this.tempDir, sanitizeFilename(jobId, 'job'));
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  async writeOutputFile(
    workDir: string,
    filename: string,
    data: Buffer | Uint8Array | string,
    metadata?: Record<string, unknown>,
  ): Promise<Artifact> {
    const safeName = sanitizeFilename(filename, 'saida');
    const outPath = path.join(workDir, safeName);
    await fs.writeFile(outPath, data);
    const stat = await fs.stat(outPath);
    const ext = extractExtension(safeName);
    const kind = inferArtifactKind(safeName);
    return {
      id: `art-${crypto.randomUUID()}`,
      name: safeName,
      kind,
      extension: ext,
      mimeType: mimeForExtension(ext),
      sizeBytes: stat.size,
      filePath: outPath,
      metadata,
    };
  }

  async artifactFromPath(filePath: string): Promise<Artifact> {
    const resolved = path.resolve(filePath);
    const stat = await fs.stat(resolved);
    const name = path.basename(resolved);
    const ext = extractExtension(name);
    const kind = inferArtifactKind(name);
    return {
      id: `art-${crypto.randomUUID()}`,
      name,
      kind,
      extension: ext,
      mimeType: mimeForExtension(ext),
      sizeBytes: stat.size,
      filePath: resolved,
    };
  }

  getDefaultPreferences(): UserPreferences {
    return {
      theme: 'system',
      defaultView: 'spatial',
      defaultSaveDir: path.join(os.homedir(), 'Downloads', 'Universe'),
      reducedMotionOverride: false,
      urlShortenerProvider: 'isgd',
    };
  }

  async getPreferences(): Promise<UserPreferences> {
    const defaults = this.getDefaultPreferences();
    try {
      const raw = await fs.readFile(this.prefsPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<UserPreferences>;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  }

  async setPreferences(partial: Partial<UserPreferences>): Promise<UserPreferences> {
    await this.init();
    const current = await this.getPreferences();
    const next: UserPreferences = { ...current, ...partial };
    await fs.writeFile(this.prefsPath, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  async listRecents(): Promise<JobRecord[]> {
    try {
      const raw = await fs.readFile(this.recentsPath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as JobRecord[]) : [];
    } catch {
      return [];
    }
  }

  async appendRecent(job: JobRecord): Promise<void> {
    const run = async () => {
      await this.init();
      const existing = await this.listRecents();
      const filtered = existing.filter((item) => item.id !== job.id);
      const next = [job, ...filtered].slice(0, MAX_RECENTS);
      await fs.writeFile(this.recentsPath, JSON.stringify(next, null, 2), 'utf8');
    };
    const nextLock = this.recentsLock.then(run, run);
    this.recentsLock = nextLock;
    return nextLock;
  }

  async clearRecents(): Promise<void> {
    const run = async () => {
      await this.init();
      await fs.writeFile(this.recentsPath, '[]', 'utf8');
    };
    const nextLock = this.recentsLock.then(run, run);
    this.recentsLock = nextLock;
    return nextLock;
  }

  async cleanTemp(maxAgeMs = TEMP_MAX_AGE_MS): Promise<{ removedFiles: number }> {
    await this.init();
    let removedFiles = 0;
    const now = Date.now();
    const entries = await fs.readdir(this.tempDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const fullPath = path.join(this.tempDir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (maxAgeMs === 0 || now - stat.mtimeMs >= maxAgeMs) {
          await fs.rm(fullPath, { recursive: true, force: true });
          removedFiles += 1;
        }
      } catch {
        // ignore race
      }
    }
    return { removedFiles };
  }
}
