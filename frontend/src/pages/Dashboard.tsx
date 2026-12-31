import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Cpu,
  Film,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Lock,
  Server,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { StatusCard } from '../components/StatusCard';
import type { PageId, StatusSnapshot, WorkflowMetadata } from '../types/api';
import { formatBytes, formatClock, formatUptime } from '../utils/format';

interface DashboardProps {
  status: StatusSnapshot | null;
  workflows: WorkflowMetadata[];
  gatewayError: string | null;
  streamConnected: boolean;
  onNavigate: (page: PageId) => void;
}

const MODE_ICON = {
  t2i: ImageIcon,
  i2i: Layers,
  t2v: Film,
  i2v: Clapperboard,
};

const MODE_ACCENT = {
  t2i: 'from-indigo-500/20 to-violet-500/10 text-indigo-300 border-indigo-500/25',
  i2i: 'from-violet-500/20 to-fuchsia-500/10 text-violet-300 border-violet-500/25',
  t2v: 'from-cyan-500/20 to-sky-500/10 text-cyan-300 border-cyan-500/25',
  i2v: 'from-emerald-500/20 to-cyan-500/10 text-emerald-300 border-emerald-500/25',
};

export function Dashboard({
  status,
  workflows,
  gatewayError,
  streamConnected,
  onNavigate,
}: DashboardProps) {
  const comfy = status?.comfyui;
  const localQueue = status?.localQueue;
  const security = status?.security;
  const isConnected = Boolean(comfy?.connected && !gatewayError);
  const isBusy = Boolean(isConnected && comfy?.queue?.busy);

  const securityItems = [
    {
      label: 'Gateway Isolation',
      detail: 'Browser talks only to LocalGen gateway',
      ok: Boolean(security?.gatewayIsolation),
    },
    {
      label: 'Workflow Allow-List',
      detail: 'Arbitrary ComfyUI graphs rejected',
      ok: Boolean(security?.workflowAllowList),
    },
    {
      label: 'Single Active Job',
      detail: `Max 1 active · Queue bounded to ${localQueue?.maxQueueSize ?? 5}`,
      ok: Boolean(security?.singleActiveJob),
    },
    {
      label: 'Rate Limiting',
      detail: 'Per-IP limits active on API endpoints',
      ok: Boolean(security?.rateLimitingEnabled),
    },
    {
      label: 'Upload Validation',
      detail: `MIME & magic-bytes check · ${security?.maxUploadMb ?? 10} MB max`,
      ok: Boolean(security?.uploadValidationEnabled),
    },
    {
      label: 'Visitor Isolation',
      detail: 'Signed per-visitor sessions, history & outputs',
      ok: Boolean(security?.visitorIsolationEnabled ?? true),
    },
    {
      label: security?.turnstileEnabled ? 'Turnstile Active' : 'Turnstile Ready',
      detail: security?.turnstileEnabled
        ? 'Human verification enforced on generation'
        : 'Siteverify ready (configure keys for public)',
      ok: Boolean(security?.turnstileEnabled),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Connection Banner */}
      {gatewayError ? (
        <section className="studio-panel relative overflow-hidden border-rose-500/30 bg-gradient-to-r from-rose-500/12 via-surface to-surface p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15 text-rose-300">
                <WifiOff className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-white">
                    Gateway Unavailable
                  </h2>
                  <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase text-rose-200">
                    Offline
                  </span>
                </div>
                <p className="mt-1 max-w-2xl text-sm text-slate-300">
                  The frontend cannot reach the LocalGen AI gateway. Start the gateway service to
                  restore sanitized health checks and real-time updates. Direct browser access to
                  ComfyUI is disabled by design.
                </p>
              </div>
            </div>
          </div>
        </section>
      ) : !isConnected ? (
        <section className="studio-panel relative overflow-hidden border-amber-500/30 bg-gradient-to-r from-amber-500/12 via-surface to-surface p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/15 text-amber-300">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-semibold text-white">
                    ComfyUI Disconnected
                  </h2>
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase text-amber-200">
                    Waiting
                  </span>
                </div>
                <p className="mt-1 max-w-2xl text-sm text-slate-300">
                  The secure gateway is online, but the local ComfyUI backend is currently
                  unreachable. {comfy?.statusMessage ?? 'Ensure ComfyUI is running locally.'} The
                  dashboard will reconnect automatically.
                </p>
              </div>
            </div>
            <div className="shrink-0 rounded-xl border border-line-subtle bg-canvas/70 px-4 py-2.5 text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Gateway Uptime</div>
              <div className="mt-0.5 font-mono text-sm font-medium text-slate-200">
                {formatUptime(status?.gateway.uptimeSeconds)}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="studio-panel relative overflow-hidden border-white/[0.09] bg-gradient-to-r from-indigo-500/12 via-surface to-cyan-500/10 p-6">
          <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -left-20 -bottom-24 h-64 w-64 rounded-full bg-indigo-500/10 blur-3xl" />

          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div
                className={[
                  'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border',
                  isBusy
                    ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                    : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300',
                ].join(' ')}
              >
                <Activity className="h-6 w-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                    {isBusy ? 'Local Engine Processing' : 'Local Studio Connected'}
                  </h2>
                  <span
                    className={[
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase',
                      isBusy
                        ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
                    ].join(' ')}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${isBusy ? 'bg-amber-300 animate-pulse' : 'bg-emerald-300'}`}
                    />
                    {isBusy ? 'Busy' : 'Ready'}
                  </span>
                </div>
                <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-300">
                  {comfy?.statusMessage}. All telemetry is sanitized and relayed exclusively through
                  the LocalGen AI gateway.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:shrink-0">
              <div className="rounded-xl border border-line-subtle bg-canvas/70 px-3 py-2.5 sm:px-3.5">
                <div className="whitespace-nowrap text-[10px] uppercase tracking-wider text-slate-500">
                  Latency
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs font-semibold text-white sm:text-sm">
                  {comfy?.latencyMs !== null && comfy?.latencyMs !== undefined
                    ? `${comfy.latencyMs} ms`
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-canvas/70 px-3 py-2.5 sm:px-3.5">
                <div className="whitespace-nowrap text-[10px] uppercase tracking-wider text-slate-500">
                  Stream
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs font-semibold text-emerald-300 sm:text-sm">
                  {streamConnected && comfy?.wsConnected ? 'WS On' : 'Polling'}
                </div>
              </div>
              <div className="rounded-xl border border-line-subtle bg-canvas/70 px-3 py-2.5 sm:px-3.5">
                <div className="whitespace-nowrap text-[10px] uppercase tracking-wider text-slate-500">
                  Updated
                </div>
                <div className="mt-0.5 whitespace-nowrap font-mono text-xs font-semibold text-slate-200 sm:text-sm">
                  {formatClock(comfy?.checkedAt)}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Telemetry Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatusCard
          label="ComfyUI Engine"
          value={isConnected && comfy?.version ? `v${comfy.version}` : 'Offline'}
          subtitle={
            isConnected
              ? `${comfy?.osPlatform ?? 'Local'} · Python ${comfy?.pythonVersion ?? '—'}`
              : 'Waiting for local engine'
          }
          accent={isConnected ? 'emerald' : 'rose'}
          icon={<Server className="h-4 w-4" />}
          footer={
            <div className="flex items-center justify-between font-mono">
              <span>PyTorch</span>
              <span className="text-slate-200">
                {isConnected ? (comfy?.pytorchVersion ?? '—') : '—'}
              </span>
            </div>
          }
        />

        <StatusCard
          label="GPU & VRAM"
          value={
            isConnected && comfy?.gpu
              ? `${formatBytes(comfy.gpu.vramFreeBytes)} free`
              : 'Unavailable'
          }
          subtitle={
            isConnected && comfy?.gpu ? comfy.gpu.name : 'GPU telemetry paused while offline'
          }
          accent="cyan"
          icon={<Cpu className="h-4 w-4" />}
          progressPercent={isConnected && comfy?.gpu ? comfy.gpu.vramUsedPercent : null}
          footer={
            <div className="flex items-center justify-between gap-2 whitespace-nowrap font-mono">
              <span>Used</span>
              <span className="text-slate-200">
                {isConnected && comfy?.gpu
                  ? `${formatBytes(comfy.gpu.vramUsedBytes)} / ${formatBytes(comfy.gpu.vramTotalBytes)}`
                  : '—'}
              </span>
            </div>
          }
        />

        <StatusCard
          label="System Memory"
          value={
            isConnected && comfy?.ram
              ? `${formatBytes(comfy.ram.freeBytes)} free`
              : 'Unavailable'
          }
          subtitle="Host system RAM"
          accent="indigo"
          icon={<HardDrive className="h-4 w-4" />}
          progressPercent={isConnected && comfy?.ram ? comfy.ram.usedPercent : null}
          footer={
            <div className="flex items-center justify-between gap-2 whitespace-nowrap font-mono">
              <span>Used</span>
              <span className="text-slate-200">
                {isConnected && comfy?.ram
                  ? `${formatBytes(comfy.ram.usedBytes)} / ${formatBytes(comfy.ram.totalBytes)}`
                  : '—'}
              </span>
            </div>
          }
        />

        <StatusCard
          label="Queue Monitor"
          value={
            isConnected && comfy?.queue
              ? `${comfy.queue.runningCount} run · ${comfy.queue.pendingCount} wait`
              : 'No data'
          }
          subtitle={
            localQueue
              ? `LocalGen bounded queue: ${localQueue.activeCount + localQueue.pendingCount} / ${localQueue.maxQueueSize}`
              : 'Single-job concurrency limit'
          }
          accent={isBusy ? 'amber' : 'indigo'}
          icon={<Layers className="h-4 w-4" />}
          footer={
            <div className="flex items-center justify-between font-mono">
              <span>Concurrency</span>
              <span className="text-slate-200">
                Max {localQueue?.maxConcurrent ?? 1} active job
              </span>
            </div>
          }
        />
      </section>

      {/* Studios + Security Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Creative Studios */}
        <section className="space-y-4 xl:col-span-8">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Creative Studios</h3>
              <p className="text-xs text-slate-400">
                Approved allow-listed pipelines sized for your 6 GB VRAM GPU
              </p>
            </div>
            <span className="rounded-full border border-line-subtle bg-surface px-2.5 py-1 font-mono text-[10px] text-slate-400">
              {workflows.length} templates registered
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {workflows.map((wf) => {
              const Icon = MODE_ICON[wf.mode];
              const accentClass = MODE_ACCENT[wf.mode];
              return (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => onNavigate(wf.mode)}
                  className="studio-panel studio-card-hover group flex flex-col justify-between p-5 text-left"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-xl border bg-gradient-to-br ${accentClass}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <span
                        className={[
                          'rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium',
                          wf.enabled
                            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                            : 'border-line-subtle bg-canvas/70 text-slate-400',
                        ].join(' ')}
                      >
                        {wf.enabled ? 'Live' : `Phase ${wf.phase}`}
                      </span>
                    </div>

                    <h4 className="mt-4 font-display text-[15px] font-semibold text-white transition group-hover:text-indigo-200">
                      {wf.name}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      {wf.description}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-line-subtle pt-3 text-[11px]">
                    <span className="font-mono text-slate-400">
                      {wf.defaults.width}×{wf.defaults.height} · {wf.defaults.steps} steps
                      {wf.defaults.frames ? ` · ${wf.defaults.frames}f` : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-indigo-300 transition group-hover:translate-x-0.5">
                      {wf.enabled ? 'Open Studio' : 'Preview'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Security & Gateway Posture */}
        <section className="studio-panel flex flex-col p-5 xl:col-span-4">
          <div className="flex items-center gap-2.5 border-b border-line-subtle pb-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-semibold text-white">Security Posture</h3>
              <p className="text-[11px] text-slate-400">Active Phase 3 protections</p>
            </div>
          </div>

          <ul className="mt-4 flex-1 space-y-3">
            {securityItems.map((item) => (
              <li key={item.label} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">{item.label}</div>
                  <div className="text-[11px] text-slate-400">{item.detail}</div>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex items-center justify-between rounded-xl border border-line-subtle bg-canvas/70 px-3.5 py-2.5 text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Lock className="h-3.5 w-3.5 text-indigo-300" />
              Public Tunnel
            </span>
            <span className="font-mono font-medium text-slate-200">
              {security?.publicTunnelEnabled ? 'Active (HTTPS)' : 'Localhost Only'}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
