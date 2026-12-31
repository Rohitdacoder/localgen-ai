import type { ReactNode } from 'react';

interface StatusCardProps {
  label: string;
  value: string;
  subtitle?: string;
  icon: ReactNode;
  accent?: 'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose';
  progressPercent?: number | null;
  footer?: ReactNode;
}

const ACCENT_MAP: Record<NonNullable<StatusCardProps['accent']>, { iconBg: string; bar: string }> = {
  indigo: {
    iconBg: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25',
    bar: 'from-indigo-500 to-violet-400',
  },
  cyan: {
    iconBg: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25',
    bar: 'from-cyan-500 to-indigo-400',
  },
  emerald: {
    iconBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    bar: 'from-emerald-500 to-cyan-400',
  },
  amber: {
    iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    bar: 'from-amber-500 to-orange-400',
  },
  rose: {
    iconBg: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    bar: 'from-rose-500 to-amber-400',
  },
};

export function StatusCard({
  label,
  value,
  subtitle,
  icon,
  accent = 'indigo',
  progressPercent,
  footer,
}: StatusCardProps) {
  const styles = ACCENT_MAP[accent];
  const clamped =
    progressPercent !== null && progressPercent !== undefined
      ? Math.max(0, Math.min(100, progressPercent))
      : null;

  return (
    <div className="studio-panel studio-card-hover flex flex-col justify-between p-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="text-xs font-medium uppercase tracking-[0.09em] text-slate-400">
            {label}
          </div>
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${styles.iconBg}`}
          >
            {icon}
          </div>
        </div>

        <div className="mt-3 font-display text-2xl font-semibold tracking-tight text-white">
          {value}
        </div>
        {subtitle && (
          <div className="mt-1 truncate text-xs text-slate-400" title={subtitle}>
            {subtitle}
          </div>
        )}
      </div>

      <div className="mt-4 space-y-2.5">
        {clamped !== null && (
          <div>
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] text-slate-400">
              <span>Utilization</span>
              <span>{clamped.toFixed(1)}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${styles.bar} transition-all duration-500`}
                style={{ width: `${clamped}%` }}
              />
            </div>
          </div>
        )}
        {footer && (
          <div className="border-t border-line-subtle pt-2.5 text-[11px] text-slate-400">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
