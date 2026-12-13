import { AmalgamationPipeline, PipelineOptions } from './pipeline';
export type { BeforeRenderInfo } from './pipeline';
import {
  DEFAULT_SCENE_SPEC,
  EngineMetrics,
  PartialSceneSpec,
  PinnedCell,
  SceneSpec,
  SourceShorthand,
  SpecValidationError,
  ViewMode,
  cloneSceneSpec,
  mergeAndValidateSpec,
  normalizeSourceInput,
  validatePinnedCells,
  validateViewMode,
} from './types';

export type EngineOptions = PipelineOptions;

export interface AmalgamationEngine {
  start(): void;
  stop(): void;
  step(dt: number): void;
  destroy(): void;
  update(partialSpec: PartialSceneSpec): void;
  setSource(source: SourceShorthand): void;
  setView(view: ViewMode): void;
  setCells(cells: PinnedCell[]): void;
  getMetrics(): EngineMetrics;
  getSpec(): SceneSpec;
  getTime(): number;
  captureAsciiText(): string;
  screenToCell(x: number, y: number): { col: number; row: number };
  cellToScreen(col: number, row: number): { x: number; y: number };
}

export function createAmalgamationEngine(
  canvas: HTMLCanvasElement,
  initialSpec?: PartialSceneSpec,
  options?: EngineOptions
): AmalgamationEngine {
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new SpecValidationError([
      {
        path: 'canvas',
        message: 'createAmalgamationEngine expects an HTMLCanvasElement',
        expected: 'HTMLCanvasElement',
        received: canvas,
      },
    ]);
  }

  let activeSpec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, initialSpec);
  const pipeline = new AmalgamationPipeline(canvas, activeSpec, options);

  let rafId: number | null = null;
  let lastTimestamp: number | null = null;
  let running = false;
  let destroyed = false;

  const resizeObserver =
    !options?.fixedSize && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (destroyed) return;
          if (pipeline.resizeIfNeeded() && !running) {
            pipeline.step(0);
          }
        })
      : null;
  resizeObserver?.observe(canvas);

  const tick = (now: number) => {
    if (!running || destroyed) return;
    const dt = lastTimestamp === null ? 1 / 60 : Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
    const frameMs = lastTimestamp === null ? 16.67 : Math.max(0.1, now - lastTimestamp);
    lastTimestamp = now;
    pipeline.step(dt, frameMs);
    rafId = window.requestAnimationFrame(tick);
  };

  const applySpec = (nextSpec: SceneSpec) => {
    pipeline.updateSpec(nextSpec);
    activeSpec = nextSpec;
    if (!running) {
      pipeline.step(0);
    }
  };

  // Render an initial frame immediately so zero-config boot shows live content right away
  pipeline.step(0);

  return {
    start() {
      if (destroyed || running) return;
      running = true;
      lastTimestamp = null;
      rafId = window.requestAnimationFrame(tick);
    },

    stop() {
      running = false;
      lastTimestamp = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    },

    step(dt: number) {
      if (destroyed) {
        throw new Error('AmalgamationEngine has been destroyed');
      }
      if (typeof dt !== 'number' || !Number.isFinite(dt) || dt < 0) {
        throw new SpecValidationError([
          {
            path: 'dt',
            message: 'step(dt) expects a finite non-negative number in seconds',
            expected: 'number >= 0',
            received: dt,
          },
        ]);
      }
      pipeline.step(dt);
    },

    destroy() {
      if (destroyed) return;
      this.stop();
      destroyed = true;
      resizeObserver?.disconnect();
      pipeline.destroy();
    },

    update(partialSpec: PartialSceneSpec) {
      applySpec(mergeAndValidateSpec(activeSpec, partialSpec));
    },

    setSource(source: SourceShorthand) {
      applySpec({ ...cloneSceneSpec(activeSpec), source: normalizeSourceInput(source) });
    },

    setView(view: ViewMode) {
      applySpec({ ...cloneSceneSpec(activeSpec), view: validateViewMode(view) });
    },

    setCells(cells: PinnedCell[]) {
      const normalized = validatePinnedCells(cells);
      pipeline.setPinnedCells(normalized);
      if (!running) {
        pipeline.step(0);
      }
    },

    getMetrics() {
      return pipeline.getMetrics();
    },

    getSpec() {
      return cloneSceneSpec(activeSpec);
    },

    getTime() {
      return pipeline.getTime();
    },

    captureAsciiText() {
      return pipeline.captureAsciiText();
    },

    screenToCell(x: number, y: number) {
      return pipeline.screenToCell(x, y);
    },

    cellToScreen(col: number, row: number) {
      return pipeline.cellToScreen(col, row);
    },
  };
}

export * from './types';
export type { PluggableStyleId } from '../styles/definitions';
export {
  getAllStyles,
  getDefaultStyleParams,
  getDefaultStyleParamsMap,
  getStyleById,
  isPluggableStyle,
  quantizeStyleTime,
} from '../styles/definitions';
export type { StyleDefinition, StyleParamDef } from '../styles/types';
export type { AsciiTextOptions } from './ascii-export';
export { rgbaBufferToAsciiText } from './ascii-export';
export type {
  ArtboardPointerState,
  SharedCompositorRenderer,
  SharedRenderJob,
} from './shared-renderer';
export {
  createArtboardPointerState,
  createSharedCompositorRenderer,
  decayArtboardPointerState,
  leaveArtboardPointer,
  quantizeRenderDpr,
  releaseArtboardPointer,
  triggerArtboardPointerDown,
  updateArtboardPointerMove,
} from './shared-renderer';
export type { GridMetrics } from './font-atlas';
export {
  ATLAS_COLS,
  ATLAS_ROWS,
  charToAtlasIndex,
  computeGridMetrics,
  encodeRampIndices,
  warpBarrelUv,
  unwarpBarrelUv,
  screenToCellCoords,
  cellToScreenCoords,
} from './font-atlas';
