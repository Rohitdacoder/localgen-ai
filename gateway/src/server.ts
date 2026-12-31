import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { config } from './config.js';
import { generalRateLimiter } from './middleware/rateLimit.js';
import {
  apiNoStoreMiddleware,
  corsMiddleware,
  errorHandler,
  helmetMiddleware,
  isAllowedOrigin,
  notFoundHandler,
} from './middleware/security.js';
import { createHealthRouter } from './routes/health.js';
import { createHistoryRouter } from './routes/history.js';
import { createJobsRouter } from './routes/jobs.js';
import { createOutputsRouter } from './routes/outputs.js';
import { createSessionRouter } from './routes/session.js';
import { createWorkflowsRouter } from './routes/workflows.js';
import { fetchSanitizedComfyStatus } from './services/comfyClient.js';
import { ComfyWsBridge, type SanitizedWsEvent } from './services/comfyWs.js';
import { historyStore } from './services/historyStore.js';
import { jobQueue } from './services/jobQueue.js';
import { verifyVisitorToken } from './services/visitorSession.js';
import type { LocalJobSummary, LocalQueueSnapshot } from './types.js';
import { logger } from './utils/logger.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

// Global security & parsing middleware
app.use(helmetMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: '64kb' }));
app.use('/api', apiNoStoreMiddleware, generalRateLimiter);

// Upstream ComfyUI WebSocket bridge (sanitized events only)
const comfyWs = new ComfyWsBridge();
jobQueue.attachComfyWs(comfyWs);

// API routes
app.use('/api/session', createSessionRouter());
app.use('/api', createHealthRouter(comfyWs));
app.use('/api/workflows', createWorkflowsRouter());
app.use('/api/jobs', createJobsRouter(comfyWs));
app.use('/api/history', createHistoryRouter());
app.use('/api/outputs', createOutputsRouter());

// API 404 before optional static frontend serving
app.use('/api', notFoundHandler);

// Production frontend serving (when SERVE_FRONTEND=true)
if (config.serveFrontend) {
  const indexHtml = path.join(config.frontendDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(
      express.static(config.frontendDistDir, {
        index: false,
        maxAge: '1h',
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(indexHtml);
    });
    logger.info('Serving production frontend from gateway', {
      serveFrontend: true,
    });
  } else {
    logger.warn('SERVE_FRONTEND=true but frontend dist index.html not found');
  }
}

app.use(errorHandler);

const server = http.createServer(app);

interface VisitorWebSocket extends WebSocket {
  visitorId?: string;
}

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 8 * 1024,
});

function broadcast(message: Record<string, unknown>, targetVisitorId?: string): void {
  const serialized = JSON.stringify(message);
  for (const client of wss.clients) {
    const vc = client as VisitorWebSocket;
    if (vc.readyState !== WebSocket.OPEN) continue;
    if (targetVisitorId && vc.visitorId !== targetVisitorId) continue;
    vc.send(serialized);
  }
}

async function broadcastStatus(): Promise<void> {
  if (wss.clients.size === 0) return;
  const comfyui = await fetchSanitizedComfyStatus(comfyWs.isConnected());
  broadcast({
    type: 'status',
    data: {
      gateway: {
        status: 'ok',
        version: '0.5.0',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        phase: 5,
        generationEnabled: true,
      },
      comfyui,
      localQueue: jobQueue.getSnapshot(),
      security: {
        gatewayIsolation: true,
        workflowAllowList: true,
        singleActiveJob: true,
        rateLimitingEnabled: true,
        uploadValidationEnabled: true,
        visitorIsolationEnabled: true,
        turnstileEnabled: config.turnstile.enabled,
        maxUploadMb: config.maxUploadMb,
        publicTunnelEnabled: Boolean(config.trustProxy),
        tunnelReady: true,
      },
    },
  });
}

server.on('upgrade', (request, socket, head) => {
  const fullUrl = new URL(request.url ?? '/', 'http://localhost');
  if (fullUrl.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const origin = request.headers.origin;
  const hostHeader = typeof request.headers.host === 'string' ? request.headers.host : undefined;
  if (!isAllowedOrigin(origin, hostHeader)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  const vt = fullUrl.searchParams.get('vt') ?? undefined;
  const visitorId = verifyVisitorToken(vt);
  if (!visitorId) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    (ws as VisitorWebSocket).visitorId = visitorId;
    wss.emit('connection', ws, request);
  });
});

wss.on('connection', (ws) => {
  ws.send(
    JSON.stringify({
      type: 'connected',
      timestamp: new Date().toISOString(),
    })
  );
  void broadcastStatus();

  ws.on('message', () => {
    // Downstream clients are read-only observers
  });
});

comfyWs.on('event', (event: SanitizedWsEvent) => {
  broadcast({ type: 'comfy_event', data: event });
  if (event.type === 'ws_state' || event.type === 'queue_remaining') {
    void broadcastStatus();
  }
});

// Send job_update ONLY to the owning visitor's WebSocket(s)
jobQueue.on('job_update', (payload: { visitorId: string; job: LocalJobSummary }) => {
  broadcast({ type: 'job_update', data: payload.job }, payload.visitorId);
});

// queue_update contains anonymized counts only (no other visitors' prompts/IDs)
jobQueue.on('queue_update', (snapshot: LocalQueueSnapshot) => {
  broadcast({ type: 'queue_update', data: snapshot });
});

const statusInterval = setInterval(() => {
  void broadcastStatus();
}, config.comfyUiPollIntervalMs);

function shutdown(signal: string): void {
  logger.info(`Received ${signal}, shutting down gateway`);
  clearInterval(statusInterval);
  comfyWs.close();
  for (const client of wss.clients) {
    client.close(1001, 'Server shutting down');
  }
  wss.close();
  server.close(() => {
    logger.info('Gateway stopped cleanly');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

async function start(): Promise<void> {
  await historyStore.load();
  server.listen(config.port, config.host, () => {
    logger.info(`LocalGen AI gateway (Phase 5) listening on http://${config.host}:${config.port}`);
    logger.info('ComfyUI upstream configured (loopback isolated)', {
      allowedOriginsCount: config.allowedOrigins.length,
      serveFrontend: config.serveFrontend,
      turnstileEnabled: config.turnstile.enabled,
      maxConcurrentJobs: config.maxConcurrentJobs,
      maxQueueSize: config.maxQueueSize,
      maxUploadMb: config.maxUploadMb,
    });
    comfyWs.start();
  });
}

void start();
