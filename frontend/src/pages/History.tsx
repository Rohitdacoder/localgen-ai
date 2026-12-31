import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Film,
  History as HistoryIcon,
  Image as ImageIcon,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { deleteHistoryItem, fetchHistory, resolveAssetUrl } from '../api/gateway';
import type { HistoryItem } from '../types/api';

type FilterType = 'all' | 'image' | 'video';

interface HistoryPageProps {
  refreshToken: number;
}

export function HistoryPage({ refreshToken }: HistoryPageProps) {
  const [filter, setFilter] = useState<FilterType>('all');
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchHistory();
      setItems(res.items);
      setError(null);
    } catch {
      setError('Could not load generation history from the gateway.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, refreshToken]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteHistoryItem(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (selected?.id === id) setSelected(null);
    } catch {
      setError('Could not remove history entry.');
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = items.filter((item) =>
    filter === 'all' ? true : item.outputType === filter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Output Library</h2>
          <p className="text-xs text-slate-400">
            {items.length} persisted LocalGen AI generation{items.length === 1 ? '' : 's'} · Safe
            gateway proxy
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-line-subtle bg-surface p-1">
            {(['all', 'image', 'video'] as const).map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition',
                    active
                      ? 'bg-indigo-500/25 text-white shadow-[inset_0_0_0_1px_rgba(99,102,241,0.35)]'
                      : 'text-slate-400 hover:text-slate-200',
                  ].join(' ')}
                >
                  {tab === 'image' && <ImageIcon className="h-3.5 w-3.5" />}
                  {tab === 'video' && <Film className="h-3.5 w-3.5" />}
                  {tab}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line-subtle bg-surface text-slate-300 transition hover:bg-surface-hover hover:text-white"
            title="Refresh history"
            aria-label="Refresh history"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="studio-panel border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {!loading && filtered.length === 0 ? (
        <div className="studio-panel flex min-h-[380px] flex-col items-center justify-center p-10 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-line-strong bg-surface-elevated text-indigo-300 shadow-glow">
            <HistoryIcon className="h-7 w-7" />
          </div>
          <h3 className="mt-5 font-display text-lg font-semibold text-white">
            No {filter === 'all' ? 'LocalGen AI Generations' : `${filter} outputs`} Yet
          </h3>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
            Generate images or Wan 2.2 videos from the studios. Outputs persist safely in
            LocalGen AI&apos;s history index with no local paths exposed.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((item) => {
            const output = item.outputs[0];
            if (!output) return null;
            const isVideo = output.outputType === 'video';
            return (
              <article
                key={item.id}
                className="studio-panel studio-card-hover group flex flex-col overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="relative aspect-square w-full overflow-hidden bg-canvas"
                >
                  {isVideo ? (
                    <>
                      <video
                        src={resolveAssetUrl(output.previewUrl)}
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        onMouseEnter={(e) => {
                          void e.currentTarget.play().catch(() => {});
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.pause();
                          e.currentTarget.currentTime = 0;
                        }}
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 transition group-hover:bg-black/5">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md">
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        </span>
                      </span>
                    </>
                  ) : (
                    <img
                      src={resolveAssetUrl(output.previewUrl)}
                      alt={item.prompt}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  )}
                  <span className="absolute left-2.5 top-2.5 rounded-md border border-white/15 bg-black/65 px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-slate-100 backdrop-blur-md">
                    {item.mode}
                  </span>
                  {item.durationMs !== null && (
                    <span className="absolute bottom-2.5 right-2.5 rounded-md border border-white/10 bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 backdrop-blur-md">
                      {(item.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </button>

                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <p className="line-clamp-2 text-xs font-medium leading-relaxed text-slate-200">
                      {item.prompt}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {item.params.width}×{item.params.height} · {item.params.steps}st · CFG{' '}
                      {item.params.cfg}
                      {item.params.frames ? ` · ${item.params.frames}f` : ''}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-subtle pt-2.5">
                    <a
                      href={resolveAssetUrl(output.downloadUrl)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1.5 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/25"
                    >
                      <Download className="h-3 w-3" />
                      {isVideo ? 'Download MP4' : 'Download'}
                    </a>
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => void handleDelete(item.id)}
                      className="rounded-lg border border-line-subtle p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
                      title="Remove from history"
                      aria-label="Remove from history"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {selected && selected.outputs[0] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setSelected(null)}
        >
          <div
            className="studio-panel max-h-[92vh] w-full max-w-3xl overflow-y-auto border-line-strong p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line-subtle pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-indigo-200">
                    {selected.mode}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {new Date(selected.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-line-subtle bg-canvas">
              {selected.outputs[0].outputType === 'video' ? (
                <video
                  key={selected.outputs[0].id}
                  src={resolveAssetUrl(selected.outputs[0].previewUrl)}
                  controls
                  loop
                  autoPlay
                  playsInline
                  className="mx-auto max-h-[60vh] w-full object-contain"
                />
              ) : (
                <img
                  src={resolveAssetUrl(selected.outputs[0].previewUrl)}
                  alt={selected.prompt}
                  className="mx-auto max-h-[60vh] w-full object-contain"
                />
              )}
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <div>
                <span className="text-slate-500">Prompt: </span>
                <span className="text-slate-200">{selected.prompt}</span>
              </div>
              {selected.negativePrompt && (
                <div>
                  <span className="text-slate-500">Negative: </span>
                  <span className="text-slate-300">{selected.negativePrompt}</span>
                </div>
              )}
              <div className="font-mono text-[11px] text-slate-400">
                {selected.params.width}×{selected.params.height} · {selected.params.steps} steps ·
                CFG {selected.params.cfg} · Seed {selected.params.seed}
                {selected.params.denoise !== undefined
                  ? ` · Denoise ${selected.params.denoise}`
                  : ''}
                {selected.params.frames !== undefined
                  ? ` · ${selected.params.frames}f @ ${selected.params.fps ?? 12}fps`
                  : ''}
                {selected.params.modelVariant
                  ? ` · ${selected.params.modelVariant.toUpperCase()}`
                  : ''}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleDelete(selected.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove from History
              </button>
              <a
                href={resolveAssetUrl(selected.outputs[0].downloadUrl)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
              >
                <Download className="h-3.5 w-3.5" />
                {selected.outputs[0].outputType === 'video' ? 'Download MP4' : 'Download Image'}
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
