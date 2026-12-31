import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeText(value: string): string {
  return value.replace(CONTROL_CHARS_RE, '').trim();
}

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const optionalFiniteNumber = (schema: z.ZodNumber) =>
  z.preprocess((val) => {
    if (val === undefined || val === null || val === '') return undefined;
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
      const parsed = Number(val);
      return Number.isFinite(parsed) ? parsed : val;
    }
    return val;
  }, schema.optional());

export const createJobSchema = z.object({
  workflowId: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Invalid workflow identifier format'),
  prompt: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(1, 'Prompt is required').max(2000, 'Prompt exceeds 2000 characters')),
  negativePrompt: z
    .string()
    .optional()
    .default('')
    .transform(sanitizeText)
    .pipe(z.string().max(1500, 'Negative prompt exceeds 1500 characters')),
  width: optionalFiniteNumber(z.number().int().min(256).max(1024).multipleOf(8)),
  height: optionalFiniteNumber(z.number().int().min(256).max(1024).multipleOf(8)),
  steps: optionalFiniteNumber(z.number().int().min(1).max(50)),
  cfg: optionalFiniteNumber(z.number().min(1).max(20)),
  seed: optionalFiniteNumber(z.number().int().min(-1).max(2147483647)),
  denoise: optionalFiniteNumber(z.number().min(0.05).max(1)),
  frames: optionalFiniteNumber(z.number().int().min(9).max(49)),
  fps: optionalFiniteNumber(z.number().int().min(8).max(24)),
  modelVariant: z.enum(['q4', 'q5']).optional(),
});

export type CreateJobInput = z.infer<typeof createJobSchema>;

export function detectImageSignature(buffer: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function getExtensionLower(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  return dotIdx >= 0 ? base.slice(dotIdx).toLowerCase() : '';
}

export interface UploadValidationResult {
  valid: boolean;
  detectedMime?: 'image/png' | 'image/jpeg' | 'image/webp';
  error?: string;
}

export function validateUploadedImage(
  file: Express.Multer.File | undefined
): UploadValidationResult {
  if (!file) {
    return { valid: false, error: 'Image file is required.' };
  }

  if (file.size === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }

  if (file.size > config.maxUploadBytes) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size of ${config.maxUploadMb} MB.`,
    };
  }

  const ext = getExtensionLower(file.originalname);
  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return { valid: false, error: 'Only PNG, JPEG, and WebP images are allowed.' };
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
    return { valid: false, error: 'Unsupported image MIME type.' };
  }

  const detectedMime = detectImageSignature(file.buffer);
  if (!detectedMime) {
    return { valid: false, error: 'File contents do not match a valid PNG, JPEG, or WebP image.' };
  }

  if (detectedMime !== file.mimetype) {
    return { valid: false, error: 'Image MIME type does not match file signature.' };
  }

  return { valid: true, detectedMime };
}

export const imageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
    fields: 12,
  },
  fileFilter(_req, file, callback) {
    const ext = getExtensionLower(file.originalname);
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype) || !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
      callback(new Error('Only PNG, JPEG, and WebP images are allowed.'));
      return;
    }
    callback(null, true);
  },
});
