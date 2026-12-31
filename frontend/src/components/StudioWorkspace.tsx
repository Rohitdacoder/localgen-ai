import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Dices,
  Download,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  XCircle,
} from 'lucide-react';
import {
  TURNSTILE_SITE_KEY,
  cancelJob,
  resolveAssetUrl,
  submitI2IJob,
  submitI2VJob,
  submitT2IJob,
  submitT2VJob,
} from '../api/gateway';
import type { LocalJobSummary, VideoModelVariant, WorkflowMetadata } from '../types/api';
import { formatBytes } from '../utils/format';
import { TurnstileWidget } from './TurnstileWidget';

interface StudioWorkspaceProps {
  workflow: WorkflowMetadata | undefined;
  fallbackTitle: string;
  fallbackMode: 't2i' | 'i2i' | 't2v' | 'i2v';
  comfyConnected: boolean;
  turnstileRequired: boolean;
  latestJob: LocalJobSummary | undefined;
  onJobCreated: (job: LocalJobSummary) => void;
}

const IMAGE_RES_PRESETS = [
  { label: '512×512 (Fast)', width: 512, height: 512 },
  { label: '512×768 (Portrait)', width: 512, height: 768 },
  { label: '768×512 (Landscape)', width: 768, height: 512 },
  { label: '640×640 (Balanced)', width: 640, height: 640 },
];

const VIDEO_RES_PRESETS = [
  { label: '512×320 (Safe Default)', width: 512, height: 320 },
  { label: '320×512 (Portrait)', width: 320, height: 512 },
  { label: '480×480 (Square)', width: 480, height: 480 },
  { label: '640×384 (Wide)', width: 640, height: 384 },
];

export function StudioWorkspace({
  workflow,
  fallbackTitle,
  fallbackMode,
  comfyConnected,
  turnstileRequired,
  latestJob,
  onJobCreated,
}: StudioWorkspaceProps) {
  const isVideo = fallbackMode === 't2v' || fallbackMode === 'i2v';
  const requiresImage = fallbackMode === 'i2i' || fallbackMode === 'i2v';

  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState(
    isVideo
      ? 'blurry, flickering, static frame, distorted motion, low quality, watermark, text'
      : 'blurry, low quality, distorted, watermark, text, artifacts'
  );
  const [width, setWidth] = useState(workflow?.defaults.width ?? (isVideo ? 512 : 512));
  const [height, setHeight] = useState(workflow?.defaults.height ?? (isVideo ? 320 : 512));
  const [steps, setSteps] = useState(workflow?.defaults.steps ?? (isVideo ? 14 : 24));
  const [cfg, setCfg] = useState(workflow?.defaults.cfg ?? (isVideo ? 5 : 7));
  const [seed, setSeed] = useState(-1);
  const [denoise, setDenoise] = useState(workflow?.defaults.denoise ?? 0.65);
  const [frames, setFrames] = useState(workflow?.defaults.frames ?? 25);
  const [fps, setFps] = useState(workflow?.defaults.fps ?? 12);
  const [modelVariant, setModelVariant] = useState<VideoModelVariant>(
    workflow?.defaults.modelVariant ?? 'q4'
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetCounter, setTurnstileResetCounter] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync defaults when switching studio modes
  useEffect(() => {
    setFormError(null);
    setNegativePrompt(
      isVideo
        ? 'blurry, flickering, static frame, distorted motion, low quality, watermark, text'
        : 'blurry, low quality, distorted, watermark, text, artifacts'
    );
    if (!workflow) return;
    setWidth(workflow.defaults.width);
    setHeight(workflow.defaults.height);
    setSteps(workflow.defaults.steps);
    setCfg(workflow.defaults.cfg);
    if (workflow.defaults.denoise !== undefined) setDenoise(workflow.defaults.denoise);
    if (workflow.defaults.frames !== undefined) setFrames(workflow.defaults.frames);
    if (workflow.defaults.fps !== undefined) setFps(workflow.defaults.fps);
    if (workflow.defaults.modelVariant) setModelVariant(workflow.defaults.modelVariant);
  }, [fallbackMode, isVideo, workflow]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  const handleSelectFile = (file: File | undefined) => {
    setFormError(null);
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setFormError('Only PNG, JPEG, and WebP images are supported.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Image exceeds maximum upload limit of 10 MB.');
      return;
    }

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setSelectedFile(file);
    setPreviewObjectUrl(URL.createObjectURL(file));
  };

  const clearSelectedFile = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setSelectedFile(null);
    setPreviewObjectUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isJobActive =
    latestJob &&
    (latestJob.status === 'queued' ||
      latestJob.status === 'uploading' ||
      latestJob.status === 'running' ||
      latestJob.status === 'cancelling');

  const handleGenerate = async () => {
    setFormError(null);
    const trimmed = prompt.trim();
    if (!trimmed) {
      setFormError(
        `Please enter a prompt to generate ${isVideo ? 'a video' : 'an image'}.`
      );
      return;
    }
    if (!comfyConnected) {
      setFormError('ComfyUI is currently offline. Start ComfyUI and try again.');
      return;
    }
    if (requiresImage && !selectedFile) {
      setFormError(
        `Please upload a PNG, JPEG, or WebP reference image for ${fallbackTitle}.`
      );
      return;
    }
    if (turnstileRequired && !turnstileToken) {
      setFormError('Please complete the human verification challenge before generating.');
      return;
    }

    setSubmitting(true);
    try {
      let response;
      if (fallbackMode === 'i2i' && selectedFile) {
        response = await submitI2IJob({
          workflowId: 'sd15-i2i',
          prompt: trimmed,
          negativePrompt: negativePrompt.trim(),
          width,
          height,
          steps,
          cfg,
          seed,
          denoise,
          image: selectedFile,
          turnstileToken,
        });
      } else if (fallbackMode === 't2v') {
        response = await submitT2VJob({
          workflowId: 'wan22-t2v',
          prompt: trimmed,
          negativePrompt: negativePrompt.trim(),
          width,
          height,
          steps,
          cfg,
          seed,
          frames,
          fps,
          modelVariant,
          turnstileToken,
        });
      } else if (fallbackMode === 'i2v' && selectedFile) {
        response = await submitI2VJob({
          workflowId: 'wan22-i2v',
          prompt: trimmed,
          negativePrompt: negativePrompt.trim(),
          width,
          height,
          steps,
          cfg,
          seed,
          frames,
          fps,
          modelVariant,
          image: selectedFile,
          turnstileToken,
        });
      } else {
        response = await submitT2IJob({
          workflowId: 'sd15-t2i',
          prompt: trimmed,
          negativePrompt: negativePrompt.trim(),
          width,
          height,
          steps,
          cfg,
          seed,
          turnstileToken,
        });
      }

      onJobCreated(response.job);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to submit generation request.'
      );
    } finally {
      setSubmitting(false);
      if (TURNSTILE_SITE_KEY) {
        setTurnstileResetCounter((n) => n + 1);
      }
    }
  };

  const handleCancel = async () => {
    if (!latestJob || !isJobActive) return;
    setCancelling(true);
    try {
      const response = await cancelJob(latestJob.id);
      onJobCreated(response.job);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Could not cancel generation job.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const primaryOutput = latestJob?.outputs?.[0];
  const resPresets = isVideo ? VIDEO_RES_PRESETS : IMAGE_RES_PRESETS;
  const clipDuration = isVideo ? (frames / fps).toFixed(1) : null;
  const allowedFrames = workflow?.limits.allowedFrames ?? [17, 25, 33, 41, 49];
  const allowedFps = workflow?.limits.allowedFps ?? [8, 12, 16, 24];
  const modelVariants = workflow?.limits.modelVariants ?? [
    { id: 'q4' as const, label: 'Q4_K_M (Faster · Low VRAM)' },
    { id: 'q5' as const, label: 'Q5_K_M (Higher Quality)' },
  ];

  return (
    <div className="space-y-6">
      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Controls Column */}
        <section className="studio-panel space-y-5 p-5 xl:col-span-5">
          {/* Prompt */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
                Prompt
              </label>
              <span className="font-mono text-[11px] text-slate-500">
                {prompt.length} / 2000
              </span>
            </div>
            <textarea
              rows={4}
              maxLength={2000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                isVideo
                  ? 'Gentle ocean waves rolling onto a quiet sunset beach, slow cinematic camera glide, warm golden light...'
                  : 'A cozy cyberpunk cafe at night, rain-slicked neon reflections, cinematic lighting, highly detailed...'
              }
              className="studio-input resize-none"
            />
          </div>

          {/* Negative Prompt */}
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
              Negative Prompt
            </label>
            <textarea
              rows={2}
              maxLength={1500}
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="blurry, distorted, low contrast, artifacts..."
              className="studio-input resize-none"
            />
          </div>

          {/* Image Upload (I2I / I2V) */}
          {requiresImage && (
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
                {isVideo ? 'Starting Frame Image' : 'Reference Image'}
              </label>

              {selectedFile && previewObjectUrl ? (
                <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-canvas/70 p-2.5">
                  <img
                    src={previewObjectUrl}
                    alt="Uploaded reference"
                    className="h-20 w-20 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-100">
                      {selectedFile.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {selectedFile.type} · {formatBytes(selectedFile.size)}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Ready for gateway signature check</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedFile}
                    className="rounded-lg border border-line-subtle p-2 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
                    title="Remove image"
                    aria-label="Remove image"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    handleSelectFile(e.dataTransfer.files?.[0]);
                  }}
                  className={[
                    'flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition',
                    dragActive
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-line-strong bg-canvas/50 hover:border-indigo-400/50 hover:bg-surface-elevated/60',
                  ].join(' ')}
                >
                  <Upload className="h-5 w-5 text-indigo-300" />
                  <span className="mt-2 text-xs font-medium text-slate-200">
                    Click or drag PNG, JPEG, or WebP (max 10 MB)
                  </span>
                  <span className="mt-1 text-[11px] text-slate-500">
                    Verified by MIME type, extension &amp; file signature
                  </span>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleSelectFile(e.target.files?.[0])}
              />
            </div>
          )}

          {/* Generation Settings */}
          <div className="space-y-4 rounded-xl border border-line-subtle bg-canvas/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
                Generation Settings
              </span>
              <span className="truncate font-mono text-[11px] text-cyan-300">
                {workflow?.engineLabel ?? (isVideo ? 'Wan 2.2 5B GGUF' : 'SD 1.5 FP16')}
              </span>
            </div>

            {/* Quantized Model Variant (Video only) */}
            {isVideo && (
              <div>
                <div className="mb-1.5 text-[11px] text-slate-400">Quantization Variant</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {modelVariants.map((variant) => {
                    const active = modelVariant === variant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setModelVariant(variant.id)}
                        className={[
                          'rounded-lg border px-2.5 py-1.5 text-left font-mono text-[11px] transition',
                          active
                            ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100'
                            : 'border-line-subtle bg-surface/70 text-slate-400 hover:border-line-strong hover:text-slate-200',
                        ].join(' ')}
                      >
                        {variant.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Resolution presets */}
            <div>
              <div className="mb-1.5 text-[11px] text-slate-400">
                Resolution {isVideo ? '(6 GB VRAM optimized)' : ''}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {resPresets.map((preset) => {
                  const active = width === preset.width && height === preset.height;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setWidth(preset.width);
                        setHeight(preset.height);
                      }}
                      className={[
                        'rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition',
                        active
                          ? 'border-indigo-400/50 bg-indigo-500/20 text-white'
                          : 'border-line-subtle bg-surface/70 text-slate-400 hover:border-line-strong hover:text-slate-200',
                      ].join(' ')}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Frames & FPS (Video only) */}
            {isVideo && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Frames</span>
                    <span className="font-mono text-cyan-200">~{clipDuration}s</span>
                  </div>
                  <select
                    value={frames}
                    onChange={(e) => setFrames(Number(e.target.value))}
                    className="studio-input py-1.5 font-mono text-xs"
                  >
                    {allowedFrames.map((f) => (
                      <option key={f} value={f}>
                        {f} frames
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="mb-1 text-[11px] text-slate-400">FPS</div>
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                    className="studio-input py-1.5 font-mono text-xs"
                  >
                    {allowedFps.map((rate) => (
                      <option key={rate} value={rate}>
                        {rate} FPS
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Steps & CFG */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Steps</span>
                  <span className="font-mono text-slate-100">{steps}</span>
                </div>
                <input
                  type="range"
                  min={workflow?.limits.minSteps ?? 8}
                  max={workflow?.limits.maxSteps ?? (isVideo ? 24 : 40)}
                  step={1}
                  value={steps}
                  onChange={(e) => setSteps(Number(e.target.value))}
                  className="w-full accent-indigo-400"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">CFG Scale</span>
                  <span className="font-mono text-slate-100">{cfg.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={workflow?.limits.minCfg ?? 1}
                  max={workflow?.limits.maxCfg ?? (isVideo ? 10 : 15)}
                  step={0.5}
                  value={cfg}
                  onChange={(e) => setCfg(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            {/* Denoise (I2I) */}
            {fallbackMode === 'i2i' && (
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Denoise Strength</span>
                  <span className="font-mono text-slate-100">{denoise.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={workflow?.limits.minDenoise ?? 0.1}
                  max={workflow?.limits.maxDenoise ?? 1}
                  step={0.05}
                  value={denoise}
                  onChange={(e) => setDenoise(Number(e.target.value))}
                  className="w-full accent-violet-400"
                />
                <div className="mt-0.5 flex justify-between text-[10px] text-slate-500">
                  <span>Subtle (0.1)</span>
                  <span>Balanced (0.65)</span>
                  <span>Creative (1.0)</span>
                </div>
              </div>
            )}

            {/* Seed */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Seed (-1 for random)</span>
                <button
                  type="button"
                  onClick={() => setSeed(Math.floor(Math.random() * 2147483647))}
                  className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200"
                >
                  <Dices className="h-3.5 w-3.5" />
                  Randomize
                </button>
              </div>
              <input
                type="number"
                min={-1}
                max={2147483647}
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="studio-input py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          {TURNSTILE_SITE_KEY && (
            <TurnstileWidget
              siteKey={TURNSTILE_SITE_KEY}
              resetCounter={turnstileResetCounter}
              onToken={setTurnstileToken}
            />
          )}

          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={submitting || !comfyConnected}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-500 px-4 py-3 text-sm font-semibold text-white shadow-glow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Queueing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {comfyConnected
                      ? isVideo
                        ? 'Generate Video'
                        : 'Generate Image'
                      : 'ComfyUI Offline'}
                  </span>
                </>
              )}
            </button>

            {isJobActive && (
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={cancelling || latestJob?.status === 'cancelling'}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-sm font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Cancel</span>
              </button>
            )}
          </div>
        </section>

        {/* Preview Stage Column */}
        <section className="studio-panel flex min-h-[480px] flex-col p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle pb-3">
            <span className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
              Output Canvas
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              {latestJob
                ? latestJob.status === 'completed'
                  ? latestJob.statusMessage
                  : `${latestJob.status.toUpperCase()} · ${latestJob.progress}%`
                : comfyConnected
                  ? 'Engine ready via gateway'
                  : 'Engine disconnected'}
            </span>
          </div>

          {/* Live Progress Bar */}
          {isJobActive && latestJob && (
            <div className="mt-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="flex items-center gap-2 font-medium text-indigo-100">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />
                  <span>{latestJob.statusMessage}</span>
                </span>
                <span className="font-mono text-indigo-200">
                  {latestJob.status === 'queued' && latestJob.queuePosition
                    ? `Queue #${latestJob.queuePosition}`
                    : `${latestJob.progress}%`}
                </span>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-canvas/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-400 to-cyan-400 transition-all duration-300"
                  style={{
                    width: `${latestJob.status === 'queued' ? 6 : Math.max(4, latestJob.progress)}%`,
                  }}
                />
              </div>
              {isVideo && (
                <p className="mt-2 text-[11px] text-indigo-200/75">
                  Wan 2.2 GGUF offloads layers on 6 GB VRAM — first clip takes longer while loading
                  the model.
                </p>
              )}
            </div>
          )}

          {/* Error / Cancelled Notice */}
          {latestJob && (latestJob.status === 'failed' || latestJob.status === 'cancelled') && (
            <div
              className={[
                'mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs',
                latestJob.status === 'failed'
                  ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-200',
              ].join(' ')}
            >
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {latestJob.status === 'failed' ? 'Generation Failed' : 'Generation Cancelled'}
                </div>
                <div className="mt-0.5 opacity-90">
                  {latestJob.errorMessage ?? latestJob.statusMessage}
                </div>
              </div>
            </div>
          )}

          {/* Main Output Display */}
          <div className="relative mt-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-line-subtle bg-[radial-gradient(circle_at_50%_40%,rgba(99,102,241,0.12),transparent_65%)] p-4 sm:p-6">
            {primaryOutput ? (
              <div className="flex w-full flex-col items-center gap-4">
                <div className="relative max-h-[520px] w-full overflow-hidden rounded-xl border border-line-strong bg-canvas/80 shadow-panel">
                  {primaryOutput.outputType === 'video' ? (
                    <video
                      key={primaryOutput.id}
                      src={resolveAssetUrl(primaryOutput.previewUrl)}
                      controls
                      loop
                      autoPlay
                      muted
                      playsInline
                      className="mx-auto max-h-[520px] w-full object-contain"
                    />
                  ) : (
                    <img
                      src={resolveAssetUrl(primaryOutput.previewUrl)}
                      alt={latestJob.prompt}
                      className="mx-auto max-h-[520px] w-full object-contain"
                    />
                  )}
                </div>

                <div className="flex w-full flex-col gap-3 rounded-xl border border-line-subtle bg-canvas/75 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-200">
                      {latestJob.prompt}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {latestJob.params.width}×{latestJob.params.height} · {latestJob.params.steps}{' '}
                      steps · CFG {latestJob.params.cfg} · Seed {latestJob.params.seed}
                      {latestJob.params.denoise !== undefined
                        ? ` · Denoise ${latestJob.params.denoise}`
                        : ''}
                      {latestJob.params.frames !== undefined
                        ? ` · ${latestJob.params.frames}f @ ${latestJob.params.fps ?? 12}fps`
                        : ''}
                      {latestJob.params.modelVariant
                        ? ` · ${latestJob.params.modelVariant.toUpperCase()}`
                        : ''}
                    </p>
                  </div>
                  <a
                    href={resolveAssetUrl(primaryOutput.downloadUrl)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-3.5 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/30"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{primaryOutput.outputType === 'video' ? 'Download MP4' : 'Download'}</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-line-strong bg-surface-elevated text-indigo-300 shadow-glow">
                  {isVideo ? <Video className="h-7 w-7" /> : <ImageIcon className="h-7 w-7" />}
                </div>
                <h3 className="mt-5 font-display text-lg font-semibold text-white">
                  {isVideo ? 'Ready to Generate Video' : 'Ready to Generate'}
                </h3>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
                  {isVideo
                    ? 'Start with the safe 512×320, 25-frame (~2s), Q4_K_M defaults tuned for your RTX 4050 6 GB VRAM. MP4 playback and downloads stream through the safe gateway proxy.'
                    : 'Enter a prompt, adjust your 6 GB VRAM-friendly settings, and click Generate. Progress streams live over WebSockets.'}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-400">
                  <span className="rounded-full border border-line-subtle bg-canvas/70 px-3 py-1">
                    1 active job max
                  </span>
                  <span className="rounded-full border border-line-subtle bg-canvas/70 px-3 py-1">
                    Allow-listed templates only
                  </span>
                  <span className="rounded-full border border-line-subtle bg-canvas/70 px-3 py-1">
                    {isVideo ? 'HTTP 206 Range streaming' : 'Safe output proxy'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
