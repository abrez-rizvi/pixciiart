import {
  AmalgamationPipeline,
  BeforeRenderInfo,
  ExternalPointerState,
  ExternalRipple,
} from './pipeline';
import {
  DEFAULT_SCENE_SPEC,
  EngineMetrics,
  PinnedCell,
  SceneSpec,
  cloneSceneSpec,
  validatePinnedCells,
} from './types';

export interface ArtboardPointerState extends ExternalPointerState {
  ripples: ExternalRipple[];
  lastMoveDist: number;
  nextRippleIdx: number;
}

const INACTIVE_POINTER: ExternalPointerState = {
  u: 0.5,
  v: 0.5,
  active: false,
  down: false,
  velU: 0,
  velV: 0,
  ripples: [],
};

export function createArtboardPointerState(): ArtboardPointerState {
  return {
    u: 0.5,
    v: 0.5,
    active: false,
    down: false,
    velU: 0,
    velV: 0,
    ripples: [
      { u: 0, v: 0, age: 0, strength: 0 },
      { u: 0, v: 0, age: 0, strength: 0 },
      { u: 0, v: 0, age: 0, strength: 0 },
      { u: 0, v: 0, age: 0, strength: 0 },
    ],
    lastMoveDist: 0,
    nextRippleIdx: 0,
  };
}

function spawnPointerRipple(state: ArtboardPointerState, u: number, v: number, strength: number): void {
  const slot = state.ripples[state.nextRippleIdx];
  slot.u = u;
  slot.v = v;
  slot.age = 0;
  slot.strength = strength;
  state.nextRippleIdx = (state.nextRippleIdx + 1) % state.ripples.length;
}

export function updateArtboardPointerMove(state: ArtboardPointerState, uRaw: number, vRaw: number): void {
  const u = Math.max(0, Math.min(1, uRaw));
  const v = Math.max(0, Math.min(1, vRaw));
  const du = u - state.u;
  const dv = v - state.v;
  state.velU = Math.max(-2, Math.min(2, du * 24));
  state.velV = Math.max(-2, Math.min(2, dv * 24));
  state.u = u;
  state.v = v;
  state.active = true;

  state.lastMoveDist += Math.hypot(du, dv);
  if (state.lastMoveDist > 0.14) {
    state.lastMoveDist = 0;
    spawnPointerRipple(state, u, v, 0.42);
  }
}

export function triggerArtboardPointerDown(state: ArtboardPointerState, uRaw: number, vRaw: number): void {
  updateArtboardPointerMove(state, uRaw, vRaw);
  state.down = true;
  spawnPointerRipple(state, state.u, state.v, 0.95);
}

export function releaseArtboardPointer(state: ArtboardPointerState): void {
  state.down = false;
}

export function leaveArtboardPointer(state: ArtboardPointerState): void {
  state.active = false;
  state.down = false;
}

export function decayArtboardPointerState(state: ArtboardPointerState, dtSeconds: number): void {
  if (dtSeconds <= 0) return;
  const dt = Math.min(0.1, dtSeconds);
  const decay = Math.exp(-dt * 8.0);
  state.velU *= decay;
  state.velV *= decay;
  for (const r of state.ripples) {
    if (r.strength > 0.001) {
      r.age += dt;
      r.strength *= Math.exp(-dt * 2.1);
      if (r.strength < 0.002) {
        r.strength = 0;
      }
    }
  }
}

const DPR_TIERS = [0.5, 0.75, 1.0, 1.5] as const;

/**
 * Quantizes zoom * deviceDpr into discrete cache-friendly DPR tiers so smooth
 * zoom gestures never thrash the shared FBO cache.
 */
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
  renderToCanvas(
    targetCanvas: HTMLCanvasElement,
    targetCtx: CanvasRenderingContext2D,
    job: SharedRenderJob
  ): EngineMetrics;
  renderCleanPngBlob(job: Omit<SharedRenderJob, 'pointer' | 'pinnedCells'>): Promise<Blob>;
  captureCleanAsciiText(job: Omit<SharedRenderJob, 'pointer' | 'pinnedCells'>): {
    text: string;
    cols: number;
    rows: number;
  };
  getStats(): {
    webglContexts: 1;
    fboSets: number;
    glslPrograms: number;
    fontAtlases: number;
  };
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

  const runJob = (
    job: SharedRenderJob,
    forceClean: boolean
  ): { metrics: EngineMetrics; w: number; h: number } => {
    const dpr = Math.max(0.5, job.dpr ?? 1);
    pipeline.setFixedSize(job.width, job.height, dpr);
    pipeline.updateSpec(job.spec);
    pipeline.setPointerState(forceClean || !job.pointer ? INACTIVE_POINTER : job.pointer);
    pipeline.setPinnedCells(
      forceClean || !job.pinnedCells || job.pinnedCells.length === 0
        ? []
        : validatePinnedCells(job.pinnedCells)
    );
    pipeline.setBeforeRender(job.onBeforeRender);
    try {
      pipeline.renderAt(job.time, job.dt, job.frameMs);
    } finally {
      pipeline.setBeforeRender(undefined);
    }
    return {
      metrics: pipeline.getMetrics(),
      w: webglCanvas.width,
      h: webglCanvas.height,
    };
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
      return new Promise<Blob>((resolve, reject) => {
        webglCanvas.toBlob((out) => {
          if (!out || out.size === 0) {
            reject(new Error('PNG export produced an empty image buffer'));
            return;
          }
          resolve(out);
        }, 'image/png');
      });
    },

    captureCleanAsciiText(job) {
      const { metrics } = runJob({ ...job, dpr: job.dpr ?? 1 }, true);
      const text = pipeline.captureAsciiText();
      return { text, cols: metrics.cols, rows: metrics.rows };
    },

    getStats() {
      return {
        webglContexts: 1,
        ...pipeline.getCacheStats(),
      };
    },

    destroy() {
      pipeline.destroy();
    },
  };
}
