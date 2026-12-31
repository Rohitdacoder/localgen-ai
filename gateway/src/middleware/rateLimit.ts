import type { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

export function getClientIp(req: Request): string {
  if (config.trustProxy) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return cfIp.trim();
    }
  }
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

export const generalRateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.generalMax,
  keyGenerator: getClientIp,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many requests. Please slow down and try again shortly.',
  },
});

export const generateRateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.generateMax,
  keyGenerator: getClientIp,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'GENERATE_RATE_LIMITED',
    message: 'Generation request limit reached. Please wait before submitting again.',
  },
});

export const uploadRateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.uploadMax,
  keyGenerator: getClientIp,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'UPLOAD_RATE_LIMITED',
    message: 'Upload limit reached. Please wait before uploading again.',
  },
});
