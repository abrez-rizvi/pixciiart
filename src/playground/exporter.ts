import { getExternalDesignForItem } from '../designs/lib/external-source';
import { getDefaultDesign, getDesignById } from '../designs/registry';
import type { CanvasRenderContext, DesignDefinition } from '../designs/types';
import {
  BeforeRenderInfo,
  PaletteSpec,
  SceneSpec,
  SharedCompositorRenderer,
  cloneSceneSpec,
} from '../engine/index';
import { canvasToPngBlob } from '../engine/shared-renderer';
import { getProjectBounds } from '../project/state';
import type { ArtboardItem, ProjectSpec } from '../project/types';
import { buildExportFilename } from './export-utils';

export interface ExportHooks {
  designId?: string;
  renderCanvas?: (frame: CanvasRenderContext) => void;
  params?: Readonly<Record<string, number>>;
}

export interface PngExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

export interface AsciiExportResult {
  blob: Blob;
  text: string;
  cols: number;
  rows: number;
  filename: string;
}

export function resolveDesignForItem(item: ArtboardItem): DesignDefinition {
  if (item.externalSource) return getExternalDesignForItem(item) ?? getDefaultDesign();
  return getDesignById(item.designId) ?? getDefaultDesign();
}

export function createCanvasBeforeRender(
  renderCanvas: (frame: CanvasRenderContext) => void,
  mediaCanvas: HTMLCanvasElement,
  mediaCtx: CanvasRenderingContext2D | null,
  params: Readonly<Record<string, number>>,
  palette: Readonly<PaletteSpec>
): ((info: BeforeRenderInfo) => void) | undefined {
  if (!mediaCtx) return undefined;
  const frozenParams = { ...params }, frozenPalette = { ...palette };
  return (info) => {
    if (mediaCanvas.width !== info.width || mediaCanvas.height !== info.height) {
      mediaCanvas.width = info.width;
      mediaCanvas.height = info.height;
    }
    renderCanvas({ ctx: mediaCtx, width: info.width, height: info.height, time: info.time, dt: info.dt, pointer: info.pointer, params: frozenParams, palette: frozenPalette });
  };
}

function prepareSpecWithCanvasHooks(
  baseSpec: SceneSpec, width: number, height: number, hooks?: ExportHooks
): { spec: SceneSpec; onBeforeRender?: (info: BeforeRenderInfo) => void } {
  const spec = cloneSceneSpec(baseSpec);
  if (!hooks?.renderCanvas) return { spec };
  const export2dCanvas = document.createElement('canvas');
  export2dCanvas.width = width;
  export2dCanvas.height = height;
  const ctx = export2dCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas2D context unavailable for export');
  spec.source = { type: 'media', element: export2dCanvas, flipY: true };
  return { spec, onBeforeRender: createCanvasBeforeRender(hooks.renderCanvas, export2dCanvas, ctx, hooks.params ?? {}, spec.palette) };
}

export async function exportArtboardPng(
  renderer: SharedCompositorRenderer, baseSpec: SceneSpec, time: number, width: number, height: number, hooks?: ExportHooks
): Promise<PngExportResult> {
  const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(baseSpec, width, height, hooks);
  const blob = await renderer.renderCleanPngBlob({ width, height, dpr: 1, spec, time, dt: 0, onBeforeRender });
  return { blob, filename: buildExportFilename(spec.view, width, height, 'png', hooks?.designId), width, height };
}

export function exportArtboardAsciiTxt(
  renderer: SharedCompositorRenderer, baseSpec: SceneSpec, time: number, width: number, height: number, hooks?: ExportHooks
): AsciiExportResult {
  const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(baseSpec, width, height, hooks);
  const { text, cols, rows } = renderer.captureCleanAsciiText({ width, height, dpr: 1, spec, time, dt: 0, onBeforeRender });
  return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), text, cols, rows, filename: buildExportFilename(spec.view, cols, rows, 'txt', hooks?.designId) };
}

export async function renderBoardToPngBlob(
  renderer: SharedCompositorRenderer,
  project: ProjectSpec,
  time: number,
  resolveItem: (item: ArtboardItem, destW: number, destH: number) => Promise<{ spec: SceneSpec; onBeforeRender?: (info: BeforeRenderInfo) => void }> | { spec: SceneSpec; onBeforeRender?: (info: BeforeRenderInfo) => void },
  opts?: { width?: number; height?: number; maxDim?: number }
): Promise<{ blob: Blob; width: number; height: number }> {
  const bounds = getProjectBounds(project);
  const pad = 24, worldW = bounds.width + pad * 2, worldH = bounds.height + pad * 2;
  const scale = opts?.width && opts?.height ? Math.min(opts.width / worldW, opts.height / worldH) : Math.min(1, (opts?.maxDim ?? 3840) / Math.max(worldW, worldH));
  const outW = opts?.width && opts?.height ? Math.round(opts.width) : Math.max(160, Math.round(worldW * scale));
  const outH = opts?.width && opts?.height ? Math.round(opts.height) : Math.max(160, Math.round(worldH * scale));
  const offsetX = opts?.width && opts?.height ? (outW - worldW * scale) * 0.5 : 0;
  const offsetY = opts?.width && opts?.height ? (outH - worldH * scale) * 0.5 : 0;

  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = outW;
  boardCanvas.height = outH;
  const boardCtx = boardCanvas.getContext('2d');
  const scratchCanvas = document.createElement('canvas');
  const scratchCtx = scratchCanvas.getContext('2d');
  if (!boardCtx || !scratchCtx) throw new Error('Canvas2D context unavailable for project board export');

  boardCtx.fillStyle = '#050a11';
  boardCtx.fillRect(0, 0, outW, outH);

  for (const item of [...project.artboards].sort((a, b) => a.zIndex - b.zIndex)) {
    const destW = Math.max(32, Math.round(item.width * scale));
    const destH = Math.max(32, Math.round(item.height * scale));
    const destX = Math.round(offsetX + (item.x - item.width * 0.5 - (bounds.left - pad)) * scale);
    const destY = Math.round(offsetY + (item.y - item.height * 0.5 - (bounds.top - pad)) * scale);
    const { spec, onBeforeRender } = await resolveItem(item, destW, destH);
    renderer.renderToCanvas(scratchCanvas, scratchCtx, { width: destW, height: destH, dpr: 1, spec, time, dt: 0, onBeforeRender });
    boardCtx.drawImage(scratchCanvas, destX, destY, destW, destH);
  }

  return { blob: await canvasToPngBlob(boardCanvas, 'Project board PNG export produced an empty buffer'), width: outW, height: outH };
}

export async function exportProjectBoardPng(
  renderer: SharedCompositorRenderer, project: ProjectSpec, time: number,
  resolveItemInput: (item: ArtboardItem) => { spec: SceneSpec; hooks?: ExportHooks }, maxDim = 3840
): Promise<PngExportResult> {
  const { blob, width, height } = await renderBoardToPngBlob(
    renderer, project, time,
    (item, destW, destH) => {
      const { spec, hooks } = resolveItemInput(item);
      return prepareSpecWithCanvasHooks(spec, destW, destH, hooks);
    },
    { maxDim }
  );
  return { blob, filename: `pixciirt-project-board-${width}x${height}.png`, width, height };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename });
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
