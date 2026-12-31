import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  GenerationMode,
  InternalComfyOutputRef,
  JobParameters,
  PublicHistoryEntry,
  PublicOutputAsset,
} from '../types.js';
import { logger } from '../utils/logger.js';

interface PersistedHistoryRecord {
  id: string;
  visitorId: string;
  jobId: string;
  workflowId: string;
  mode: GenerationMode;
  outputType: 'image' | 'video';
  prompt: string;
  negativePrompt: string;
  params: JobParameters;
  outputs: InternalComfyOutputRef[];
  createdAt: string;
  durationMs: number | null;
}

interface PersistedStoreShape {
  version: 2;
  items: PersistedHistoryRecord[];
}

const MAX_HISTORY_ITEMS = 100;
const MAX_VISITOR_HISTORY_ITEMS = 25;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

function toPublicOutput(ref: InternalComfyOutputRef): PublicOutputAsset {
  return {
    id: ref.id,
    outputType: ref.outputType,
    mimeType: ref.mimeType,
    width: ref.width,
    height: ref.height,
    previewUrl: `/api/outputs/${ref.id}`,
    downloadUrl: `/api/outputs/${ref.id}/download`,
  };
}

function toPublicEntry(record: PersistedHistoryRecord): PublicHistoryEntry {
  return {
    id: record.id,
    jobId: record.jobId,
    workflowId: record.workflowId,
    mode: record.mode,
    outputType: record.outputType,
    prompt: record.prompt,
    negativePrompt: record.negativePrompt,
    params: record.params,
    outputs: record.outputs.map(toPublicOutput),
    createdAt: record.createdAt,
    durationMs: record.durationMs,
  };
}

function isSafeSegment(value: string): boolean {
  if (value.includes('..') || value.includes('\0')) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return false;
  return true;
}

export class HistoryStore {
  private items: PersistedHistoryRecord[] = [];
  private outputIndex = new Map<string, InternalComfyOutputRef>();
  private writeChain: Promise<void> = Promise.resolve();

  public async load(): Promise<void> {
    await fs.mkdir(DATA_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStoreShape>;
      if (Array.isArray(parsed.items)) {
        this.items = parsed.items
          .filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              Array.isArray(item.outputs)
          )
          .slice(0, MAX_HISTORY_ITEMS)
          .map((item) => {
            const visitorId =
              typeof item.visitorId === 'string' && item.visitorId
                ? item.visitorId
                : 'local-legacy';
            return {
              ...item,
              visitorId,
              outputs: item.outputs.map((out) => ({
                ...out,
                visitorId: out.visitorId || visitorId,
              })),
            };
          });
        this.rebuildIndex();
      }
      logger.info('Loaded generation history store', { count: this.items.length });
    } catch (err) {
      const isMissing = (err as NodeJS.ErrnoException)?.code === 'ENOENT';
      if (!isMissing) {
        logger.warn('History file unreadable; starting fresh empty index');
      }
      this.items = [];
      this.outputIndex.clear();
    }
  }

  private rebuildIndex(): void {
    this.outputIndex.clear();
    for (const item of this.items) {
      for (const output of item.outputs) {
        if (isSafeSegment(output.filename) && isSafeSegment(output.subfolder)) {
          this.outputIndex.set(output.id, output);
        }
      }
    }
  }

  private persist(): Promise<void> {
    const payload: PersistedStoreShape = {
      version: 2,
      items: this.items,
    };
    const serialized = JSON.stringify(payload, null, 2);

    this.writeChain = this.writeChain
      .then(async () => {
        await fs.mkdir(DATA_DIR, { recursive: true });
        const tmpFile = `${HISTORY_FILE}.tmp`;
        await fs.writeFile(tmpFile, serialized, 'utf8');
        await fs.rename(tmpFile, HISTORY_FILE);
      })
      .catch((err) => {
        logger.error('Failed to persist history store', {
          error: err instanceof Error ? err.message : 'write error',
        });
      });

    return this.writeChain;
  }

  public async recordCompletedJob(input: {
    visitorId: string;
    jobId: string;
    workflowId: string;
    mode: GenerationMode;
    prompt: string;
    negativePrompt: string;
    params: JobParameters;
    createdAt: string;
    durationMs: number | null;
    rawOutputs: Array<{
      filename: string;
      subfolder: string;
      type: 'output';
      mimeType: string;
      outputType: 'image' | 'video';
    }>;
  }): Promise<{ entry: PublicHistoryEntry; publicOutputs: PublicOutputAsset[] }> {
    const entryId = crypto.randomUUID();
    const internalOutputs: InternalComfyOutputRef[] = [];

    for (const raw of input.rawOutputs) {
      if (!isSafeSegment(raw.filename) || !isSafeSegment(raw.subfolder)) {
        continue;
      }
      const outputId = crypto.randomUUID();
      const shortId = outputId.slice(0, 8);
      const ext =
        raw.mimeType === 'video/mp4'
          ? 'mp4'
          : raw.mimeType === 'video/webm'
            ? 'webm'
            : raw.mimeType === 'image/jpeg'
              ? 'jpg'
              : raw.mimeType === 'image/webp'
                ? 'webp'
                : 'png';
      const ref: InternalComfyOutputRef = {
        id: outputId,
        visitorId: input.visitorId,
        filename: raw.filename,
        subfolder: raw.subfolder,
        type: 'output',
        mimeType: raw.mimeType,
        outputType: raw.outputType,
        width: input.params.width,
        height: input.params.height,
        downloadName: `localgen-${input.mode}-${shortId}.${ext}`,
      };
      internalOutputs.push(ref);
      this.outputIndex.set(outputId, ref);
    }

    const entryOutputType: 'image' | 'video' =
      internalOutputs.some((o) => o.outputType === 'video') ||
      input.mode === 't2v' ||
      input.mode === 'i2v'
        ? 'video'
        : 'image';

    const record: PersistedHistoryRecord = {
      id: entryId,
      visitorId: input.visitorId,
      jobId: input.jobId,
      workflowId: input.workflowId,
      mode: input.mode,
      outputType: entryOutputType,
      prompt: input.prompt,
      negativePrompt: input.negativePrompt,
      params: input.params,
      outputs: internalOutputs,
      createdAt: input.createdAt,
      durationMs: input.durationMs,
    };

    this.items.unshift(record);

    // Enforce per-visitor storage cap
    let visitorCount = 0;
    this.items = this.items.filter((item) => {
      if (item.visitorId !== input.visitorId) return true;
      visitorCount += 1;
      return visitorCount <= MAX_VISITOR_HISTORY_ITEMS;
    });

    // Enforce global storage cap
    if (this.items.length > MAX_HISTORY_ITEMS) {
      this.items = this.items.slice(0, MAX_HISTORY_ITEMS);
    }
    this.rebuildIndex();

    await this.persist();
    const entry = toPublicEntry(record);
    return { entry, publicOutputs: entry.outputs };
  }

  public listPublicHistory(options: {
    visitorId: string;
    type?: 'image' | 'video';
    mode?: GenerationMode;
  }): PublicHistoryEntry[] {
    return this.items
      .filter((item) => {
        if (item.visitorId !== options.visitorId) return false;
        if (options.type && item.outputType !== options.type) return false;
        if (options.mode && item.mode !== options.mode) return false;
        return true;
      })
      .map(toPublicEntry);
  }

  public async deleteEntry(id: string, visitorId: string): Promise<boolean> {
    const idx = this.items.findIndex((item) => item.id === id && item.visitorId === visitorId);
    if (idx === -1) return false;
    this.items.splice(idx, 1);
    this.rebuildIndex();
    await this.persist();
    return true;
  }

  public resolveOutputRef(
    outputId: string,
    visitorId: string
  ): InternalComfyOutputRef | undefined {
    const ref = this.outputIndex.get(outputId);
    if (!ref || ref.visitorId !== visitorId) return undefined;
    return ref;
  }
}

export const historyStore = new HistoryStore();
