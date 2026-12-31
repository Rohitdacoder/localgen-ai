import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

export function isAllowedOrigin(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/$/, '');
  if (config.allowedOrigins.includes(normalized)) {
    return true;
  }
  // When serving the production frontend from this gateway, allow exact same-origin requests
  if (config.serveFrontend && hostHeader) {
    try {
      const parsed = new URL(normalized);
      if (parsed.host.toLowerCase() === hostHeader.trim().toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export const helmetMiddleware = helmet({
  contentSecurityPolicy: config.serveFrontend
    ? {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'wss:', 'https:'],
          frameSrc: ['https://challenges.cloudflare.com'],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      }
    : {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'no-referrer' },
  xPoweredBy: false,
});

export const corsMiddleware: (req: Request, res: Response, next: NextFunction) => void = (
  req,
  res,
  next
) => {
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
  return cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin, hostHeader)) {
        callback(null, true);
        return;
      }
      callback(new CORSRejectedError());
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'X-Request-Id',
      'X-Visitor-Token',
      'X-Turnstile-Token',
    ],
    credentials: false,
    maxAge: 600,
  })(req, res, next);
};

export class CORSRejectedError extends Error {
  constructor() {
    super('Origin is not permitted by gateway policy.');
    this.name = 'CORSRejectedError';
  }
}

export function apiNoStoreMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: 'The requested API endpoint does not exist.',
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof CORSRejectedError) {
    res.status(403).json({
      error: 'ORIGIN_FORBIDDEN',
      message: 'Origin is not allowed.',
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    const isSize = err.code === 'LIMIT_FILE_SIZE';
    res.status(isSize ? 413 : 400).json({
      error: isSize ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
      message: isSize
        ? `File exceeds maximum allowed size of ${config.maxUploadMb} MB.`
        : 'Uploaded file could not be processed.',
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      error: 'INVALID_JSON',
      message: 'Request body must be valid JSON.',
    });
    return;
  }

  const message = err instanceof Error ? err.message : 'Unexpected server error';
  logger.error('Unhandled gateway error', {
    method: req.method,
    path: req.path,
    error: message,
  });

  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred in the gateway.',
  });
}
