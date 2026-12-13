import { invalidateExternalGlslCache, pruneExternalDesigns } from '../designs/lib/external-source';
import { getDesignById } from '../designs/registry';
import { buildDesignSpec } from '../designs/types';
import {
  DEFAULT_SCENE_SPEC,
  ShaderCompileError,
  ViewMode,
  createSharedCompositorRenderer,
  getStyleById,
  mergeAndValidateSpec,
  quantizeStyleTime,
} from '../engine/index';
import { getSelectedArtboard, parseProjectSpec } from '../project/state';
import type { ArtboardItem, ProjectSpec } from '../project/types';
import { createCanvasBeforeRender, renderBoardToPngBlob, resolveDesignForItem } from './exporter';

export interface HeadlessRenderArtboardRequest {
  itemId?: string;
  width: number;
  height: number;
  time: number;
  view?: ViewMode;
  format: 'png' | 'ascii';
}

export interface HeadlessRenderBoardRequest {
  time: number;
  width?: number;
  height?: number;
  maxDim?: number;
}

export interface HeadlessValidationItemError {
  artboardId: string;
  error: string;
  stage?: string;
  diagnostics?: unknown[];
}

export interface PixciirtHeadlessBridge {
  isReady(): boolean;
  loadProject(rawProject: unknown): Promise<{ ok: boolean; artboardIds: string[] }>;
  validateGlsl(code: string, width?: number, height?: number): Promise<{ ok: boolean; error?: string; stage?: string; diagnostics?: unknown[] }>;
  validateProject(rawProject: unknown): Promise<{ ok: boolean; errors: HeadlessValidationItemError[] }>;
  renderArtboardFrame(req: HeadlessRenderArtboardRequest): Promise<
    | { format: 'png'; base64: string; width: number; height: number }
    | { format: 'ascii'; text: string; cols: number; rows: number; width: number; height: number }
  >;
  renderBoardFrame(req: HeadlessRenderBoardRequest): Promise<{ format: 'png'; base64: string; width: number; height: number }>;
}

declare global {
  interface Window {
    __PIXCIIRT_HEADLESS__?: PixciirtHeadlessBridge;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(''));
}

function formatBridgeError(err: unknown) {
  if (err instanceof ShaderCompileError) {
    return { error: err.message, stage: err.stage, diagnostics: err.diagnostics };
  }
  return { error: err instanceof Error ? err.message : String(err) };
}

export function initHeadlessBridge(): void {
  const stageEl = document.getElementById('stage');
  if (stageEl) stageEl.hidden = true;

  const renderer = createSharedCompositorRenderer();
  const mediaCanvas = document.createElement('canvas');
  const mediaCtx = mediaCanvas.getContext('2d');
  const scratchCanvas = document.createElement('canvas');
  const scratchCtx = scratchCanvas.getContext('2d');
  let loadedProject: ProjectSpec | null = null;

  const prepareItem = async (item: ArtboardItem, time: number, viewOverride?: ViewMode) => {
    const design = resolveDesignForItem(item);
    const activeView = viewOverride ?? item.view;
    const spec = buildDesignSpec(design, item.params, {
      viewOverride: activeView,
      mediaCanvas,
      specOverrides: item.overrides,
    });
    const activeStyle = getStyleById(activeView);
    const effectiveTime = activeStyle ? quantizeStyleTime(time, activeStyle, spec.styles[activeStyle.id]) : time;
    await design.prepareForRender?.(effectiveTime, true);

    const onBeforeRender =
      design.kind === 'canvas' && design.renderCanvas
        ? createCanvasBeforeRender(design.renderCanvas, mediaCanvas, mediaCtx, item.params, spec.palette)
        : undefined;
    return { spec, onBeforeRender };
  };

  window.__PIXCIIRT_HEADLESS__ = {
    isReady: () => true,

    async loadProject(rawProject) {
      invalidateExternalGlslCache();
      const parsed = parseProjectSpec(rawProject);
      pruneExternalDesigns(parsed.artboards);
      for (const item of parsed.artboards) await resolveDesignForItem(item).prepareForRender?.(0, true);
      loadedProject = parsed;
      return { ok: true, artboardIds: parsed.artboards.map((a) => a.id) };
    },

    async validateGlsl(code, width = 320, height = 180) {
      try {
        const spec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { source: { type: 'glsl', fragmentShader: code } });
        await renderer.renderCleanPngBlob({ width, height, dpr: 1, spec, time: 0, dt: 0 });
        return { ok: true };
      } catch (err) {
        return { ok: false, ...formatBridgeError(err) };
      }
    },

    async validateProject(rawProject) {
      const parsed = parseProjectSpec(rawProject);
      const errors: HeadlessValidationItemError[] = [];
      for (const item of parsed.artboards) {
        try {
          if (!item.externalSource && !getDesignById(item.designId)) {
            throw new Error(`Unknown designId "${item.designId}"`);
          }
          const { spec, onBeforeRender } = await prepareItem(item, 0);
          if (!scratchCtx) throw new Error('Canvas2D context unavailable in headless bridge');
          renderer.renderToCanvas(scratchCanvas, scratchCtx, { width: 160, height: 160, dpr: 1, spec, time: 0, dt: 0, onBeforeRender });
        } catch (err) {
          errors.push({ artboardId: item.id, ...formatBridgeError(err) });
        }
      }
      return { ok: errors.length === 0, errors };
    },

    async renderArtboardFrame(req) {
      if (!loadedProject) throw new Error('No project loaded in headless bridge');
      const item = req.itemId ? loadedProject.artboards.find((a) => a.id === req.itemId) : getSelectedArtboard(loadedProject);
      if (!item) throw new Error(`Artboard "${req.itemId}" not found in project`);

      const { spec, onBeforeRender } = await prepareItem(item, req.time, req.view);
      const job = { width: req.width, height: req.height, dpr: 1, spec, time: req.time, dt: 0, onBeforeRender };
      if (req.format === 'ascii') {
        return { format: 'ascii', ...renderer.captureCleanAsciiText(job), width: req.width, height: req.height };
      }
      const blob = await renderer.renderCleanPngBlob(job);
      return { format: 'png', base64: await blobToBase64(blob), width: req.width, height: req.height };
    },

    async renderBoardFrame(req) {
      if (!loadedProject) throw new Error('No project loaded in headless bridge');
      const { blob, width, height } = await renderBoardToPngBlob(
        renderer, loadedProject, req.time, (item) => prepareItem(item, req.time),
        { width: req.width, height: req.height, maxDim: req.maxDim }
      );
      return { format: 'png', base64: await blobToBase64(blob), width, height };
    },
  };
}
