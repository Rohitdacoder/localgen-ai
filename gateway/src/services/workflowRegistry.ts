import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ApprovedWorkflowId,
  JobParameters,
  VideoModelVariant,
  WorkflowMetadata,
} from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKFLOWS_DIR = path.resolve(__dirname, '../../workflows');

// Strict allow-list mapping variant keys -> installed GGUF filenames (never client-supplied)
const WAN_GGUF_MODELS: Record<VideoModelVariant, string> = Object.freeze({
  q4: 'Wan2.2-TI2V-5B-Q4_K_M.gguf',
  q5: 'Wan2.2-TI2V-5B-Q5_K_M.gguf',
});

const APPROVED_WORKFLOWS: readonly WorkflowMetadata[] = Object.freeze([
  {
    id: 'sd15-t2i',
    name: 'SD 1.5 Text-to-Image',
    mode: 't2i',
    description: 'Fast, VRAM-friendly image synthesis tuned for 6 GB GPUs.',
    engineLabel: 'Stable Diffusion 1.5 FP16',
    phase: 2,
    enabled: true,
    requiresInputImage: false,
    outputType: 'image',
    defaults: {
      width: 512,
      height: 512,
      steps: 24,
      cfg: 7,
    },
    limits: {
      minWidth: 256,
      maxWidth: 768,
      minHeight: 256,
      maxHeight: 768,
      dimensionMultiple: 8,
      minSteps: 8,
      maxSteps: 40,
      minCfg: 1,
      maxCfg: 15,
    },
  },
  {
    id: 'sd15-i2i',
    name: 'SD 1.5 Image-to-Image',
    mode: 'i2i',
    description: 'Restyle and refine uploaded reference images with controlled denoise.',
    engineLabel: 'Stable Diffusion 1.5 FP16',
    phase: 2,
    enabled: true,
    requiresInputImage: true,
    outputType: 'image',
    defaults: {
      width: 512,
      height: 512,
      steps: 24,
      cfg: 7,
      denoise: 0.65,
    },
    limits: {
      minWidth: 256,
      maxWidth: 768,
      minHeight: 256,
      maxHeight: 768,
      dimensionMultiple: 8,
      minSteps: 8,
      maxSteps: 40,
      minCfg: 1,
      maxCfg: 15,
      minDenoise: 0.1,
      maxDenoise: 1,
    },
  },
  {
    id: 'wan22-t2v',
    name: 'Wan 2.2 Text-to-Video',
    mode: 't2v',
    description: 'Short quantized H.264 MP4 video clips generated locally from text prompts.',
    engineLabel: 'Wan 2.2 5B GGUF (Q4/Q5)',
    phase: 3,
    enabled: true,
    requiresInputImage: false,
    outputType: 'video',
    defaults: {
      width: 512,
      height: 320,
      steps: 14,
      cfg: 5,
      frames: 25,
      fps: 12,
      modelVariant: 'q4',
    },
    limits: {
      minWidth: 320,
      maxWidth: 640,
      minHeight: 256,
      maxHeight: 512,
      dimensionMultiple: 32,
      minSteps: 8,
      maxSteps: 24,
      minCfg: 1,
      maxCfg: 10,
      minFrames: 17,
      maxFrames: 49,
      allowedFrames: [17, 25, 33, 41, 49],
      allowedFps: [8, 12, 16, 24],
      modelVariants: [
        { id: 'q4', label: 'Q4_K_M (Faster · Low VRAM)' },
        { id: 'q5', label: 'Q5_K_M (Higher Quality)' },
      ],
    },
  },
  {
    id: 'wan22-i2v',
    name: 'Wan 2.2 Image-to-Video',
    mode: 'i2v',
    description: 'Animate a source frame into smooth H.264 MP4 motion using quantized Wan 2.2.',
    engineLabel: 'Wan 2.2 5B GGUF (Q4/Q5)',
    phase: 3,
    enabled: true,
    requiresInputImage: true,
    outputType: 'video',
    defaults: {
      width: 512,
      height: 320,
      steps: 14,
      cfg: 5,
      frames: 25,
      fps: 12,
      modelVariant: 'q4',
    },
    limits: {
      minWidth: 320,
      maxWidth: 640,
      minHeight: 256,
      maxHeight: 512,
      dimensionMultiple: 32,
      minSteps: 8,
      maxSteps: 24,
      minCfg: 1,
      maxCfg: 10,
      minFrames: 17,
      maxFrames: 49,
      allowedFrames: [17, 25, 33, 41, 49],
      allowedFps: [8, 12, 16, 24],
      modelVariants: [
        { id: 'q4', label: 'Q4_K_M (Faster · Low VRAM)' },
        { id: 'q5', label: 'Q5_K_M (Higher Quality)' },
      ],
    },
  },
]);

const WORKFLOW_MAP = new Map<string, WorkflowMetadata>(
  APPROVED_WORKFLOWS.map((workflow) => [workflow.id, workflow])
);

const TEMPLATE_FILES: Record<ApprovedWorkflowId, string> = Object.freeze({
  'sd15-t2i': 'sd15-t2i.json',
  'sd15-i2i': 'sd15-i2i.json',
  'wan22-t2v': 'wan22-t2v.json',
  'wan22-i2v': 'wan22-i2v.json',
});

type ComfyPromptGraph = Record<
  string,
  {
    class_type: string;
    inputs: Record<string, unknown>;
  }
>;

const templateCache = new Map<string, ComfyPromptGraph>();

export function listApprovedWorkflows(): readonly WorkflowMetadata[] {
  return APPROVED_WORKFLOWS;
}

export function getApprovedWorkflow(id: string): WorkflowMetadata | undefined {
  return WORKFLOW_MAP.get(id);
}

export function isApprovedWorkflowId(id: string): boolean {
  return WORKFLOW_MAP.has(id);
}

async function loadTemplate(workflowId: ApprovedWorkflowId): Promise<ComfyPromptGraph> {
  const cached = templateCache.get(workflowId);
  if (cached) {
    return structuredClone(cached);
  }

  const filename = TEMPLATE_FILES[workflowId];
  const fullPath = path.join(WORKFLOWS_DIR, filename);
  const raw = await fs.readFile(fullPath, 'utf8');
  const parsed = JSON.parse(raw) as ComfyPromptGraph;
  templateCache.set(workflowId, parsed);
  return structuredClone(parsed);
}

/**
 * Builds an approved ComfyUI API prompt graph by deep-cloning a server-side
 * template and patching strictly validated scalar parameters only.
 */
export async function buildApprovedPromptGraph(input: {
  workflowId: ApprovedWorkflowId;
  prompt: string;
  negativePrompt: string;
  params: JobParameters;
  uploadedImageName?: string;
}): Promise<ComfyPromptGraph> {
  const graph = await loadTemplate(input.workflowId);

  if (input.workflowId === 'sd15-t2i') {
    const posNode = graph['2'];
    const negNode = graph['3'];
    const latentNode = graph['4'];
    const samplerNode = graph['5'];
    if (!posNode || !negNode || !latentNode || !samplerNode) {
      throw new Error('Approved T2I template is missing required nodes.');
    }

    posNode.inputs.text = input.prompt;
    negNode.inputs.text = input.negativePrompt;
    latentNode.inputs.width = input.params.width;
    latentNode.inputs.height = input.params.height;
    latentNode.inputs.batch_size = 1;
    samplerNode.inputs.seed = input.params.seed;
    samplerNode.inputs.steps = input.params.steps;
    samplerNode.inputs.cfg = input.params.cfg;
    samplerNode.inputs.denoise = 1;
    return graph;
  }

  if (input.workflowId === 'sd15-i2i') {
    if (!input.uploadedImageName) {
      throw new Error('Uploaded reference image name is required for Image-to-Image.');
    }
    const posNode = graph['2'];
    const negNode = graph['3'];
    const loadImageNode = graph['4'];
    const scaleNode = graph['5'];
    const samplerNode = graph['7'];
    if (!posNode || !negNode || !loadImageNode || !scaleNode || !samplerNode) {
      throw new Error('Approved I2I template is missing required nodes.');
    }

    posNode.inputs.text = input.prompt;
    negNode.inputs.text = input.negativePrompt;
    loadImageNode.inputs.image = input.uploadedImageName;
    scaleNode.inputs.width = input.params.width;
    scaleNode.inputs.height = input.params.height;
    samplerNode.inputs.seed = input.params.seed;
    samplerNode.inputs.steps = input.params.steps;
    samplerNode.inputs.cfg = input.params.cfg;
    samplerNode.inputs.denoise = input.params.denoise ?? 0.65;
    return graph;
  }

  // Wan 2.2 T2V / I2V
  const unetNode = graph['1'];
  const posNode = graph['5'];
  const negNode = graph['6'];
  const latentNode = graph['7'];
  const samplerNode = graph['8'];
  const combineNode = graph['10'];
  if (!unetNode || !posNode || !negNode || !latentNode || !samplerNode || !combineNode) {
    throw new Error('Approved Wan 2.2 template is missing required nodes.');
  }

  const variant: VideoModelVariant = input.params.modelVariant === 'q5' ? 'q5' : 'q4';
  unetNode.inputs.unet_name = WAN_GGUF_MODELS[variant];
  posNode.inputs.text = input.prompt;
  negNode.inputs.text = input.negativePrompt;

  latentNode.inputs.width = input.params.width;
  latentNode.inputs.height = input.params.height;
  latentNode.inputs.length = input.params.frames ?? 25;
  latentNode.inputs.batch_size = 1;

  samplerNode.inputs.seed = input.params.seed;
  samplerNode.inputs.steps = input.params.steps;
  samplerNode.inputs.cfg = input.params.cfg;

  combineNode.inputs.frame_rate = input.params.fps ?? 12;

  if (input.workflowId === 'wan22-i2v') {
    if (!input.uploadedImageName) {
      throw new Error('Uploaded reference image name is required for Image-to-Video.');
    }
    const loadImageNode = graph['11'];
    const scaleNode = graph['12'];
    if (!loadImageNode || !scaleNode) {
      throw new Error('Approved Wan 2.2 I2V template is missing image nodes.');
    }
    loadImageNode.inputs.image = input.uploadedImageName;
    scaleNode.inputs.width = input.params.width;
    scaleNode.inputs.height = input.params.height;
  }

  return graph;
}
