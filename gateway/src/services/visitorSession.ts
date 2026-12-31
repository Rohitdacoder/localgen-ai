import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function signPayload(visitorId: string, issuedAt: number): string {
  return crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${visitorId}.${issuedAt}`)
    .digest('base64url');
}

export function issueVisitorToken(): { token: string; visitorId: string; expiresAt: string } {
  const visitorId = crypto.randomUUID();
  const issuedAt = Date.now();
  const sig = signPayload(visitorId, issuedAt);
  return {
    token: `${visitorId}.${issuedAt}.${sig}`,
    visitorId,
    expiresAt: new Date(issuedAt + TOKEN_TTL_MS).toISOString(),
  };
}

export function verifyVisitorToken(token: string | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;

  const [visitorId, issuedAtStr, sig] = parts;
  if (!visitorId || !issuedAtStr || !sig || !UUID_RE.test(visitorId)) return null;

  const issuedAt = Number(issuedAtStr);
  if (!Number.isFinite(issuedAt) || issuedAt <= 0) return null;
  if (Date.now() - issuedAt > TOKEN_TTL_MS) return null;

  const expectedSig = signPayload(visitorId, issuedAt);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  return visitorId;
}

export function extractVisitorTokenFromRequest(req: Request): string | undefined {
  const headerVal = req.headers['x-visitor-token'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  const queryVal = req.query.vt;
  if (typeof queryVal === 'string' && queryVal.trim()) {
    return queryVal.trim();
  }
  return undefined;
}

export function requireVisitorSession(req: Request, res: Response, next: NextFunction): void {
  const token = extractVisitorTokenFromRequest(req);
  const visitorId = verifyVisitorToken(token);
  if (!visitorId) {
    res.status(401).json({
      error: 'INVALID_VISITOR_SESSION',
      message: 'A valid visitor session token is required.',
    });
    return;
  }
  req.visitorId = visitorId;
  next();
}

// Per-visitor hourly generation quota tracker
const visitorJobTimestamps = new Map<string, number[]>();
const ONE_HOUR_MS = 60 * 60 * 1000;

export function getVisitorQuotaStatus(visitorId: string): {
  used: number;
  limit: number;
  remaining: number;
} {
  const now = Date.now();
  const list = (visitorJobTimestamps.get(visitorId) ?? []).filter(
    (ts) => now - ts < ONE_HOUR_MS
  );
  if (list.length === 0) {
    visitorJobTimestamps.delete(visitorId);
  } else {
    visitorJobTimestamps.set(visitorId, list);
  }
  const limit = config.visitorMaxJobsPerHour;
  return {
    used: list.length,
    limit,
    remaining: Math.max(0, limit - list.length),
  };
}

export function consumeVisitorQuota(visitorId: string): boolean {
  const status = getVisitorQuotaStatus(visitorId);
  if (status.remaining <= 0) return false;
  const list = visitorJobTimestamps.get(visitorId) ?? [];
  list.push(Date.now());
  visitorJobTimestamps.set(visitorId, list);
  return true;
}

declare global {
  namespace Express {
    interface Request {
      visitorId?: string;
    }
  }
}
