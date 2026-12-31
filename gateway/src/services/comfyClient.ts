import crypto from 'node:crypto';
import { config } from '../config.js';
import type {
  SanitizedComfyStatus,
  SanitizedGpuMetrics,
  SanitizedMemoryMetrics,
  SanitizedQueueCounts,
} from '../types.js';

interface RawSystemStats {
  system?: {
    os?: unknown;
    ram_total?: unknown;
    ram_free?: unknown;
    comfyui_version?: unknown;
    python_version?: unknown;
    pytorch_version?: unknown;
  };
  devices?: Array<{
    name?: unknown;
    type?: unknown;
    vram_total?: unknown;
    vram_free?: unknown;
  }>;
}

interface RawQueueResponse {
  queue_running?: unknown;
  queue_pending?: unknown;
}

interface RawMediaRef {
  filename?: unknown;
  subfolder?: unknown;
  type?: unknown;
  format?: unknown;
}

interface RawHistoryEntry {
  status?: {
    status_str?: unknown;
    completed?: unknown;
    messages?: unknown;
  };
  outputs?: Record<
    string,
    {
      images?: RawMediaRef[];
      gifs?: RawMediaRef[];
      videos?: RawMediaRef[];
    }
  >;
}

export interface ComfyOutputAssetRef {
  filename: string;
  subfolder: string;
  type: 'output';
  mimeType: string;
  outputType: 'image' | 'video';
}

const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
const ALLOWED_PROXY_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'video/mp4',
  'video/webm',
]);

function toSafeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function toSafeString(value: unknown, maxLen = 80): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, maxLen) : null;
}

function simplifyOsPlatform(rawOs: unknown): string | null {
  const os = toSafeString(rawOs, 32)?.toLowerCase();
  if (!os) return null;
  if (os === 'win32' || os.includes('windows')) return 'Windows';
  if (os === 'darwin' || os.includes('mac')) return 'macOS';
  if (os.includes('linux')) return 'Linux';
  return 'Other';
}

function simplifyPythonVersion(rawVersion: unknown): string | null {
  const text = toSafeString(rawVersion, 64);
  if (!text) return null;
  const match = text.match(/^\d+\.\d+\.\d+/);
  return match ? match[0] : null;
}

function simplifyGpuName(rawName: unknown): string {
  const text = toSafeString(rawName, 120);
  if (!text) return 'GPU Device';
  return text
    .replace(/^cuda:\d+\s+/i, '')
    .replace(/\s*:\s*(?:cudaMallocAsync|[a-zA-Z0-9_]*Allocator)\s*$/i, '')
    .trim();
}

function computeMemory(totalRaw: unknown, freeRaw: unknown): SanitizedMemoryMetrics | null {
  const totalBytes = toSafeNumber(totalRaw);
  const freeBytes = toSafeNumber(freeRaw);
  if (totalBytes === null || totalBytes === 0 || freeBytes === null) return null;

  const clampedFree = Math.min(freeBytes, totalBytes);
  const usedBytes = totalBytes - clampedFree;
  const usedPercent = Math.round((usedBytes / totalBytes) * 1000) / 10;

  return {
    totalBytes: Math.round(totalBytes),
    freeBytes: Math.round(clampedFree),
    usedBytes: Math.round(usedBytes),
    usedPercent,
  };
}

function sanitizeGpu(devices: RawSystemStats['devices']): SanitizedGpuMetrics | null {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const primary = devices[0];
  if (!primary || typeof primary !== 'object') return null;

  const memory = computeMemory(primary.vram_total, primary.vram_free);
  if (!memory) return null;

  return {
    name: simplifyGpuName(primary.name),
    type: toSafeString(primary.type, 16)?.toUpperCase() ?? 'GPU',
    vramTotalBytes: memory.totalBytes,
    vramFreeBytes: memory.freeBytes,
    vramUsedBytes: memory.usedBytes,
    vramUsedPercent: memory.usedPercent,
  };
}

function sanitizeQueue(raw: RawQueueResponse | null): SanitizedQueueCounts | null {
  if (!raw || typeof raw !== 'object') return null;
  const runningCount = Array.isArray(raw.queue_running) ? raw.queue_running.length : 0;
  const pendingCount = Array.isArray(raw.queue_pending) ? raw.queue_pending.length : 0;
  return {
    runningCount,
    pendingCount,
    busy: runningCount > 0 || pendingCount > 0,
  };
}

function inferMediaMeta(filename: string): { mimeType: string; outputType: 'image' | 'video' } {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return { mimeType: 'video/mp4', outputType: 'video' };
  if (lower.endsWith('.webm')) return { mimeType: 'video/webm', outputType: 'video' };
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { mimeType: 'image/jpeg', outputType: 'image' };
  if (lower.endsWith('.webp')) return { mimeType: 'image/webp', outputType: 'image' };
  return { mimeType: 'image/png', outputType: 'image' };
}

function isSafeOutputPathSegment(value: string): boolean {
  if (value.includes('..') || value.includes('\0')) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return false;
  return true;
}

async function fetchJsonWithTimeout<T>(
  urlPath: string,
  init?: RequestInit,
  timeoutMs = config.comfyUiTimeoutMs
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${config.comfyUiUrl}${urlPath}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`COMFY_HTTP_${response.status}`);
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchSanitizedComfyStatus(
  wsConnected: boolean
): Promise<SanitizedComfyStatus> {
  const checkedAt = new Date().toISOString();
  const start = performance.now();

  try {
    const [stats, queueRaw] = await Promise.all([
      fetchJsonWithTimeout<RawSystemStats>('/system_stats'),
      fetchJsonWithTimeout<RawQueueResponse>('/queue').catch(() => null),
    ]);

    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    const system = stats?.system ?? {};
    const queue = sanitizeQueue(queueRaw);

    return {
      connected: true,
      wsConnected,
      statusMessage: queue?.busy
        ? 'Connected — ComfyUI is currently processing a job'
        : 'Connected and ready',
      version: toSafeString(system.comfyui_version, 32),
      osPlatform: simplifyOsPlatform(system.os),
      pythonVersion: simplifyPythonVersion(system.python_version),
      pytorchVersion: toSafeString(system.pytorch_version, 32),
      ram: computeMemory(system.ram_total, system.ram_free),
      gpu: sanitizeGpu(stats?.devices),
      queue,
      latencyMs,
      checkedAt,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const statusMessage = isTimeout
      ? 'ComfyUI connection timed out'
      : 'ComfyUI is offline or unreachable';

    return {
      connected: false,
      wsConnected: false,
      statusMessage,
      version: null,
      osPlatform: null,
      pythonVersion: null,
      pytorchVersion: null,
      ram: null,
      gpu: null,
      queue: null,
      latencyMs: null,
      checkedAt,
    };
  }
}

export async function uploadImageToComfy(
  buffer: Buffer,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<string> {
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
  const generatedName = `localgen_in_${crypto.randomUUID()}.${ext}`;

  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(buffer)], { type: mimeType }), generatedName);
  form.append('type', 'input');
  form.append('overwrite', 'false');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(`${config.comfyUiUrl}/upload/image`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error('COMFY_UPLOAD_FAILED');
    }

    const result = (await response.json()) as { name?: unknown; subfolder?: unknown };
    const name = toSafeString(result.name, 128);
    if (!name || !isSafeOutputPathSegment(name)) {
      throw new Error('COMFY_UPLOAD_INVALID_RESPONSE');
    }

    const subfolder = toSafeString(result.subfolder, 128) ?? '';
    return subfolder && isSafeOutputPathSegment(subfolder) ? `${subfolder}/${name}` : name;
  } finally {
    clearTimeout(timeout);
  }
}

export async function submitPromptToComfy(
  promptGraph: Record<string, unknown>,
  clientId: string
): Promise<string> {
  const result = await fetchJsonWithTimeout<{ prompt_id?: unknown }>(
    '/prompt',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: promptGraph,
        client_id: clientId,
      }),
    },
    15000
  );

  const promptId = toSafeString(result.prompt_id, 128);
  if (!promptId) {
    throw new Error('COMFY_PROMPT_REJECTED');
  }
  return promptId;
}

export async function checkComfyPromptHistory(promptId: string): Promise<{
  found: boolean;
  statusStr: string | null;
  outputs: ComfyOutputAssetRef[];
}> {
  const data = await fetchJsonWithTimeout<Record<string, RawHistoryEntry>>(
    `/history/${encodeURIComponent(promptId)}`,
    undefined,
    10000
  );

  const entry = data[promptId];
  if (!entry) {
    return { found: false, statusStr: null, outputs: [] };
  }

  const statusStr = toSafeString(entry.status?.status_str, 32);
  const outputs: ComfyOutputAssetRef[] = [];

  if (entry.outputs && typeof entry.outputs === 'object') {
    for (const nodeOutput of Object.values(entry.outputs)) {
      if (!nodeOutput || typeof nodeOutput !== 'object') continue;
      const candidates: RawMediaRef[] = [
        ...(Array.isArray(nodeOutput.videos) ? nodeOutput.videos : []),
        ...(Array.isArray(nodeOutput.gifs) ? nodeOutput.gifs : []),
        ...(Array.isArray(nodeOutput.images) ? nodeOutput.images : []),
      ];
      for (const item of candidates) {
        const filename = toSafeString(item.filename, 180);
        const subfolder = toSafeString(item.subfolder, 180) ?? '';
        const type = toSafeString(item.type, 16);
        if (
          filename &&
          type === 'output' &&
          isSafeOutputPathSegment(filename) &&
          isSafeOutputPathSegment(subfolder)
        ) {
          const meta = inferMediaMeta(filename);
          outputs.push({
            filename,
            subfolder,
            type: 'output',
            mimeType: meta.mimeType,
            outputType: meta.outputType,
          });
        }
      }
    }
  }

  return { found: true, statusStr, outputs };
}

export async function fetchComfyOutputBytes(ref: {
  filename: string;
  subfolder: string;
  type: 'output';
}): Promise<{ buffer: Buffer; contentType: string }> {
  if (!isSafeOutputPathSegment(ref.filename) || !isSafeOutputPathSegment(ref.subfolder)) {
    throw new Error('INVALID_OUTPUT_REF');
  }

  const params = new URLSearchParams({
    filename: ref.filename,
    subfolder: ref.subfolder,
    type: ref.type,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${config.comfyUiUrl}/view?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error('OUTPUT_NOT_AVAILABLE');
    }

    const rawContentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    const fallbackType = inferMediaMeta(ref.filename).mimeType;
    const contentType = ALLOWED_PROXY_CONTENT_TYPES.has(rawContentType)
      ? rawContentType
      : ALLOWED_PROXY_CONTENT_TYPES.has(fallbackType)
        ? fallbackType
        : '';

    if (!contentType) {
      throw new Error('INVALID_OUTPUT_CONTENT_TYPE');
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_OUTPUT_BYTES) {
      throw new Error('OUTPUT_SIZE_INVALID');
    }

    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function interruptComfyExecution(): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(`${config.comfyUiUrl}/interrupt`, {
      method: 'POST',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}
