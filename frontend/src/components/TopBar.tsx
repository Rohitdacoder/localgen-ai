import { Cpu, Layers, Menu, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { PageId, StatusSnapshot } from '../types/api';
import { formatBytes } from '../utils/format';

const PAGE_TITLES: Record<PageId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'System Dashboard',
    subtitle: 'Real-time gateway health, GPU telemetry, and queue posture',
  },
  t2i: {
    title: 'Text to Image',
    subtitle: 'Stable Diffusion 1.5 FP16 · 512×512 default tuned for 6 GB VRAM',
  },
  i2i: {
    title: 'Image to Image',
    subtitle: 'Reference-guided SD 1.5 transformation with denoise control',
  },
  t2v: {
    title: 'Text to Video',
    subtitle: 'Wan 2.2 5B GGUF (Q4/Q5) · Short MP4 clips tuned for 6 GB VRAM',
  },
  i2v: {
    title: 'Image to Video',
    subtitle: 'Animate source frames into H.264 MP4 clips with Wan 2.2 GGUF',
  },
  history: {
    title: 'Generation History',
    subtitle: 'Recent outputs and safe gateway downloads',
  },
};

interface TopBarProps {
  activePage: PageId;
  status: StatusSnapshot | null;
  gatewayError: string | null;
  streamConnected: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenMobileMenu: () => void;
}

export function TopBar({
  activePage,
  status,
  gatewayError,
  streamConnected,
  isRefreshing,
  onRefresh,
  onOpenMobileMenu,
}: TopBarProps) {
  const meta = PAGE_TITLES[activePage];
  const comfy = status?.comfyui;
  const connected = Boolean(comfy?.connected && !gatewayError);
  const busy = Boolean(connected && comfy?.queue?.busy);
  const vramText =
    comfy?.gpu ? `${formatBytes(comfy.gpu.vramFreeBytes)} free` : 'VRAM —';

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line-subtle bg-canvas/75 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg border border-line-subtle bg-surface p-2 text-slate-300 hover:bg-surface-hover lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate font-display text-base font-semibold tracking-tight text-white sm:text-lg">
            {meta.title}
          </h1>
          <p className="hidden truncate text-xs text-slate-400 sm:block">
            {meta.subtitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        {/* VRAM pill */}
        <div className="hidden items-center gap-1.5 rounded-full border border-line-subtle bg-surface/90 px-3 py-1.5 text-xs text-slate-300 md:flex">
          <Cpu className="h-3.5 w-3.5 text-cyan-400" />
          <span className="font-mono">{vramText}</span>
        </div>

        {/* Queue pill */}
        <div className="hidden items-center gap-1.5 rounded-full border border-line-subtle bg-surface/90 px-3 py-1.5 text-xs text-slate-300 sm:flex">
          <Layers className="h-3.5 w-3.5 text-indigo-400" />
          <span className="font-mono">
            {connected && comfy?.queue
              ? `Q: ${comfy.queue.runningCount} run · ${comfy.queue.pendingCount} wait`
              : 'Q: —'}
          </span>
        </div>

        {/* Live connection badge */}
        <div
          className={[
            'flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium',
            gatewayError || !connected
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : busy
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
          ].join(' ')}
        >
          <span
            className={[
              'h-2 w-2 rounded-full',
              gatewayError || !connected
                ? 'bg-rose-400'
                : busy
                  ? 'animate-pulse bg-amber-400'
                  : 'animate-pulse bg-emerald-400',
            ].join(' ')}
          />
          <span className="hidden sm:inline">
            {gatewayError
              ? 'Gateway Offline'
              : !connected
                ? 'ComfyUI Disconnected'
                : busy
                  ? 'Engine Busy'
                  : 'ComfyUI Ready'}
          </span>
          {streamConnected && !gatewayError ? (
            <Wifi className="h-3 w-3 opacity-75" />
          ) : (
            <WifiOff className="h-3 w-3 opacity-75" />
          )}
        </div>

        {/* Refresh */}
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-line-subtle bg-surface text-slate-300 transition hover:border-line-strong hover:bg-surface-hover hover:text-white disabled:opacity-50"
          title="Refresh telemetry"
          aria-label="Refresh telemetry"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </header>
  );
}
