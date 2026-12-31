import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FRONTEND_DIST = path.resolve(__dirname, '../../frontend/dist');

const boolEnv = (defaultVal: boolean) =>
  z
    .string()
    .default(defaultVal ? 'true' : 'false')
    .transform((val) => val.trim().toLowerCase() === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  COMFYUI_URL: z
    .string()
    .url()
    .refine(
      (val) => {
        const u = new URL(val);
        return u.protocol === 'http:' || u.protocol === 'https:';
      },
      { message: 'COMFYUI_URL must use http or https protocol' }
    )
    .default('http://127.0.0.1:8188'),
  COMFYUI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
  COMFYUI_POLL_INTERVAL_MS: z.coerce.number().int().min(1500).max(60000).default(4000),
  ALLOWED_ORIGINS: z
    .string()
    .default('http://127.0.0.1:5173,http://localhost:5173'),
  TRUST_PROXY: z
    .string()
    .default('false')
    .transform((val) => {
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true') return 1;
      if (normalized === 'false' || normalized === '') return false;
      const num = Number(normalized);
      if (Number.isInteger(num) && num >= 0 && num <= 5) return num;
      return false;
    }),
  SERVE_FRONTEND: boolEnv(false),
  FRONTEND_DIST_DIR: z.string().default(DEFAULT_FRONTEND_DIST),
  SESSION_SECRET: z.string().optional().default(''),
  TURNSTILE_ENABLED: boolEnv(false),
  TURNSTILE_SECRET_KEY: z.string().optional().default(''),
  TURNSTILE_EXPECTED_HOSTNAMES: z.string().optional().default(''),
  VISITOR_MAX_JOBS_PER_HOUR: z.coerce.number().int().min(1).max(200).default(15),
  MAX_QUEUE_SIZE: z.coerce.number().int().min(1).max(20).default(5),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(50).default(10),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().min(10).max(2000).default(120),
  RATE_LIMIT_GENERATE_MAX: z.coerce.number().int().min(1).max(200).default(10),
  RATE_LIMIT_UPLOAD_MAX: z.coerce.number().int().min(1).max(200).default(20),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid gateway environment configuration: ${issues}`);
}

const raw = parsed.data;
const comfyUrl = new URL(raw.COMFYUI_URL);
const comfyWsUrl = new URL(comfyUrl.toString());
comfyWsUrl.protocol = comfyUrl.protocol === 'https:' ? 'wss:' : 'ws:';
comfyWsUrl.pathname = `${comfyUrl.pathname.replace(/\/$/, '')}/ws`;

const allowedOrigins = raw.ALLOWED_ORIGINS.split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

const turnstileHostnames = raw.TURNSTILE_EXPECTED_HOSTNAMES.split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

const sessionSecret =
  raw.SESSION_SECRET.trim().length >= 32
    ? raw.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const config = Object.freeze({
  nodeEnv: raw.NODE_ENV,
  isProduction: raw.NODE_ENV === 'production',
  host: raw.HOST,
  port: raw.PORT,
  comfyUiUrl: raw.COMFYUI_URL.replace(/\/$/, ''),
  comfyUiWsUrl: comfyWsUrl.toString(),
  comfyUiTimeoutMs: raw.COMFYUI_TIMEOUT_MS,
  comfyUiPollIntervalMs: raw.COMFYUI_POLL_INTERVAL_MS,
  allowedOrigins,
  trustProxy: raw.TRUST_PROXY,
  serveFrontend: raw.SERVE_FRONTEND,
  frontendDistDir: path.resolve(raw.FRONTEND_DIST_DIR),
  sessionSecret,
  turnstile: Object.freeze({
    enabled: raw.TURNSTILE_ENABLED,
    secretKey: raw.TURNSTILE_SECRET_KEY.trim(),
    expectedHostnames: turnstileHostnames,
  }),
  visitorMaxJobsPerHour: raw.VISITOR_MAX_JOBS_PER_HOUR,
  maxConcurrentJobs: 1 as const,
  maxQueueSize: raw.MAX_QUEUE_SIZE,
  maxUploadMb: raw.MAX_UPLOAD_MB,
  maxUploadBytes: raw.MAX_UPLOAD_MB * 1024 * 1024,
  rateLimit: Object.freeze({
    windowMs: raw.RATE_LIMIT_WINDOW_MS,
    generalMax: raw.RATE_LIMIT_GENERAL_MAX,
    generateMax: raw.RATE_LIMIT_GENERATE_MAX,
    uploadMax: raw.RATE_LIMIT_UPLOAD_MAX,
  }),
});

export type GatewayConfig = typeof config;
