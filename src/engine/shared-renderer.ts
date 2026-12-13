import {
  AmalgamationPipeline,
  BeforeRenderInfo,
  ExternalPointerState,
} from './pipeline';
import {
  DEFAULT_SCENE_SPEC,
  EngineMetrics,
  NormalizedPinnedCell,
  PinnedCell,
  SceneSpec,
  cloneSceneSpec,
  validatePinnedCells,
} from './types';

export type { ArtboardPointerState } from './pipeline';
export {
  createArtboardPointerState,
  decayArtboardPointerState,
  leaveArtboardPointer,
  releaseArtboardPointer,
  triggerArtboardPointerDown,
  updateArtboardPointerMove,
} from './pipeline';

const INACTIVE_POINTER: ExternalPointerState = {
  u: 0.5, v: 0.5, active: false, down: false, velU: 0, velV: 0, ripples: [],
};

const DPR_TIERS = [0.5, 0.75, 1.0, 1.5] as const;

export function quantizeRenderDpr(zoom: number, deviceDpr: number): number {
  const cap = Math.min(1.5, Math.max(1.0, Number.isFinite(deviceDpr) ? deviceDpr : 1.0));
  const raw = Math.max(0.5, Math.min(cap, zoom * cap));
  let best: number = DPR_TIERS[0];
  let bestDist = Infinity;
  for (const tier of DPR_TIERS) {
    if (tier > cap + 0.01) continue;
    const dist = Math.abs(raw - tier);
    if (dist < bestDist) {
      bestDist = dist;
      best = tier;
    }
  }
  return best;
}

export function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  emptyMessage = 'PNG export produced an empty image buffer'
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (!out || out.size === 0) reject(new Error(emptyMessage));
      else resolve(out);
    }, 'image/png');
  });
}

export interface SharedRenderJob {
  width: number;
  height: number;
  dpr?: number;
  spec: SceneSpec;
  time: number;
  dt: number;
  frameMs?: number;
  pointer?: ExternalPointerState;
  pinnedCells?: PinnedCell[];
  onBeforeRender?: (info: BeforeRenderInfo) => void;
}

export interface SharedCompositorRenderer {
  renderToCanvas(targetCanvas: HTMLCanvasElement, targetCtx: CanvasRenderingContext2D, job: SharedRenderJob): EngineMetrics;
  renderCleanPngBlob(job: Omit<SharedRenderJob, 'pointer' | 'pinnedCells'>): Promise<Blob>;
  captureCleanAsciiText(job: Omit<SharedRenderJob, 'pointer' | 'pinnedCells'>): { text: string; cols: number; rows: number };
  getStats(): { webglContexts: 1; fboSets: number; glslPrograms: number; fontAtlases: number };
  destroy(): void;
}

export function createSharedCompositorRenderer(): SharedCompositorRenderer {
  const webglCanvas = document.createElement('canvas');
  const pipeline = new AmalgamationPipeline(webglCanvas, cloneSceneSpec(DEFAULT_SCENE_SPEC), {
    fixedSize: { width: 640, height: 360, dpr: 1 },
    preserveDrawingBuffer: true,
    releaseContextOnDestroy: true,
    attachPointerListeners: false,
  });

  let lastPinnedInput: PinnedCell[] | undefined;
  let lastPinnedNormalized: NormalizedPinnedCell[] = [];

  const runJob = (job: SharedRenderJob, forceClean: boolean): { metrics: EngineMetrics; w: number; h: number } => {
    pipeline.setFixedSize(job.width, job.height, Math.max(0.5, job.dpr ?? 1));
    pipeline.updateSpec(job.spec);
    pipeline.setPointerState(forceClean || !job.pointer ? INACTIVE_POINTER : job.pointer);

    if (forceClean || !job.pinnedCells || job.pinnedCells.length === 0) {
      pipeline.setPinnedCells([]);
    } else {
      if (job.pinnedCells !== lastPinnedInput) {
        lastPinnedNormalized = validatePinnedCells(job.pinnedCells);
        lastPinnedInput = job.pinnedCells;
      }
      pipeline.setPinnedCells(lastPinnedNormalized);
    }

    pipeline.setBeforeRender(job.onBeforeRender);
    try {
      pipeline.renderAt(job.time, job.dt, job.frameMs);
    } finally {
      pipeline.setBeforeRender(undefined);
    }
    return { metrics: pipeline.getMetrics(), w: webglCanvas.width, h: webglCanvas.height };
  };

  return {
    renderToCanvas(targetCanvas, targetCtx, job) {
      const { metrics, w, h } = runJob(job, false);
      if (targetCanvas.width !== w || targetCanvas.height !== h) {
        targetCanvas.width = w;
        targetCanvas.height = h;
      }
      targetCtx.drawImage(webglCanvas, 0, 0);
      return metrics;
    },

    async renderCleanPngBlob(job) {
      runJob({ ...job, dpr: job.dpr ?? 1 }, true);
      return canvasToPngBlob(webglCanvas);
    },

    captureCleanAsciiText(job) {
      const { metrics } = runJob({ ...job, dpr: job.dpr ?? 1 }, true);
      return { text: pipeline.captureAsciiText(), cols: metrics.cols, rows: metrics.rows };
    },

    getStats() {
      return { webglContexts: 1, ...pipeline.getCacheStats() };
    },

    destroy() {
      pipeline.destroy();
    },
  };
}
