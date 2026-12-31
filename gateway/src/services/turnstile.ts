import { config } from '../config.js';
import { logger } from '../utils/logger.js';

interface SiteverifyResponse {
  success?: boolean;
  hostname?: string;
  'error-codes'?: string[];
}

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp: string | undefined
): Promise<{ ok: boolean; reason?: string }> {
  if (!config.turnstile.enabled) {
    return { ok: true };
  }

  if (!config.turnstile.secretKey) {
    logger.error('Turnstile is enabled but TURNSTILE_SECRET_KEY is missing');
    return { ok: false, reason: 'Turnstile verification is not configured on the server.' };
  }

  if (!token || typeof token !== 'string' || token.trim().length < 10 || token.length > 4096) {
    return { ok: false, reason: 'Please complete the Turnstile verification challenge.' };
  }

  const form = new URLSearchParams();
  form.set('secret', config.turnstile.secretKey);
  form.set('response', token.trim());
  if (remoteIp) {
    form.set('remoteip', remoteIp);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false, reason: 'Turnstile verification service unavailable.' };
    }

    const result = (await response.json()) as SiteverifyResponse;
    if (!result.success) {
      return { ok: false, reason: 'Turnstile verification failed. Please retry.' };
    }

    if (config.turnstile.expectedHostnames.length > 0) {
      const host = (result.hostname ?? '').trim().toLowerCase();
      if (!host || !config.turnstile.expectedHostnames.includes(host)) {
        logger.warn('Turnstile hostname mismatch', { host });
        return { ok: false, reason: 'Turnstile token hostname mismatch.' };
      }
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'Could not verify Turnstile token.' };
  } finally {
    clearTimeout(timeout);
  }
}
