import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

export interface SanitizedWsEvent {
  type: 'ws_state' | 'queue_remaining' | 'progress' | 'executing';
  connected?: boolean;
  remaining?: number;
  value?: number;
  max?: number;
  busy?: boolean;
  timestamp: string;
}

export interface InternalPromptEvent {
  type: 'progress' | 'executing' | 'execution_success' | 'execution_error' | 'execution_interrupted';
  promptId: string;
  value?: number;
  max?: number;
  nodeDone?: boolean;
}

export class ComfyWsBridge extends EventEmitter {
  private socket: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private retryDelayMs = 1500;
  private readonly maxRetryDelayMs = 15000;
  private readonly clientId = `localgen-${crypto.randomUUID()}`;
  private closed = false;
  private connected = false;

  public getClientId(): string {
    return this.clientId;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public start(): void {
    this.closed = false;
    this.connect();
  }

  public close(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.close();
      this.socket = null;
    }
    this.setConnected(false);
  }

  private setConnected(value: boolean): void {
    if (this.connected === value) return;
    this.connected = value;
    this.emit('event', {
      type: 'ws_state',
      connected: value,
      timestamp: new Date().toISOString(),
    } satisfies SanitizedWsEvent);
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(Math.round(this.retryDelayMs * 1.6), this.maxRetryDelayMs);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private connect(): void {
    if (this.closed) return;

    const url = `${config.comfyUiWsUrl}?clientId=${encodeURIComponent(this.clientId)}`;
    const ws = new WebSocket(url, {
      handshakeTimeout: config.comfyUiTimeoutMs,
      maxPayload: 512 * 1024,
    });
    this.socket = ws;

    ws.on('open', () => {
      this.retryDelayMs = 1500;
      this.setConnected(true);
      logger.info('Upstream ComfyUI WebSocket connected');
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) return; // Never relay raw binary previews directly
      this.handleMessage(data.toString('utf8'));
    });

    ws.on('error', () => {
      // Handled by 'close' to avoid duplicate offline logs
    });

    ws.on('close', () => {
      const wasConnected = this.connected;
      this.setConnected(false);
      this.socket = null;
      if (wasConnected) {
        logger.warn('Upstream ComfyUI WebSocket disconnected; will retry');
      }
      this.scheduleReconnect();
    });
  }

  private handleMessage(raw: string): void {
    let parsed: { type?: unknown; data?: Record<string, unknown> };
    try {
      parsed = JSON.parse(raw) as { type?: unknown; data?: Record<string, unknown> };
    } catch {
      return;
    }

    const now = new Date().toISOString();
    const type = parsed.type;
    const data = parsed.data;
    if (!data || typeof data !== 'object') return;

    if (type === 'status') {
      const status = data.status as { exec_info?: { queue_remaining?: unknown } } | undefined;
      const remaining = status?.exec_info?.queue_remaining;
      if (typeof remaining === 'number' && Number.isFinite(remaining) && remaining >= 0) {
        this.emit('event', {
          type: 'queue_remaining',
          remaining,
          busy: remaining > 0,
          timestamp: now,
        } satisfies SanitizedWsEvent);
      }
      return;
    }

    const promptId = typeof data.prompt_id === 'string' ? data.prompt_id : null;

    if (type === 'progress') {
      const value = data.value;
      const max = data.max;
      if (
        typeof value === 'number' &&
        typeof max === 'number' &&
        Number.isFinite(value) &&
        Number.isFinite(max) &&
        max > 0
      ) {
        if (promptId) {
          this.emit('prompt_event', {
            type: 'progress',
            promptId,
            value,
            max,
          } satisfies InternalPromptEvent);
        }
        this.emit('event', {
          type: 'progress',
          value,
          max,
          timestamp: now,
        } satisfies SanitizedWsEvent);
      }
      return;
    }

    if (type === 'executing') {
      const nodeDone = data.node === null || data.node === undefined;
      if (promptId) {
        this.emit('prompt_event', {
          type: 'executing',
          promptId,
          nodeDone,
        } satisfies InternalPromptEvent);
      }
      this.emit('event', {
        type: 'executing',
        busy: !nodeDone,
        timestamp: now,
      } satisfies SanitizedWsEvent);
      return;
    }

    if (promptId && type === 'execution_success') {
      this.emit('prompt_event', {
        type: 'execution_success',
        promptId,
      } satisfies InternalPromptEvent);
      return;
    }

    if (promptId && type === 'execution_error') {
      this.emit('prompt_event', {
        type: 'execution_error',
        promptId,
      } satisfies InternalPromptEvent);
      return;
    }

    if (promptId && type === 'execution_interrupted') {
      this.emit('prompt_event', {
        type: 'execution_interrupted',
        promptId,
      } satisfies InternalPromptEvent);
    }
  }
}
