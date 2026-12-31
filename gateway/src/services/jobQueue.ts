import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import type {
  ApprovedWorkflowId,
  GenerationMode,
  JobParameters,
  LocalJobSummary,
  LocalQueueSnapshot,
} from '../types.js';
import { logger } from '../utils/logger.js';
import {
  type ComfyOutputAssetRef,
  checkComfyPromptHistory,
  interruptComfyExecution,
  submitPromptToComfy,
  uploadImageToComfy,
} from './comfyClient.js';
import type { ComfyWsBridge, InternalPromptEvent } from './comfyWs.js';
import { historyStore } from './historyStore.js';
import { buildApprovedPromptGraph } from './workflowRegistry.js';

export class QueueFullError extends Error {
  constructor() {
    super(`Queue is full (maximum ${config.maxQueueSize} jobs allowed).`);
    this.name = 'QueueFullError';
  }
}

interface InternalJobRecord {
  public: LocalJobSummary;
  visitorId: string;
  workflowId: ApprovedWorkflowId;
  promptId: string | null;
  uploadBuffer: Buffer | null;
  uploadMimeType: 'image/png' | 'image/jpeg' | 'image/webp' | null;
  cancelRequested: boolean;
}

const MAX_RECENT_FINISHED = 12;
const IMAGE_JOB_TIMEOUT_MS = 5 * 60 * 1000;
const VIDEO_JOB_TIMEOUT_MS = 15 * 60 * 1000;
const POLL_INTERVAL_MS = 1500;

export interface EnqueueJobRequest {
  visitorId: string;
  workflowId: ApprovedWorkflowId;
  mode: GenerationMode;
  prompt: string;
  negativePrompt: string;
  params: JobParameters;
  uploadBuffer?: Buffer;
  uploadMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
}

export class BoundedJobQueue extends EventEmitter {
  private activeJob: InternalJobRecord | null = null;
  private readonly pendingJobs: InternalJobRecord[] = [];
  private readonly recentFinished: Array<{ visitorId: string; summary: LocalJobSummary }> = [];
  private readonly allJobs = new Map<string, InternalJobRecord>();
  private readonly maxConcurrent = config.maxConcurrentJobs;
  private readonly maxQueueSize = config.maxQueueSize;
  private comfyWs: ComfyWsBridge | null = null;
  private workerRunning = false;
  private activeWaiter: {
    promptId: string;
    resolve: (outcome: 'completed' | 'failed' | 'interrupted' | 'timeout') => void;
    timer: NodeJS.Timeout;
    poller: NodeJS.Timeout;
  } | null = null;

  public attachComfyWs(ws: ComfyWsBridge): void {
    this.comfyWs = ws;
    ws.on('prompt_event', (event: InternalPromptEvent) => {
      this.handlePromptEvent(event);
    });
  }

  public canEnqueue(): boolean {
    const count = (this.activeJob ? 1 : 0) + this.pendingJobs.length;
    return count < this.maxQueueSize;
  }

  public enqueue(request: EnqueueJobRequest): LocalJobSummary {
    if (!this.canEnqueue()) {
      throw new QueueFullError();
    }

    const id = crypto.randomUUID();
    const record: InternalJobRecord = {
      visitorId: request.visitorId,
      workflowId: request.workflowId,
      promptId: null,
      uploadBuffer: request.uploadBuffer ?? null,
      uploadMimeType: request.uploadMimeType ?? null,
      cancelRequested: false,
      public: {
        id,
        workflowId: request.workflowId,
        mode: request.mode,
        status: 'queued',
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        params: request.params,
        progress: 0,
        progressStep: 0,
        progressMax: request.params.steps,
        statusMessage: 'Queued — waiting for GPU slot',
        errorMessage: null,
        outputs: [],
        queuePosition: this.pendingJobs.length + (this.activeJob ? 1 : 0) + 1,
        createdAt: new Date().toISOString(),
        startedAt: null,
        completedAt: null,
      },
    };

    this.pendingJobs.push(record);
    this.allJobs.set(id, record);
    this.recomputeQueuePositions();
    this.emitUpdate(record);
    void this.runWorker();

    return structuredClone(record.public);
  }

  public getJob(jobId: string, visitorId: string): LocalJobSummary | undefined {
    const found = this.allJobs.get(jobId);
    if (!found || found.visitorId !== visitorId) return undefined;
    return structuredClone(found.public);
  }

  public getSnapshot(visitorId?: string): LocalQueueSnapshot {
    this.recomputeQueuePositions();
    const jobs: LocalJobSummary[] = [];
    if (visitorId) {
      if (this.activeJob && this.activeJob.visitorId === visitorId) {
        jobs.push(structuredClone(this.activeJob.public));
      }
      for (const pending of this.pendingJobs) {
        if (pending.visitorId === visitorId) {
          jobs.push(structuredClone(pending.public));
        }
      }
      for (const done of this.recentFinished) {
        if (done.visitorId === visitorId) {
          jobs.push(structuredClone(done.summary));
        }
      }
    }

    return {
      activeJobId:
        visitorId && this.activeJob?.visitorId === visitorId
          ? this.activeJob.public.id
          : null,
      activeCount: this.activeJob ? 1 : 0,
      pendingCount: this.pendingJobs.length,
      maxConcurrent: this.maxConcurrent,
      maxQueueSize: this.maxQueueSize,
      acceptingJobs: true,
      jobs,
    };
  }

  public async cancel(
    jobId: string,
    visitorId: string
  ): Promise<{ found: boolean; job?: LocalJobSummary; reason?: string }> {
    const knownAny = this.allJobs.get(jobId);
    if (!knownAny || knownAny.visitorId !== visitorId) {
      return { found: false };
    }

    // Check pending queue first
    const pendingIdx = this.pendingJobs.findIndex(
      (j) => j.public.id === jobId && j.visitorId === visitorId
    );
    if (pendingIdx !== -1) {
      const [removed] = this.pendingJobs.splice(pendingIdx, 1);
      if (removed) {
        removed.cancelRequested = true;
        removed.uploadBuffer = null;
        removed.public.status = 'cancelled';
        removed.public.statusMessage = 'Cancelled before execution';
        removed.public.queuePosition = null;
        removed.public.completedAt = new Date().toISOString();
        this.recordFinished(removed);
        this.recomputeQueuePositions();
        this.emitUpdate(removed);
        return { found: true, job: structuredClone(removed.public) };
      }
    }

    // Check active job
    if (
      this.activeJob &&
      this.activeJob.public.id === jobId &&
      this.activeJob.visitorId === visitorId
    ) {
      const active = this.activeJob;
      if (
        active.public.status === 'completed' ||
        active.public.status === 'failed' ||
        active.public.status === 'cancelled'
      ) {
        return { found: true, job: structuredClone(active.public), reason: 'Job already finished' };
      }

      active.cancelRequested = true;
      active.public.status = 'cancelling';
      active.public.statusMessage = 'Cancellation requested...';
      this.emitUpdate(active);

      if (active.promptId) {
        await interruptComfyExecution().catch(() => {
          // If ComfyUI disconnected, waiter timeout/error handles cleanup
        });
        this.resolveActiveWaiter('interrupted');
      }

      return { found: true, job: structuredClone(active.public) };
    }

    return { found: true, job: structuredClone(knownAny.public), reason: 'Job already finished' };
  }

  private recomputeQueuePositions(): void {
    if (this.activeJob) {
      this.activeJob.public.queuePosition = 0;
    }
    this.pendingJobs.forEach((job, index) => {
      job.public.queuePosition = index + 1;
    });
  }

  private recordFinished(record: InternalJobRecord): void {
    this.recentFinished.unshift({
      visitorId: record.visitorId,
      summary: structuredClone(record.public),
    });
    if (this.recentFinished.length > MAX_RECENT_FINISHED) {
      this.recentFinished.pop();
    }
  }

  private emitUpdate(record: InternalJobRecord): void {
    this.emit('job_update', {
      visitorId: record.visitorId,
      job: structuredClone(record.public),
    });
    this.emit('queue_update', this.getSnapshot());
  }

  private resolveActiveWaiter(outcome: 'completed' | 'failed' | 'interrupted' | 'timeout'): void {
    if (!this.activeWaiter) return;
    const waiter = this.activeWaiter;
    this.activeWaiter = null;
    clearTimeout(waiter.timer);
    clearInterval(waiter.poller);
    waiter.resolve(outcome);
  }

  private handlePromptEvent(event: InternalPromptEvent): void {
    const active = this.activeJob;
    if (!active || !active.promptId || event.promptId !== active.promptId) {
      return;
    }

    if (event.type === 'progress' && typeof event.value === 'number' && typeof event.max === 'number') {
      const pct = Math.max(0, Math.min(99, Math.round((event.value / event.max) * 100)));
      active.public.progress = pct;
      active.public.progressStep = event.value;
      active.public.progressMax = event.max;
      active.public.statusMessage = `Generating step ${event.value} of ${event.max}...`;
      this.emitUpdate(active);
      return;
    }

    if (event.type === 'executing' && event.nodeDone) {
      this.resolveActiveWaiter('completed');
      return;
    }

    if (event.type === 'execution_success') {
      this.resolveActiveWaiter('completed');
      return;
    }

    if (event.type === 'execution_error') {
      this.resolveActiveWaiter('failed');
      return;
    }

    if (event.type === 'execution_interrupted') {
      this.resolveActiveWaiter('interrupted');
    }
  }

  private waitForPromptOutcome(
    promptId: string,
    timeoutMs: number
  ): Promise<'completed' | 'failed' | 'interrupted' | 'timeout'> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.resolveActiveWaiter('timeout');
      }, timeoutMs);

      const poller = setInterval(async () => {
        try {
          const hist = await checkComfyPromptHistory(promptId);
          if (!hist.found) return;
          if (hist.statusStr === 'error') {
            this.resolveActiveWaiter('failed');
          } else if (hist.outputs.length > 0 || hist.statusStr === 'success') {
            this.resolveActiveWaiter('completed');
          }
        } catch {
          // Transient poll error; keep waiting until WS resolves or timeout hits
        }
      }, POLL_INTERVAL_MS);

      this.activeWaiter = { promptId, resolve, timer, poller };
    });
  }

  private async runWorker(): Promise<void> {
    if (this.workerRunning) return;
    this.workerRunning = true;

    try {
      while (this.pendingJobs.length > 0) {
        const job = this.pendingJobs.shift()!;
        this.activeJob = job;
        this.recomputeQueuePositions();

        const startMs = Date.now();
        job.public.startedAt = new Date(startMs).toISOString();

        try {
          if (job.cancelRequested) {
            throw new Error('CANCELLED');
          }

          let uploadedImageName: string | undefined;
          const needsUpload =
            job.workflowId === 'sd15-i2i' || job.workflowId === 'wan22-i2v';
          if (needsUpload) {
            if (!job.uploadBuffer || !job.uploadMimeType) {
              throw new Error('Missing validated source image for image-conditioned generation.');
            }
            job.public.status = 'uploading';
            job.public.statusMessage = 'Uploading validated reference image...';
            this.emitUpdate(job);

            uploadedImageName = await uploadImageToComfy(job.uploadBuffer, job.uploadMimeType);
            // Drop binary buffer from memory immediately after upload
            job.uploadBuffer = null;
          }

          if (job.cancelRequested) {
            throw new Error('CANCELLED');
          }

          const isVideo =
            job.workflowId === 'wan22-t2v' || job.workflowId === 'wan22-i2v';

          const graph = await buildApprovedPromptGraph({
            workflowId: job.workflowId,
            prompt: job.public.prompt,
            negativePrompt: job.public.negativePrompt,
            params: job.public.params,
            uploadedImageName,
          });

          job.public.status = 'running';
          job.public.statusMessage = isVideo
            ? 'Loading Wan 2.2 model & submitting workflow...'
            : 'Submitting approved workflow to local engine...';
          this.emitUpdate(job);

          const clientId = this.comfyWs?.getClientId() ?? `localgen-${crypto.randomUUID()}`;
          const promptId = await submitPromptToComfy(graph, clientId);
          job.promptId = promptId;

          if (job.cancelRequested) {
            await interruptComfyExecution().catch(() => {});
            throw new Error('CANCELLED');
          }

          job.public.statusMessage = isVideo
            ? 'Sampling video frames on GPU...'
            : 'Sampling on GPU...';
          this.emitUpdate(job);

          const outcome = await this.waitForPromptOutcome(
            promptId,
            isVideo ? VIDEO_JOB_TIMEOUT_MS : IMAGE_JOB_TIMEOUT_MS
          );
          if (outcome === 'interrupted' || job.cancelRequested) {
            job.public.status = 'cancelled';
            job.public.statusMessage = 'Generation cancelled';
            job.public.errorMessage = null;
            job.public.completedAt = new Date().toISOString();
          } else if (outcome === 'failed') {
            throw new Error('ComfyUI reported an execution error during generation.');
          } else if (outcome === 'timeout') {
            await interruptComfyExecution().catch(() => {});
            throw new Error('Generation timed out waiting for the local engine.');
          } else {
            // Fetch output metadata with retry (video encoding writes history slightly after decode)
            let rawOutputs: ComfyOutputAssetRef[] = [];

            const retries = isVideo ? 16 : 8;
            for (let attempt = 0; attempt < retries; attempt++) {
              const hist = await checkComfyPromptHistory(promptId);
              if (hist.outputs.length > 0) {
                rawOutputs = hist.outputs;
                break;
              }
              await new Promise((r) => setTimeout(r, 500));
            }

            if (rawOutputs.length === 0) {
              throw new Error('Generation finished, but no output media was returned.');
            }

            const durationMs = Date.now() - startMs;
            const { publicOutputs } = await historyStore.recordCompletedJob({
              visitorId: job.visitorId,
              jobId: job.public.id,
              workflowId: job.workflowId,
              mode: job.public.mode,
              prompt: job.public.prompt,
              negativePrompt: job.public.negativePrompt,
              params: job.public.params,
              createdAt: new Date().toISOString(),
              durationMs,
              rawOutputs,
            });

            job.public.outputs = publicOutputs;
            job.public.progress = 100;
            job.public.progressStep = job.public.progressMax;
            job.public.status = 'completed';
            job.public.statusMessage = `Completed in ${(durationMs / 1000).toFixed(1)}s`;
            job.public.completedAt = new Date().toISOString();
          }
        } catch (err) {
          job.uploadBuffer = null;
          if (job.cancelRequested || (err instanceof Error && err.message === 'CANCELLED')) {
            job.public.status = 'cancelled';
            job.public.statusMessage = 'Generation cancelled';
            job.public.errorMessage = null;
          } else {
            const safeMsg = classifySafeJobError(err);
            job.public.status = 'failed';
            job.public.statusMessage = 'Generation failed';
            job.public.errorMessage = safeMsg;
            logger.warn('LocalGen job failed', { jobId: job.public.id, reason: safeMsg });
          }
          job.public.completedAt = new Date().toISOString();
        } finally {
          job.public.queuePosition = null;
          this.recordFinished(job);
          this.activeJob = null;
          this.recomputeQueuePositions();
          this.emitUpdate(job);
        }
      }
    } finally {
      this.workerRunning = false;
    }
  }
}

function classifySafeJobError(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  if (raw.includes('fetch failed') || raw.includes('ECONNREFUSED') || raw.includes('AbortError')) {
    return 'ComfyUI is offline or unreachable. Start ComfyUI and try again.';
  }
  if (raw === 'COMFY_UPLOAD_FAILED' || raw === 'COMFY_UPLOAD_INVALID_RESPONSE') {
    return 'Failed to stage the reference image with the local engine.';
  }
  if (raw === 'COMFY_PROMPT_REJECTED' || raw.startsWith('COMFY_HTTP_')) {
    return 'The local engine rejected the approved workflow request.';
  }
  if (raw.startsWith('ComfyUI reported') || raw.startsWith('Generation timed out') || raw.startsWith('Generation finished') || raw.startsWith('Missing validated')) {
    return raw;
  }
  return 'An error occurred while running the generation job.';
}

export const jobQueue = new BoundedJobQueue();
