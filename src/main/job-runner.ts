import crypto from 'node:crypto';
import { TOOL_MAP } from '@shared/catalog';
import type {
  Artifact,
  BatchRequest,
  BatchResult,
  JobProgressEvent,
  JobRecord,
} from '@shared/types';
import type { EngineManager } from './engine-manager';
import type { LocalStorageManager } from './storage';

export interface ToolExecutionContext {
  jobId: string;
  workDir: string;
  artifacts: Artifact[];
  params: Record<string, unknown>;
  signal: AbortSignal;
  storage: LocalStorageManager;
  engines: EngineManager;
  reportProgress: (progress: number, message?: string) => void;
  renderHtmlToPdf?: (
    html: string,
    options: { pageSize: 'A4' | 'Letter'; landscape: boolean; printBackground: boolean },
  ) => Promise<Buffer>;
}

export interface ToolExecutionOutput {
  artifacts: Artifact[];
  summary?: string;
}

export type ToolExecutor = (ctx: ToolExecutionContext) => Promise<ToolExecutionOutput>;

const MAX_CONCURRENCY = 2;

export class JobRunner {
  private readonly controllers = new Map<string, AbortController>();

  constructor(
    private readonly storage: LocalStorageManager,
    private readonly engines: EngineManager,
    private readonly executors: Record<string, ToolExecutor>,
    private readonly onProgress?: (event: JobProgressEvent) => void,
    private readonly renderHtmlToPdf?: ToolExecutionContext['renderHtmlToPdf'],
  ) {}

  cancelJob(jobId: string): boolean {
    const controller = this.controllers.get(jobId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async runBatch(request: BatchRequest): Promise<BatchResult> {
    const tool = TOOL_MAP[request.toolId];
    if (!tool) {
      throw new Error(`Ferramenta desconhecida: ${request.toolId}`);
    }
    const executor = this.executors[request.toolId];
    if (!executor || !tool.available) {
      throw new Error(`A ferramenta "${tool.name}" estará disponível na Onda ${tool.wave}.`);
    }

    const batchId = `batch-${crypto.randomUUID()}`;
    const groups: Artifact[][] =
      request.mode === 'per-artifact' && request.artifacts.length > 1
        ? request.artifacts.map((art) => [art])
        : [request.artifacts];

    const results: JobRecord[] = new Array(groups.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < groups.length) {
        const index = cursor;
        cursor += 1;
        const groupArtifacts = groups[index] ?? [];
        results[index] = await this.executeSingleJob(
          tool.id,
          tool.name,
          executor,
          groupArtifacts,
          request.params,
          batchId,
        );
      }
    };

    const concurrency = Math.min(MAX_CONCURRENCY, groups.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return { batchId, jobs: results };
  }

  private async executeSingleJob(
    toolId: string,
    toolName: string,
    executor: ToolExecutor,
    inputArtifacts: Artifact[],
    params: Record<string, unknown>,
    batchId: string,
  ): Promise<JobRecord> {
    const jobId = `job-${crypto.randomUUID()}`;
    const controller = new AbortController();
    this.controllers.set(jobId, controller);

    const record: JobRecord = {
      id: jobId,
      batchId,
      toolId,
      toolName,
      status: 'running',
      progress: 0,
      createdAt: Date.now(),
      inputArtifacts,
      outputArtifacts: [],
      params,
    };

    const emit = (progress: number, message?: string) => {
      record.progress = Math.max(0, Math.min(100, Math.round(progress)));
      this.onProgress?.({
        jobId,
        batchId,
        toolId,
        status: record.status,
        progress: record.progress,
        message,
      });
    };

    emit(5, 'Preparando…');

    try {
      await this.storage.init();
      const workDir = await this.storage.createJobWorkDir(jobId);

      const output = await executor({
        jobId,
        workDir,
        artifacts: inputArtifacts,
        params,
        signal: controller.signal,
        storage: this.storage,
        engines: this.engines,
        reportProgress: emit,
        renderHtmlToPdf: this.renderHtmlToPdf,
      });

      if (controller.signal.aborted) {
        record.status = 'cancelled';
        record.error = 'Execução cancelada.';
      } else {
        record.status = 'completed';
        record.progress = 100;
        record.completedAt = Date.now();
        record.outputArtifacts = output.artifacts;
        record.summary = output.summary;
        await this.storage.appendRecent(record);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        record.status = 'cancelled';
        record.error = 'Execução cancelada.';
      } else {
        record.status = 'failed';
        record.error = err instanceof Error ? err.message : 'Erro inesperado ao processar.';
      }
      record.completedAt = Date.now();
    } finally {
      this.controllers.delete(jobId);
      this.onProgress?.({
        jobId,
        batchId,
        toolId,
        status: record.status,
        progress: record.progress,
        message: record.error ?? record.summary,
      });
    }

    return record;
  }
}
