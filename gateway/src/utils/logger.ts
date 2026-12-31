const WINDOWS_PATH_RE = /[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\?)+/g;
const UNIX_HOME_PATH_RE = /\/(?:home|Users|root|var|etc|opt|mnt)\/[^\s'"]+/g;

export function redactPaths(input: string): string {
  return input
    .replace(WINDOWS_PATH_RE, '[redacted-path]')
    .replace(UNIX_HOME_PATH_RE, '[redacted-path]');
}

function formatMeta(meta?: Record<string, unknown>): string {
  if (!meta || Object.keys(meta).length === 0) return '';
  try {
    return ` ${redactPaths(JSON.stringify(meta))}`;
  } catch {
    return '';
  }
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    console.log(`[${new Date().toISOString()}] INFO  ${redactPaths(message)}${formatMeta(meta)}`);
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    console.warn(`[${new Date().toISOString()}] WARN  ${redactPaths(message)}${formatMeta(meta)}`);
  },
  error(message: string, meta?: Record<string, unknown>): void {
    console.error(`[${new Date().toISOString()}] ERROR ${redactPaths(message)}${formatMeta(meta)}`);
  },
};
