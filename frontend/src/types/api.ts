export type PageId = 'dashboard' | 't2i' | 'i2i' | 't2v' | 'i2v' | 'history';

export type GenerationMode = 't2i' | 'i2i' | 't2v' | 'i2v';

export type JobStatus =
  | 'queued'
  | 'uploading'
  | 'running'
  | 'cancelling'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface SanitizedMemoryMetrics {
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface SanitizedGpuMetrics {
  name: string;
  type: string;
  vramTotalBytes: number;
  vramFreeBytes: number;
  vramUsedBytes: number;
  vramUsedPercent: number;
}

export interface SanitizedQueueCounts {
  runningCount: number;
  pendingCount: number;
  busy: boolean;
}

export interface SanitizedComfyStatus {
  connected: boolean;
  wsConnected: boolean;
  statusMessage: string;
  version: string | null;
  osPlatform: string | null;
  pythonVersion: string | null;
  pytorchVersion: string | null;
  ram: SanitizedMemoryMetrics | null;
  gpu: SanitizedGpuMetrics | null;
  queue: SanitizedQueueCounts | null;
  latencyMs: number | null;
  checkedAt: string;
}

export type VideoModelVariant = 'q4' | 'q5';

export interface JobParameters {
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  denoise?: number;
  frames?: number;
  fps?: number;
  modelVariant?: VideoModelVariant;
}

export interface PublicOutputAsset {
  id: string;
  outputType: 'image' | 'video';
  mimeType: string;
  width: number;
  height: number;
  previewUrl: string;
  downloadUrl: string;
}

export interface LocalJobSummary {
  id: string;
  workflowId: string;
  mode: GenerationMode;
  status: JobStatus;
  prompt: string;
  negativePrompt: string;
  params: JobParameters;
  progress: number;
  progressStep: number;
  progressMax: number;
  statusMessage: string;
  errorMessage: string | null;
  outputs: PublicOutputAsset[];
  queuePosition: number | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface LocalQueueSnapshot {
  activeJobId: string | null;
  activeCount: number;
  pendingCount: number;
  maxConcurrent: 1;
  maxQueueSize: number;
  acceptingJobs: boolean;
  jobs: LocalJobSummary[];
}

export interface SecurityPosture {
  gatewayIsolation: true;
  workflowAllowList: true;
  singleActiveJob: true;
  rateLimitingEnabled: true;
  uploadValidationEnabled: true;
  visitorIsolationEnabled?: boolean;
  turnstileEnabled?: boolean;
  maxUploadMb: number;
  publicTunnelEnabled: boolean;
  tunnelReady: true;
}

export interface VisitorQuota {
  used: number;
  limit: number;
  remaining: number;
}

export interface StatusSnapshot {
  gateway: {
    status: 'ok';
    version: string;
    uptimeSeconds: number;
    timestamp: string;
    phase: number;
    generationEnabled: boolean;
  };
  comfyui: SanitizedComfyStatus;
  localQueue: LocalQueueSnapshot;
  security: SecurityPosture;
}

export interface WorkflowMetadata {
  id: string;
  name: string;
  mode: GenerationMode;
  description: string;
  engineLabel: string;
  phase: 2 | 3;
  enabled: boolean;
  requiresInputImage: boolean;
  outputType: 'image' | 'video';
  defaults: {
    width: number;
    height: number;
    steps: number;
    cfg: number;
    frames?: number;
    fps?: number;
    denoise?: number;
    modelVariant?: VideoModelVariant;
  };
  limits: {
    minWidth: number;
    maxWidth: number;
    minHeight: number;
    maxHeight: number;
    dimensionMultiple?: number;
    minSteps: number;
    maxSteps: number;
    minCfg: number;
    maxCfg: number;
    minDenoise?: number;
    maxDenoise?: number;
    minFrames?: number;
    maxFrames?: number;
    allowedFrames?: number[];
    allowedFps?: number[];
    modelVariants?: Array<{ id: VideoModelVariant; label: string }>;
  };
}

export interface HistoryItem {
  id: string;
  jobId: string;
  workflowId: string;
  mode: GenerationMode;
  outputType: 'image' | 'video';
  prompt: string;
  negativePrompt: string;
  params: JobParameters;
  outputs: PublicOutputAsset[];
  createdAt: string;
  durationMs: number | null;
}

export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
}

export interface GatewayWsMessage {
  type: 'connected' | 'status' | 'comfy_event' | 'job_update' | 'queue_update';
  data?: StatusSnapshot | LocalJobSummary | LocalQueueSnapshot | Record<string, unknown>;
  timestamp?: string;
}
