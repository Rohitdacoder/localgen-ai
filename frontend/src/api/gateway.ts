import type {
  GatewayWsMessage,
  HistoryResponse,
  LocalJobSummary,
  LocalQueueSnapshot,
  StatusSnapshot,
  VisitorQuota,
  WorkflowMetadata,
} from '../types/api';

const BASE_URL =
  (import.meta.env.VITE_GATEWAY_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export const TURNSTILE_SITE_KEY =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() ?? '';

const VISITOR_TOKEN_STORAGE_KEY = 'localgen_visitor_token_v1';
let memoryVisitorToken: string | null = null;
let sessionPromise: Promise<string> | null = null;

export function getStoredVisitorToken(): string | null {
  if (memoryVisitorToken) return memoryVisitorToken;
  try {
    const val = window.localStorage.getItem(VISITOR_TOKEN_STORAGE_KEY);
    if (val) {
      memoryVisitorToken = val;
      return val;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function setStoredVisitorToken(token: string): void {
  memoryVisitorToken = token;
  try {
    window.localStorage.setItem(VISITOR_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

export async function ensureVisitorSession(): Promise<{
  token: string;
  quota?: VisitorQuota;
  turnstileEnabled?: boolean;
}> {
  if (sessionPromise) {
    const token = await sessionPromise;
    return { token };
  }

  const existing = getStoredVisitorToken();
  const run = async (): Promise<string> => {
    const response = await fetch(`${BASE_URL}/api/session`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(existing ? { 'X-Visitor-Token': existing } : {}),
      },
    });
    if (!response.ok) {
      throw new Error('Could not initialize visitor session.');
    }
    const data = (await response.json()) as { token: string };
    setStoredVisitorToken(data.token);
    return data.token;
  };

  sessionPromise = run().finally(() => {
    sessionPromise = null;
  });

  const token = await sessionPromise;
  return { token };
}

export function resolveAssetUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  const token = getStoredVisitorToken();
  if (!token) return `${BASE_URL}${path}`;
  const sep = path.includes('?') ? '&' : '?';
  return `${BASE_URL}${path}${sep}vt=${encodeURIComponent(token)}`;
}

async function fetchGatewayJson<T>(
  path: string,
  init?: RequestInit,
  requireSession = false
): Promise<T> {
  let token = getStoredVisitorToken();
  if (requireSession && !token) {
    const session = await ensureVisitorSession();
    token = session.token;
  }

  const headers = new Headers(init?.headers ?? {});
  headers.set('Accept', 'application/json');
  if (token) {
    headers.set('X-Visitor-Token', token);
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
  });

  // If session expired/rotated (e.g. gateway secret rotated), refresh once cleanly
  if (response.status === 401 && requireSession) {
    memoryVisitorToken = null;
    try {
      window.localStorage.removeItem(VISITOR_TOKEN_STORAGE_KEY);
    } catch {}
    const refreshed = await ensureVisitorSession();
    headers.set('X-Visitor-Token', refreshed.token);
    const retry = await fetch(`${BASE_URL}${path}`, { ...init, headers });
    if (!retry.ok) {
      let msg = `Request failed (${retry.status})`;
      try {
        const b = (await retry.json()) as { message?: string };
        if (b?.message) msg = b.message;
      } catch {}
      throw new Error(msg);
    }
    return (await retry.json()) as T;
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // Keep default sanitized message
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export function fetchStatus(): Promise<StatusSnapshot> {
  return fetchGatewayJson<StatusSnapshot>('/api/status');
}

export async function fetchWorkflows(): Promise<WorkflowMetadata[]> {
  const data = await fetchGatewayJson<{ workflows: WorkflowMetadata[] }>('/api/workflows');
  return data.workflows;
}

export function fetchHistory(type?: 'image' | 'video'): Promise<HistoryResponse> {
  const query = type ? `?type=${encodeURIComponent(type)}` : '';
  return fetchGatewayJson<HistoryResponse>(`/api/history${query}`, undefined, true);
}

export async function deleteHistoryItem(id: string): Promise<void> {
  await fetchGatewayJson<{ deleted: boolean }>(
    `/api/history/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    true
  );
}

export interface SubmitT2IParams {
  workflowId: 'sd15-t2i';
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  turnstileToken?: string | null;
}

export async function submitT2IJob(
  params: SubmitT2IParams
): Promise<{ job: LocalJobSummary; queue: LocalQueueSnapshot }> {
  return fetchGatewayJson(
    '/api/jobs',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.turnstileToken ? { 'X-Turnstile-Token': params.turnstileToken } : {}),
      },
      body: JSON.stringify(params),
    },
    true
  );
}

export interface SubmitI2IParams {
  workflowId: 'sd15-i2i';
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  denoise: number;
  image: File;
  turnstileToken?: string | null;
}

export async function submitI2IJob(
  params: SubmitI2IParams
): Promise<{ job: LocalJobSummary; queue: LocalQueueSnapshot }> {
  const form = new FormData();
  form.append('workflowId', params.workflowId);
  form.append('prompt', params.prompt);
  form.append('negativePrompt', params.negativePrompt);
  form.append('width', String(params.width));
  form.append('height', String(params.height));
  form.append('steps', String(params.steps));
  form.append('cfg', String(params.cfg));
  form.append('seed', String(params.seed));
  form.append('denoise', String(params.denoise));
  form.append('image', params.image);

  return fetchGatewayJson(
    '/api/jobs',
    {
      method: 'POST',
      headers: params.turnstileToken ? { 'X-Turnstile-Token': params.turnstileToken } : undefined,
      body: form,
    },
    true
  );
}

export interface SubmitT2VParams {
  workflowId: 'wan22-t2v';
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  frames: number;
  fps: number;
  modelVariant: 'q4' | 'q5';
  turnstileToken?: string | null;
}

export async function submitT2VJob(
  params: SubmitT2VParams
): Promise<{ job: LocalJobSummary; queue: LocalQueueSnapshot }> {
  return fetchGatewayJson(
    '/api/jobs',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.turnstileToken ? { 'X-Turnstile-Token': params.turnstileToken } : {}),
      },
      body: JSON.stringify(params),
    },
    true
  );
}

export interface SubmitI2VParams {
  workflowId: 'wan22-i2v';
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  frames: number;
  fps: number;
  modelVariant: 'q4' | 'q5';
  image: File;
  turnstileToken?: string | null;
}

export async function submitI2VJob(
  params: SubmitI2VParams
): Promise<{ job: LocalJobSummary; queue: LocalQueueSnapshot }> {
  const form = new FormData();
  form.append('workflowId', params.workflowId);
  form.append('prompt', params.prompt);
  form.append('negativePrompt', params.negativePrompt);
  form.append('width', String(params.width));
  form.append('height', String(params.height));
  form.append('steps', String(params.steps));
  form.append('cfg', String(params.cfg));
  form.append('seed', String(params.seed));
  form.append('frames', String(params.frames));
  form.append('fps', String(params.fps));
  form.append('modelVariant', params.modelVariant);
  form.append('image', params.image);

  return fetchGatewayJson(
    '/api/jobs',
    {
      method: 'POST',
      headers: params.turnstileToken ? { 'X-Turnstile-Token': params.turnstileToken } : undefined,
      body: form,
    },
    true
  );
}

export async function cancelJob(
  jobId: string
): Promise<{ job: LocalJobSummary; queue: LocalQueueSnapshot }> {
  return fetchGatewayJson(
    `/api/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' },
    true
  );
}

export interface GatewayStreamHandlers {
  onStatus: (snapshot: StatusSnapshot) => void;
  onJobUpdate: (job: LocalJobSummary) => void;
  onQueueUpdate: (queue: LocalQueueSnapshot) => void;
  onStreamState: (connected: boolean) => void;
}

export function connectGatewayStream(handlers: GatewayStreamHandlers): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let retryDelay = 1500;

  const getWsUrl = async (): Promise<string> => {
    let token = getStoredVisitorToken();
    if (!token) {
      const session = await ensureVisitorSession();
      token = session.token;
    }
    if (BASE_URL) {
      const url = new URL(BASE_URL);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.pathname = '/ws';
      url.searchParams.set('vt', token);
      return url.toString();
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws?vt=${encodeURIComponent(token)}`;
  };

  const connect = async () => {
    if (closed) return;
    let wsUrl: string;
    try {
      wsUrl = await getWsUrl();
    } catch {
      if (!closed) {
        reconnectTimer = window.setTimeout(() => void connect(), retryDelay);
      }
      return;
    }

    if (closed) return;
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      retryDelay = 1500;
      handlers.onStreamState(true);
    };

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data as string) as GatewayWsMessage;
        if (payload.type === 'status' && payload.data) {
          handlers.onStatus(payload.data as StatusSnapshot);
        } else if (payload.type === 'job_update' && payload.data) {
          handlers.onJobUpdate(payload.data as LocalJobSummary);
        } else if (payload.type === 'queue_update' && payload.data) {
          handlers.onQueueUpdate(payload.data as LocalQueueSnapshot);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onclose = () => {
      handlers.onStreamState(false);
      socket = null;
      if (!closed) {
        reconnectTimer = window.setTimeout(() => void connect(), retryDelay);
        retryDelay = Math.min(Math.round(retryDelay * 1.6), 12000);
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };
  };

  void connect();

  return () => {
    closed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (socket) {
      socket.close();
      socket = null;
    }
  };
}
