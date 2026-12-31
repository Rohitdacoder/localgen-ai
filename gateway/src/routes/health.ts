import { Router } from 'express';
import { config } from '../config.js';
import { fetchSanitizedComfyStatus } from '../services/comfyClient.js';
import type { ComfyWsBridge } from '../services/comfyWs.js';
import { jobQueue } from '../services/jobQueue.js';
import {
  extractVisitorTokenFromRequest,
  verifyVisitorToken,
} from '../services/visitorSession.js';
import type { StatusSnapshot } from '../types.js';

export function createHealthRouter(comfyWs: ComfyWsBridge): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const comfy = await fetchSanitizedComfyStatus(comfyWs.isConnected());
    res.status(200).json({
      status: 'ok',
      service: 'localgen-ai-gateway',
      phase: 5,
      generationEnabled: true,
      turnstileEnabled: config.turnstile.enabled,
      comfyuiConnected: comfy.connected,
      comfyuiWsConnected: comfy.wsConnected,
      latencyMs: comfy.latencyMs,
      timestamp: comfy.checkedAt,
    });
  });

  router.get('/status', async (req, res) => {
    const comfy = await fetchSanitizedComfyStatus(comfyWs.isConnected());
    const visitorId = verifyVisitorToken(extractVisitorTokenFromRequest(req)) ?? undefined;

    const payload: StatusSnapshot = {
      gateway: {
        status: 'ok',
        version: '0.5.0',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        phase: 5,
        generationEnabled: true,
      },
      comfyui: comfy,
      localQueue: jobQueue.getSnapshot(visitorId),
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
    };
    res.status(200).json(payload);
  });

  return router;
}
