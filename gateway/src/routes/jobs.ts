import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { generateRateLimiter, getClientIp, uploadRateLimiter } from '../middleware/rateLimit.js';
import { fetchSanitizedComfyStatus } from '../services/comfyClient.js';
import type { ComfyWsBridge } from '../services/comfyWs.js';
import { QueueFullError, jobQueue } from '../services/jobQueue.js';
import { verifyTurnstileToken } from '../services/turnstile.js';
import {
  consumeVisitorQuota,
  getVisitorQuotaStatus,
  requireVisitorSession,
} from '../services/visitorSession.js';
import { getApprovedWorkflow } from '../services/workflowRegistry.js';
import type { ApprovedWorkflowId, VideoModelVariant } from '../types.js';
import {
  createJobSchema,
  imageUploadMiddleware,
  validateUploadedImage,
} from '../utils/validation.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function maybeParseMultipart(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'] ?? '';
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    imageUploadMiddleware.single('image')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof Error && err.message.includes('Only PNG, JPEG, and WebP')) {
          res.status(400).json({
            error: 'INVALID_IMAGE',
            message: err.message,
          });
          return;
        }
        next(err);
        return;
      }
      next();
    });
    return;
  }
  next();
}

export function createJobsRouter(comfyWs: ComfyWsBridge): Router {
  const router = Router();
  router.use(requireVisitorSession);

  router.get('/', (req, res) => {
    const visitorId = req.visitorId!;
    res.status(200).json({
      queue: jobQueue.getSnapshot(visitorId),
      quota: getVisitorQuotaStatus(visitorId),
    });
  });

  router.get('/:id', (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({
        error: 'INVALID_JOB_ID',
        message: 'Invalid job identifier.',
      });
      return;
    }

    const job = jobQueue.getJob(id, req.visitorId!);
    if (!job) {
      res.status(404).json({
        error: 'JOB_NOT_FOUND',
        message: 'Generation job was not found.',
      });
      return;
    }

    res.status(200).json({ job });
  });

  router.post('/', generateRateLimiter, maybeParseMultipart, async (req, res) => {
    const visitorId = req.visitorId!;

    // Verify Turnstile token before parsing heavy/generation work
    const rawTurnstile =
      (typeof req.headers['x-turnstile-token'] === 'string'
        ? req.headers['x-turnstile-token']
        : undefined) ??
      (typeof (req.body as Record<string, unknown> | undefined)?.turnstileToken === 'string'
        ? ((req.body as Record<string, unknown>).turnstileToken as string)
        : undefined);

    const turnstile = await verifyTurnstileToken(rawTurnstile, getClientIp(req));
    if (!turnstile.ok) {
      res.status(403).json({
        error: 'TURNSTILE_FAILED',
        message: turnstile.reason ?? 'Turnstile verification failed.',
      });
      return;
    }

    const parsed = createJobSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Invalid generation request parameters.',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    const workflow = getApprovedWorkflow(parsed.data.workflowId);
    if (!workflow) {
      res.status(403).json({
        error: 'WORKFLOW_NOT_APPROVED',
        message: 'Only approved server-side workflow templates may be executed.',
      });
      return;
    }

    if (!workflow.enabled) {
      res.status(501).json({
        error: 'PHASE_NOT_ENABLED',
        message: `${workflow.name} execution is currently disabled.`,
        workflowId: workflow.id,
        phase: workflow.phase,
      });
      return;
    }

    const width = parsed.data.width ?? workflow.defaults.width;
    const height = parsed.data.height ?? workflow.defaults.height;
    const steps = parsed.data.steps ?? workflow.defaults.steps;
    const cfg = parsed.data.cfg ?? workflow.defaults.cfg;
    const seed =
      parsed.data.seed !== undefined && parsed.data.seed >= 0
        ? parsed.data.seed
        : crypto.randomInt(0, 2147483647);

    const multiple = workflow.limits.dimensionMultiple ?? 8;
    if (
      width < workflow.limits.minWidth ||
      width > workflow.limits.maxWidth ||
      height < workflow.limits.minHeight ||
      height > workflow.limits.maxHeight ||
      width % multiple !== 0 ||
      height % multiple !== 0
    ) {
      res.status(400).json({
        error: 'INVALID_RESOLUTION',
        message: `Resolution must be between ${workflow.limits.minWidth}×${workflow.limits.minHeight} and ${workflow.limits.maxWidth}×${workflow.limits.maxHeight} in multiples of ${multiple}.`,
      });
      return;
    }

    if (steps < workflow.limits.minSteps || steps > workflow.limits.maxSteps) {
      res.status(400).json({
        error: 'INVALID_STEPS',
        message: `Steps must be between ${workflow.limits.minSteps} and ${workflow.limits.maxSteps}.`,
      });
      return;
    }

    if (cfg < workflow.limits.minCfg || cfg > workflow.limits.maxCfg) {
      res.status(400).json({
        error: 'INVALID_CFG',
        message: `CFG scale must be between ${workflow.limits.minCfg} and ${workflow.limits.maxCfg}.`,
      });
      return;
    }

    let denoise: number | undefined;
    let frames: number | undefined;
    let fps: number | undefined;
    let modelVariant: VideoModelVariant | undefined;

    if (workflow.outputType === 'video') {
      frames = parsed.data.frames ?? workflow.defaults.frames ?? 25;
      fps = parsed.data.fps ?? workflow.defaults.fps ?? 12;
      modelVariant = parsed.data.modelVariant ?? workflow.defaults.modelVariant ?? 'q4';

      const allowedFrames = workflow.limits.allowedFrames ?? [17, 25, 33, 41, 49];
      if (!allowedFrames.includes(frames)) {
        res.status(400).json({
          error: 'INVALID_FRAMES',
          message: `Frame count must be one of: ${allowedFrames.join(', ')}.`,
        });
        return;
      }

      const allowedFps = workflow.limits.allowedFps ?? [8, 12, 16, 24];
      if (!allowedFps.includes(fps)) {
        res.status(400).json({
          error: 'INVALID_FPS',
          message: `FPS must be one of: ${allowedFps.join(', ')}.`,
        });
        return;
      }
    }

    let uploadBuffer: Buffer | undefined;
    let uploadMimeType: 'image/png' | 'image/jpeg' | 'image/webp' | undefined;

    if (workflow.requiresInputImage) {
      const validation = validateUploadedImage(req.file);
      if (!validation.valid || !req.file || !validation.detectedMime) {
        res.status(400).json({
          error: 'INVALID_IMAGE',
          message: validation.error ?? 'A valid PNG, JPEG, or WebP reference image is required.',
        });
        return;
      }

      uploadBuffer = req.file.buffer;
      uploadMimeType = validation.detectedMime;

      if (workflow.mode === 'i2i') {
        denoise = parsed.data.denoise ?? workflow.defaults.denoise ?? 0.65;
        const minDenoise = workflow.limits.minDenoise ?? 0.1;
        const maxDenoise = workflow.limits.maxDenoise ?? 1;
        if (denoise < minDenoise || denoise > maxDenoise) {
          res.status(400).json({
            error: 'INVALID_DENOISE',
            message: `Denoise strength must be between ${minDenoise} and ${maxDenoise}.`,
          });
          return;
        }
      }
    }

    // Check ComfyUI availability before consuming quota
    const comfy = await fetchSanitizedComfyStatus(comfyWs.isConnected());
    if (!comfy.connected) {
      res.status(503).json({
        error: 'COMFYUI_DISCONNECTED',
        message: 'ComfyUI is currently offline or unreachable. Start ComfyUI and try again.',
      });
      return;
    }

    if (!jobQueue.canEnqueue()) {
      res.status(429).json({
        error: 'QUEUE_FULL',
        message: 'Generation queue is currently full. Please wait and try again.',
      });
      return;
    }

    if (!consumeVisitorQuota(visitorId)) {
      res.status(429).json({
        error: 'VISITOR_QUOTA_EXCEEDED',
        message: 'Hourly generation quota reached for your session. Please try again later.',
      });
      return;
    }

    try {
      const job = jobQueue.enqueue({
        visitorId,
        workflowId: workflow.id as ApprovedWorkflowId,
        mode: workflow.mode,
        prompt: parsed.data.prompt,
        negativePrompt: parsed.data.negativePrompt,
        params: {
          width,
          height,
          steps,
          cfg,
          seed,
          ...(denoise !== undefined ? { denoise } : {}),
          ...(frames !== undefined ? { frames } : {}),
          ...(fps !== undefined ? { fps } : {}),
          ...(modelVariant !== undefined ? { modelVariant } : {}),
        },
        uploadBuffer,
        uploadMimeType,
      });

      res.status(202).json({
        job,
        queue: jobQueue.getSnapshot(visitorId),
        quota: getVisitorQuotaStatus(visitorId),
      });
    } catch (err) {
      if (err instanceof QueueFullError) {
        res.status(429).json({
          error: 'QUEUE_FULL',
          message: err.message,
        });
        return;
      }
      throw err;
    }
  });

  router.post('/:id/cancel', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({
        error: 'INVALID_JOB_ID',
        message: 'Invalid job identifier.',
      });
      return;
    }

    const visitorId = req.visitorId!;
    const result = await jobQueue.cancel(id, visitorId);
    if (!result.found) {
      res.status(404).json({
        error: 'JOB_NOT_FOUND',
        message: 'Generation job was not found.',
      });
      return;
    }

    res.status(200).json({
      job: result.job,
      ...(result.reason ? { message: result.reason } : {}),
      queue: jobQueue.getSnapshot(visitorId),
    });
  });

  router.post(
    '/validate-upload',
    uploadRateLimiter,
    imageUploadMiddleware.single('image'),
    (req, res) => {
      const result = validateUploadedImage(req.file);
      if (!result.valid) {
        res.status(400).json({
          error: 'INVALID_IMAGE',
          message: result.error ?? 'Uploaded image failed validation.',
        });
        return;
      }

      res.status(200).json({
        valid: true,
        mimeType: result.detectedMime,
        sizeBytes: req.file?.size ?? 0,
        note: 'Verified by gateway (PNG/JPEG/WebP signature valid).',
      });
    }
  );

  return router;
}
