import {
  Clapperboard,
  Film,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Layers,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PageId } from '../types/api';

interface NavItem {
  id: PageId;
  label: string;
  badge?: string;
  live?: boolean;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 't2i', label: 'Text to Image', live: true, badge: 'Live', icon: ImageIcon },
  { id: 'i2i', label: 'Image to Image', live: true, badge: 'Live', icon: Layers },
  { id: 't2v', label: 'Text to Video', live: true, badge: 'Live', icon: Film },
  { id: 'i2v', label: 'Image to Video', live: true, badge: 'Live', icon: Clapperboard },
  { id: 'history', label: 'History', icon: History },
];

interface SidebarProps {
  activePage: PageId;
  onSelect: (page: PageId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  comfyConnected: boolean;
  gatewayReachable: boolean;
  activeQueueCount: number;
}

export function Sidebar({
  activePage,
  onSelect,
  mobileOpen,
  onCloseMobile,
  comfyConnected,
  gatewayReachable,
  activeQueueCount,
}: SidebarProps) {
  const handleSelect = (page: PageId) => {
    onSelect(page);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={[
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line-subtle bg-[#0a0c12]/95 backdrop-blur-2xl transition-transform duration-200 lg:static lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        ].join(' ')}
      >
        {/* Brand */}
        <div className="flex h-16 items-center justify-between border-b border-line-subtle px-5">
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="flex items-center gap-3 text-left"
          >
            <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 shadow-glow">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5 12 3" />
                <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <div>
              <div className="font-display text-[15px] font-semibold leading-none tracking-tight text-white">
                LocalGen AI
              </div>
              <div className="mt-1 text-[11px] font-medium text-slate-400">
                Creative Studio
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5" aria-label="Primary">
          <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Workspace
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={[
                  'group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all',
                  active
                    ? 'bg-gradient-to-r from-indigo-500/20 to-cyan-400/10 text-white shadow-[inset_0_0_0_1px_rgba(99,102,241,0.35)]'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                ].join(' ')}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={[
                      'h-4 w-4 transition-colors',
                      active ? 'text-indigo-300' : 'text-slate-500 group-hover:text-slate-300',
                    ].join(' ')}
                  />
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={[
                      'rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium',
                      item.live
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : active
                          ? 'bg-indigo-400/20 text-indigo-200'
                          : 'bg-white/[0.05] text-slate-500',
                    ].join(' ')}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer posture */}
        <div className="border-t border-line-subtle p-3.5">
          <div className="rounded-xl border border-line-subtle bg-canvas/70 p-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>Gateway Isolated</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
              Phase 3 · Image &amp; Wan 2.2 Video active. Loopback only.
            </p>
            <div className="mt-2.5 flex items-center justify-between border-t border-line-subtle pt-2 text-[11px]">
              <span className="text-slate-500">
                {activeQueueCount > 0 ? `Queue (${activeQueueCount})` : 'Pipeline'}
              </span>
              <span
                className={
                  !gatewayReachable
                    ? 'font-medium text-rose-300'
                    : comfyConnected
                      ? activeQueueCount > 0
                        ? 'font-medium text-amber-300'
                        : 'font-medium text-emerald-300'
                      : 'font-medium text-amber-300'
                }
              >
                {!gatewayReachable
                  ? 'Gateway offline'
                  : comfyConnected
                    ? activeQueueCount > 0
                      ? 'Generating'
                      : 'Online'
                    : 'Engine offline'}
              </span>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
