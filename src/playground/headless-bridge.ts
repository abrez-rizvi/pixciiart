import { getDefaultDesign, getDesignById } from '../designs/registry';
import {
  getExternalDesignForItem,
  invalidateExternalGlslCache,
} from '../designs/lib/external-source';
import { DesignDefinition, buildDesignSpec } from '../designs/types';
import {
  DEFAULT_SCENE_SPEC,
  SceneSpec,
  ShaderCompileError,
  ViewMode,
  createSharedCompositorRenderer,
  getStyleById,
  mergeAndValidateSpec,
  quantizeStyleTime,
} from '../engine/index';
import { getProjectBounds, getSelectedArtboard, parseProjectSpec } from '../project/state';
import type { ArtboardItem, ProjectSpec } from '../project/types';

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
  validateGlsl(
    code: string,
    width?: number,
    height?: number
  ): Promise<{
    ok: boolean;
    error?: string;
    stage?: string;
    diagnostics?: unknown[];
  }>;
  validateProject(rawProject: unknown): Promise<{
    ok: boolean;
    errors: HeadlessValidationItemError[];
  }>;
  renderArtboardFrame(req: HeadlessRenderArtboardRequest): Promise<
    | { format: 'png'; base64: string; width: number; height: number }
    | { format: 'ascii'; text: string; cols: number; rows: number; width: number; height: number }
  >;
  renderBoardFrame(
    req: HeadlessRenderBoardRequest
  ): Promise<{ format: 'png'; base64: string; width: number; height: number }>;
}

declare global {
  interface Window {
    __PIXCIIRT_HEADLESS__?: PixciirtHeadlessBridge;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

function formatBridgeError(err: unknown): {
  error: string;
  stage?: string;
  diagnostics?: unknown[];
} {
  if (err instanceof ShaderCompileError) {
    return {
      error: err.message,
      stage: err.stage,
      diagnostics: err.diagnostics,
    };
  }
  return {
    error: err instanceof Error ? err.message : String(err),
  };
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

  const resolveDesign = (item: ArtboardItem): DesignDefinition => {
    if (item.externalSource) {
      return getExternalDesignForItem(item) ?? getDefaultDesign();
    }
    return getDesignById(item.designId) ?? getDefaultDesign();
  };

  const prepareItem = async (
    item: ArtboardItem,
    time: number,
    viewOverride?: ViewMode
  ): Promise<{
    design: DesignDefinition;
    spec: SceneSpec;
    onBeforeRender?: (info: {
      time: number;
      dt: number;
      width: number;
      height: number;
      pointer: readonly [number, number, number, number];
    }) => void;
  }> => {
    const design = resolveDesign(item);
    const activeView = viewOverride ?? item.view;
    const spec = buildDesignSpec(design, item.params, {
      viewOverride: activeView,
      mediaCanvas,
      specOverrides: item.overrides,
    });
    const activeStyle = getStyleById(activeView);
    const effectiveTime = activeStyle
      ? quantizeStyleTime(time, activeStyle, spec.styles[activeStyle.id])
      : time;
    await design.prepareForRender?.(effectiveTime, true);

    const onBeforeRender =
      design.kind === 'canvas' && design.renderCanvas
        ? (info: {
            time: number;
            dt: number;
            width: number;
            height: number;
            pointer: readonly [number, number, number, number];
          }) => {
            if (!mediaCtx) return;
            if (mediaCanvas.width !== info.width || mediaCanvas.height !== info.height) {
              mediaCanvas.width = info.width;
              mediaCanvas.height = info.height;
            }
            design.renderCanvas!({
              ctx: mediaCtx,
              width: info.width,
              height: info.height,
              time: info.time,
              dt: info.dt,
              pointer: info.pointer,
              params: item.params,
              palette: spec.palette,
            });
          }
        : undefined;

    return { design, spec, onBeforeRender };
  };

  const bridge: PixciirtHeadlessBridge = {
    isReady() {
      return true;
    },

    async loadProject(rawProject) {
      invalidateExternalGlslCache();
      const parsed = parseProjectSpec(rawProject);
      for (const item of parsed.artboards) {
        const design = resolveDesign(item);
        await design.prepareForRender?.(0, true);
      }
      loadedProject = parsed;
      return {
        ok: true,
        artboardIds: parsed.artboards.map((a) => a.id),
      };
    },

    async validateGlsl(code, width = 320, height = 180) {
      try {
        const spec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
          source: {
            type: 'glsl',
            fragmentShader: code,
          },
        });
        await renderer.renderCleanPngBlob({
          width,
          height,
          dpr: 1,
          spec,
          time: 0,
          dt: 0,
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          ...formatBridgeError(err),
        };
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
          if (!scratchCtx) {
            throw new Error('Canvas2D context unavailable in headless bridge');
          }
          renderer.renderToCanvas(scratchCanvas, scratchCtx, {
            width: 160,
            height: 160,
            dpr: 1,
            spec,
            time: 0,
            dt: 0,
            onBeforeRender,
          });
        } catch (err) {
          errors.push({
            artboardId: item.id,
            ...formatBridgeError(err),
          });
        }
      }

      return { ok: errors.length === 0, errors };
    },

    async renderArtboardFrame(req) {
      if (!loadedProject) {
        throw new Error('No project loaded in headless bridge');
      }
      const item = req.itemId
        ? loadedProject.artboards.find((a) => a.id === req.itemId)
        : getSelectedArtboard(loadedProject);
      if (!item) {
        throw new Error(`Artboard "${req.itemId}" not found in project`);
      }

      const { spec, onBeforeRender } = await prepareItem(item, req.time, req.view);
      if (req.format === 'ascii') {
        const { text, cols, rows } = renderer.captureCleanAsciiText({
          width: req.width,
          height: req.height,
          dpr: 1,
          spec,
          time: req.time,
          dt: 0,
          onBeforeRender,
        });
        return {
          format: 'ascii',
          text,
          cols,
          rows,
          width: req.width,
          height: req.height,
        };
      }

      const blob = await renderer.renderCleanPngBlob({
        width: req.width,
        height: req.height,
        dpr: 1,
        spec,
        time: req.time,
        dt: 0,
        onBeforeRender,
      });
      const base64 = await blobToBase64(blob);
      return {
        format: 'png',
        base64,
        width: req.width,
        height: req.height,
      };
    },

    async renderBoardFrame(req) {
      if (!loadedProject) {
        throw new Error('No project loaded in headless bridge');
      }
      const bounds = getProjectBounds(loadedProject);
      const pad = 24;
      const worldW = bounds.width + pad * 2;
      const worldH = bounds.height + pad * 2;

      let outW: number;
      let outH: number;
      let scale: number;
      let offsetX = 0;
      let offsetY = 0;

      if (req.width && req.height) {
        outW = Math.round(req.width);
        outH = Math.round(req.height);
        scale = Math.min(outW / worldW, outH / worldH);
        offsetX = (outW - worldW * scale) * 0.5;
        offsetY = (outH - worldH * scale) * 0.5;
      } else {
        const maxDim = req.maxDim ?? 3840;
        scale = Math.min(1, maxDim / Math.max(worldW, worldH));
        outW = Math.max(160, Math.round(worldW * scale));
        outH = Math.max(160, Math.round(worldH * scale));
      }

      const boardCanvas = document.createElement('canvas');
      boardCanvas.width = outW;
      boardCanvas.height = outH;
      const boardCtx = boardCanvas.getContext('2d');
      if (!boardCtx || !scratchCtx) {
        throw new Error('Canvas2D context unavailable for board export');
      }

      boardCtx.fillStyle = '#050a11';
      boardCtx.fillRect(0, 0, outW, outH);

      const ordered = [...loadedProject.artboards].sort((a, b) => a.zIndex - b.zIndex);
      for (const item of ordered) {
        const destW = Math.max(32, Math.round(item.width * scale));
        const destH = Math.max(32, Math.round(item.height * scale));
        const destX = Math.round(offsetX + (item.x - item.width * 0.5 - (bounds.left - pad)) * scale);
        const destY = Math.round(offsetY + (item.y - item.height * 0.5 - (bounds.top - pad)) * scale);

        const { spec, onBeforeRender } = await prepareItem(item, req.time);
        renderer.renderToCanvas(scratchCanvas, scratchCtx, {
          width: destW,
          height: destH,
          dpr: 1,
          spec,
          time: req.time,
          dt: 0,
          onBeforeRender,
        });
        boardCtx.drawImage(scratchCanvas, destX, destY, destW, destH);
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        boardCanvas.toBlob((out) => {
          if (!out || out.size === 0) {
            reject(new Error('Board PNG render produced empty buffer'));
            return;
          }
          resolve(out);
        }, 'image/png');
      });

      return {
        format: 'png',
        base64: await blobToBase64(blob),
        width: outW,
        height: outH,
      };
    },
  };

  window.__PIXCIIRT_HEADLESS__ = bridge;
}
