import { Router } from 'express';
import { config } from '../config.js';
import {
  extractVisitorTokenFromRequest,
  getVisitorQuotaStatus,
  issueVisitorToken,
  verifyVisitorToken,
} from '../services/visitorSession.js';

export function createSessionRouter(): Router {
  const router = Router();

  router.post('/', (req, res) => {
    const existingToken = extractVisitorTokenFromRequest(req);
    const existingVisitorId = verifyVisitorToken(existingToken);

    if (existingToken && existingVisitorId) {
      res.status(200).json({
        token: existingToken,
        quota: getVisitorQuotaStatus(existingVisitorId),
        turnstileEnabled: config.turnstile.enabled,
      });
      return;
    }

    const issued = issueVisitorToken();
    res.status(201).json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      quota: getVisitorQuotaStatus(issued.visitorId),
      turnstileEnabled: config.turnstile.enabled,
    });
  });

  router.get('/quota', (req, res) => {
    const token = extractVisitorTokenFromRequest(req);
    const visitorId = verifyVisitorToken(token);
    if (!visitorId) {
      res.status(401).json({
        error: 'INVALID_VISITOR_SESSION',
        message: 'A valid visitor session token is required.',
      });
      return;
    }

    res.status(200).json({
      quota: getVisitorQuotaStatus(visitorId),
      turnstileEnabled: config.turnstile.enabled,
    });
  });

  return router;
}
