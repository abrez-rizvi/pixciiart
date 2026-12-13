import {
  getExternalDesignForItem,
  invalidateExternalGlslCache,
} from '../designs/lib/external-source';
import { getAllDesigns, getDefaultDesign, getDesignById } from '../designs/registry';
import {
  DesignDefinition,
  buildDesignSpec,
  clampParamValues,
  getDefaultParamValues,
} from '../designs/types';
import {
  ArtboardPointerState,
  EngineMetrics,
  PartialSceneSpec,
  PinnedCell,
  PointerLensMode,
  SceneSpec,
  ViewMode,
  computeGridMetrics,
  createArtboardPointerState,
  createSharedCompositorRenderer,
  decayArtboardPointerState,
  getAllStyles,
  getStyleById,
  leaveArtboardPointer,
  quantizeRenderDpr,
  releaseArtboardPointer,
  screenToCellCoords,
  triggerArtboardPointerDown,
  updateArtboardPointerMove,
} from '../engine/index';
import {
  addArtboard,
  buildCliRenderCommand,
  createMultiDesignProject,
  createSingleArtboardProject,
  duplicateArtboard,
  fitBoundsToCamera,
  getArtboardScreenRect,
  getProjectBounds,
  getSelectedArtboard,
  isArtboardVisible,
  isProjectCanvasMode,
  moveArtboardByScreenDelta,
  parseProjectSpec,
  removeArtboard,
  resizeArtboardByHandle,
  selectArtboard,
  serializeProject,
  updateArtboard,
} from '../project/state';
import type { ArtboardItem, CameraState, ProjectSpec } from '../project/types';
import { ControlKey, getRelevantControls } from './controls';
import { ExportSizePreset, resolveExportDimensions } from './export-utils';
import {
  ExportHooks,
  WebmExportSession,
  exportArtboardAsciiTxt,
  exportArtboardPng,
  exportProjectBoardPng,
  startArtboardWebmExport,
  triggerBlobDownload,
} from './exporter';
import { initHeadlessBridge } from './headless-bridge';
import { parsePreviewParams } from './preview-params';
import {
  MAX_ASSET_SIZE,
  MAX_ZOOM,
  MIN_ASSET_SIZE,
  MIN_ZOOM,
  ResizeHandle,
} from './viewport';

const urlPreviewBoot = parsePreviewParams(window.location.search);

if (urlPreviewBoot.headless) {
  initHeadlessBridge();
} else {
  bootInteractivePlayground(urlPreviewBoot);
}

function bootInteractivePlayground(urlPreview: ReturnType<typeof parsePreviewParams>): void {

interface SliderConfig {
  key: ControlKey;
  label: string;
  min: number;
  max: number;
  step: number;
  get: (spec: SceneSpec) => number;
  apply: (value: number) => PartialSceneSpec;
  format?: (value: number) => string;
}

interface ArtboardRuntime {
  frameEl: HTMLDivElement;
  canvasEl: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  mediaCanvas: HTMLCanvasElement;
  mediaCtx: CanvasRenderingContext2D | null;
  pointer: ArtboardPointerState;
  hoverCell: { col: number; row: number } | null;
  metrics: EngineMetrics;
}

const stageEl = document.getElementById('stage') as HTMLElement;
const backdropEl = document.getElementById('canvas-backdrop') as HTMLDivElement;
const worldLayerEl = document.getElementById('world-layer') as HTMLDivElement;
const artboardsLayerEl = document.getElementById('artboards-layer') as HTMLDivElement;
const assetChromeEl = document.getElementById('asset-chrome') as HTMLDivElement;
const assetOutlineEl = document.getElementById('asset-outline') as HTMLDivElement;
const assetHeaderEl = document.getElementById('asset-header') as HTMLDivElement;
const assetNameEl = document.getElementById('asset-name') as HTMLSpanElement;
const assetDimsEl = document.getElementById('asset-dims') as HTMLSpanElement;
const assetFitBtn = document.getElementById('asset-fit-btn') as HTMLButtonElement;
const assetAddBtn = document.getElementById('asset-add-btn') as HTMLButtonElement;
const assetDupBtn = document.getElementById('asset-dup-btn') as HTMLButtonElement;
const assetDelBtn = document.getElementById('asset-del-btn') as HTMLButtonElement;
const handleEls = Array.from(document.querySelectorAll<HTMLDivElement>('.resize-handle'));

const errorBanner = document.getElementById('error-banner') as HTMLDivElement;
const togglePlayBtn = document.getElementById('toggle-play') as HTMLButtonElement;
const toggleDrawerBtn = document.getElementById('toggle-drawer') as HTMLButtonElement;
const drawerEl = document.getElementById('controls-drawer') as HTMLElement;

const projectSyncBadgeEl = document.getElementById('project-sync-badge') as HTMLSpanElement;
const projectCountEl = document.getElementById('project-count') as HTMLSpanElement;
const projectAddBtn = document.getElementById('project-add') as HTMLButtonElement;
const projectDupBtn = document.getElementById('project-dup') as HTMLButtonElement;
const projectFitBtn = document.getElementById('project-fit') as HTMLButtonElement;
const projectDelBtn = document.getElementById('project-del') as HTMLButtonElement;
const artboardListEl = document.getElementById('artboard-list') as HTMLDivElement;

const designPrevBtn = document.getElementById('design-prev') as HTMLButtonElement;
const designNextBtn = document.getElementById('design-next') as HTMLButtonElement;
const designMenuBtn = document.getElementById('design-menu-btn') as HTMLButtonElement;
const designCurrentNameEl = document.getElementById('design-current-name') as HTMLSpanElement;
const designCurrentIdxEl = document.getElementById('design-current-idx') as HTMLSpanElement;
const designMenuEl = document.getElementById('design-menu') as HTMLDivElement;
const designListEl = document.getElementById('design-list') as HTMLDivElement;
const designDescEl = document.getElementById('design-desc') as HTMLDivElement;
const designParamsHost = document.getElementById('design-params-host') as HTMLDivElement;
const styleParamsHost = document.getElementById('style-params-host') as HTMLDivElement;
const slidersHost = document.getElementById('sliders-host') as HTMLDivElement;
const lensControlEl = document.getElementById('lens-control') as HTMLLabelElement;
const lensSelect = document.getElementById('lens-mode') as HTMLSelectElement;
const resetBtn = document.getElementById('reset-spec') as HTMLButtonElement;

const exportSizePresetEl = document.getElementById('export-size-preset') as HTMLSelectElement;
const exportSizePreviewEl = document.getElementById('export-size-preview') as HTMLSpanElement;
const exportCustomDimsEl = document.getElementById('export-custom-dims') as HTMLDivElement;
const exportWidthInput = document.getElementById('export-width') as HTMLInputElement;
const exportHeightInput = document.getElementById('export-height') as HTMLInputElement;
const exportPngBtn = document.getElementById('export-png') as HTMLButtonElement;
const exportWebmBtn = document.getElementById('export-webm') as HTMLButtonElement;
const exportTxtBtn = document.getElementById('export-txt') as HTMLButtonElement;
const exportBoardPngBtn = document.getElementById('export-board-png') as HTMLButtonElement;
const copyProjectJsonBtn = document.getElementById('copy-project-json') as HTMLButtonElement;
const copyCliCmdBtn = document.getElementById('copy-cli-cmd') as HTMLButtonElement;
const exportStatusEl = document.getElementById('export-status') as HTMLDivElement;

const viewBarEl = document.querySelector('.view-bar') as HTMLElement;
const pluggableStyles = getAllStyles();
for (const style of pluggableStyles) {
  if (!viewBarEl.querySelector(`[data-view="${style.id}"]`)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'view-btn';
    btn.dataset.view = style.id;
    btn.title = style.description;
    btn.textContent = style.shortLabel;
    viewBarEl.append(btn);
  }
}

const viewButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.view-btn'));
const zoomInBtn = document.getElementById('zoom-in') as HTMLButtonElement;
const zoomOutBtn = document.getElementById('zoom-out') as HTMLButtonElement;
const zoomResetBtn = document.getElementById('zoom-reset') as HTMLButtonElement;

function showError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  errorBanner.textContent = message;
  errorBanner.hidden = false;
}

function clearError(): void {
  errorBanner.hidden = true;
}

function runSafe(fn: () => void): void {
  try {
    clearError();
    fn();
  } catch (err) {
    showError(err);
  }
}

function getViewportSize(): { width: number; height: number } {
  return {
    width: Math.max(1, stageEl.clientWidth || window.innerWidth),
    height: Math.max(1, stageEl.clientHeight || window.innerHeight),
  };
}

function mergePartialSpec(base: PartialSceneSpec, patch: PartialSceneSpec): PartialSceneSpec {
  let mergedStyles: PartialSceneSpec['styles'];
  if (base.styles || patch.styles) {
    mergedStyles = {};
    for (const src of [base.styles, patch.styles]) {
      if (!src) continue;
      for (const [styleId, params] of Object.entries(src)) {
        if (!params) continue;
        mergedStyles[styleId] = { ...(mergedStyles[styleId] ?? {}), ...params };
      }
    }
  }
  return {
    ...base,
    ...patch,
    ...(base.flow || patch.flow ? { flow: { ...base.flow, ...patch.flow } } : {}),
    ...(base.palette || patch.palette ? { palette: { ...base.palette, ...patch.palette } } : {}),
    ...(base.routing || patch.routing ? { routing: { ...base.routing, ...patch.routing } } : {}),
    ...(base.pixel || patch.pixel ? { pixel: { ...base.pixel, ...patch.pixel } } : {}),
    ...(base.ascii || patch.ascii ? { ascii: { ...base.ascii, ...patch.ascii } } : {}),
    ...(base.crt || patch.crt ? { crt: { ...base.crt, ...patch.crt } } : {}),
    ...(mergedStyles ? { styles: mergedStyles } : {}),
  };
}

const designs = getAllDesigns();
const bootNotices = [...urlPreview.warnings];
const hudEnabled = urlPreview.hud;

const sharedRenderer = createSharedCompositorRenderer();
const runtimes = new Map<string, ArtboardRuntime>();

const initialViewport = getViewportSize();
let sizeFromDesignDefault = false;
let project: ProjectSpec;
let camera: CameraState = { zoom: 1, panX: 0, panY: 0 };

if (urlPreview.designIds && urlPreview.designIds.length > 0) {
  const matched: DesignDefinition[] = [];
  for (const id of urlPreview.designIds) {
    const found = getDesignById(id);
    if (found) matched.push(found);
    else bootNotices.push(`Unknown design "${id}" in URL ?designs.`);
  }
  const boardDesigns = matched.length > 0 ? matched : [getDefaultDesign()];
  project = createMultiDesignProject(boardDesigns, initialViewport.width, initialViewport.height, {
    viewOverride: urlPreview.view,
  });
  if (project.artboards.length > 1 || getSelectedArtboard(project).customSize) {
    camera = fitBoundsToCamera(
      getProjectBounds(project),
      initialViewport.width,
      initialViewport.height,
      64,
      128
    );
  }
} else {
  const initialDesign = (() => {
    if (urlPreview.designId) {
      const found = getDesignById(urlPreview.designId);
      if (found) return found;
      bootNotices.push(`Unknown design "${urlPreview.designId}", loaded default design.`);
    }
    return getDefaultDesign();
  })();

  const clampedInitParams = clampParamValues(initialDesign, urlPreview.params);
  project = createSingleArtboardProject(initialDesign, initialViewport.width, initialViewport.height, {
    viewOverride: urlPreview.view,
    paramsOverride: clampedInitParams,
    widthOverride: urlPreview.width,
    heightOverride: urlPreview.height,
  });

  if (urlPreview.width !== undefined || urlPreview.height !== undefined) {
    camera = fitBoundsToCamera(
      getProjectBounds(project),
      initialViewport.width,
      initialViewport.height,
      48,
      120
    );
  } else if (initialDesign.defaultSize) {
    sizeFromDesignDefault = true;
    camera = fitBoundsToCamera(
      getProjectBounds(project),
      initialViewport.width,
      initialViewport.height,
      48,
      120
    );
  }
}

let projectTime = urlPreview.time ?? 0;
let isPlaying = urlPreview.autoplay ?? true;
let panSession: { pointerId: number; lastX: number; lastY: number } | null = null;
let resizeSession: {
  pointerId: number;
  artboardId: string;
  handle: ResizeHandle;
  startX: number;
  startY: number;
  originItem: ArtboardItem;
} | null = null;
let moveSession: { pointerId: number; artboardId: string; lastX: number; lastY: number } | null = null;

let syncActive = false;
let localRev = 0;
let syncedProjectFileName = 'project.json';
let applyingRemote = false;
let saveTimer: number | null = null;
const syncClientId =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;

function scheduleProjectSave(): void {
  if (!syncActive || applyingRemote) return;
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
  }
  saveTimer = window.setTimeout(async () => {
    saveTimer = null;
    if (!syncActive || applyingRemote) return;
    try {
      const res = await fetch('/api/project', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, clientId: syncClientId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; rev?: number };
      if (typeof data.rev === 'number') {
        localRev = Math.max(localRev, data.rev);
      }
    } catch {
      // Ignore transient offline save failures
    }
  }, 180);
}

function getDesignForItem(item: ArtboardItem): DesignDefinition {
  if (item.externalSource) {
    return getExternalDesignForItem(item) ?? getDefaultDesign();
  }
  return getDesignById(item.designId) ?? getDefaultDesign();
}

function getRuntime(itemId: string): ArtboardRuntime | undefined {
  return runtimes.get(itemId);
}

function resolveArtboardSpec(item: ArtboardItem, mediaCanvas: HTMLCanvasElement): SceneSpec {
  const design = getDesignForItem(item);
  return buildDesignSpec(design, item.params, {
    viewOverride: item.view,
    mediaCanvas,
    specOverrides: item.overrides,
  });
}

function computeHudCells(
  item: ArtboardItem,
  design: DesignDefinition,
  metrics: EngineMetrics,
  spec: SceneSpec,
  hoverCell: { col: number; row: number } | null
): PinnedCell[] {
  if (!hudEnabled || item.id !== project.selectedId) {
    return [];
  }
  if (design.pinnedCells) {
    return design.pinnedCells(metrics, spec);
  }

  const cells: PinnedCell[] = [];
  const startCol = metrics.cols < 72 ? 1 : 2;
  const startRow = 1;
  const fpsStr = metrics.fps.toFixed(0).padStart(2, '0');
  const pushText = (col: number, row: number, text: string, color: string) => {
    for (let i = 0; i < text.length; i++) {
      cells.push({ col: col + i, row, ch: text[i], color });
    }
  };

  pushText(startCol, startRow, `PIXCIIRT // ${spec.view.toUpperCase()}`, '#9effef');
  pushText(startCol, startRow + 1, `FPS ${fpsStr} | ${metrics.cols}x${metrics.rows}`, '#66d8c8');
  pushText(
    startCol,
    startRow + 2,
    hoverCell ? `PTR ${hoverCell.col},${hoverCell.row}` : 'PTR --,--',
    '#66d8c8'
  );

  if (hoverCell) {
    const insideHud =
      hoverCell.row >= startRow &&
      hoverCell.row <= startRow + 2 &&
      hoverCell.col >= startCol &&
      hoverCell.col <= startCol + 24;
    if (!insideHud) {
      cells.push({ col: hoverCell.col, row: hoverCell.row, ch: '+', color: '#ffffff' });
    }
  }
  return cells;
}

function createArtboardRuntime(itemId: string): ArtboardRuntime {
  const frameEl = document.createElement('div');
  frameEl.className = 'artboard-tile';
  frameEl.dataset.artboardId = itemId;

  const canvasEl = document.createElement('canvas');
  canvasEl.className = 'artboard-canvas';
  canvasEl.setAttribute('aria-label', `Artboard ${itemId}`);
  const ctx2d = canvasEl.getContext('2d');
  if (!ctx2d) {
    throw new Error('Canvas2D context unavailable for artboard tile');
  }

  const mediaCanvas = document.createElement('canvas');
  const mediaCtx = mediaCanvas.getContext('2d');
  frameEl.append(canvasEl);

  const rt: ArtboardRuntime = {
    frameEl,
    canvasEl,
    ctx2d,
    mediaCanvas,
    mediaCtx,
    pointer: createArtboardPointerState(),
    hoverCell: null,
    metrics: {
      ...computeGridMetrics(640, 360, 1, 11),
      fps: 60,
      frameMs: 16.67,
    },
  };

  const toLocalUv = (e: PointerEvent) => {
    const rect = canvasEl.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / w));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / h));
    return { u, v, localX: u * (canvasEl.clientWidth || w), localY: (1 - v) * (canvasEl.clientHeight || h) };
  };

  canvasEl.addEventListener('pointermove', (e) => {
    if (panSession || resizeSession || moveSession) return;
    const item = project.artboards.find((a) => a.id === itemId);
    if (!item) return;
    const { u, v, localX, localY } = toLocalUv(e);
    updateArtboardPointerMove(rt.pointer, u, v);
    const spec = resolveArtboardSpec(item, rt.mediaCanvas);
    const cur = spec.view === 'amalgamation' || spec.view === 'crt' ? spec.crt.curvature : 0;
    const nextCell = screenToCellCoords(
      localX,
      localY,
      item.width,
      item.height,
      rt.metrics,
      cur
    );
    rt.hoverCell = nextCell;
    if (!isPlaying) {
      renderArtboard(item, 0);
    }
  });

  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.altKey) return;
    const { u, v } = toLocalUv(e);
    triggerArtboardPointerDown(rt.pointer, u, v);

    const wasSelected = project.selectedId === itemId;
    if (!wasSelected) {
      project = selectArtboard(project, itemId, project.artboards.length > 1);
      syncAllUiAfterProjectChange();
      scheduleProjectSave();
    }
    if (!isPlaying) {
      renderAllVisible(0);
    }
  });

  canvasEl.addEventListener('pointerleave', () => {
    leaveArtboardPointer(rt.pointer);
    rt.hoverCell = null;
    if (!isPlaying) {
      const item = project.artboards.find((a) => a.id === itemId);
      if (item) renderArtboard(item, 0);
    }
  });

  return rt;
}

window.addEventListener(
  'pointerup',
  () => {
    for (const rt of runtimes.values()) {
      releaseArtboardPointer(rt.pointer);
    }
  },
  { passive: true }
);

function syncArtboardDom(): void {
  const activeIds = new Set(project.artboards.map((a) => a.id));

  for (const [id, rt] of runtimes) {
    if (!activeIds.has(id)) {
      rt.frameEl.remove();
      runtimes.delete(id);
    }
  }

  for (const item of project.artboards) {
    let rt = runtimes.get(item.id);
    if (!rt) {
      rt = createArtboardRuntime(item.id);
      runtimes.set(item.id, rt);
      artboardsLayerEl.append(rt.frameEl);
    }
    rt.frameEl.classList.toggle('selected', item.id === project.selectedId);
    rt.frameEl.style.width = `${item.width}px`;
    rt.frameEl.style.height = `${item.height}px`;
    rt.frameEl.style.zIndex = String(item.zIndex);
    rt.frameEl.style.transform = `translate3d(${item.x - item.width * 0.5}px, ${item.y - item.height * 0.5}px, 0)`;
  }
}

function getResolvedExportDims(): { width: number; height: number } {
  const selected = getSelectedArtboard(project);
  const preset = exportSizePresetEl.value as ExportSizePreset;
  return resolveExportDimensions(
    preset,
    selected.width,
    selected.height,
    Number(exportWidthInput.value),
    Number(exportHeightInput.value)
  );
}

function syncExportSizeReadout(): void {
  const preset = exportSizePresetEl.value as ExportSizePreset;
  exportCustomDimsEl.hidden = preset !== 'custom';
  try {
    const { width, height } = getResolvedExportDims();
    exportSizePreviewEl.textContent = `${width}×${height}`;
  } catch {
    exportSizePreviewEl.textContent = 'Invalid';
  }
}

function renderViewportChrome(): void {
  const { width: vw, height: vh } = getViewportSize();
  const canvasActive = isProjectCanvasMode(project, camera);

  stageEl.classList.toggle('canvas-mode', canvasActive);
  worldLayerEl.style.transform = `translate3d(${camera.panX}px, ${camera.panY}px, 0) scale(${camera.zoom})`;

  if (canvasActive) {
    const gridPx = Math.max(12, Math.min(80, 32 * camera.zoom));
    const offsetX = vw * 0.5 + camera.panX;
    const offsetY = vh * 0.5 + camera.panY;
    backdropEl.style.backgroundSize = `${gridPx}px ${gridPx}px`;
    backdropEl.style.backgroundPosition = `${offsetX}px ${offsetY}px`;
  }

  zoomResetBtn.textContent = `${Math.round(camera.zoom * 100)}%`;
  syncExportSizeReadout();
  syncArtboardDom();

  assetChromeEl.hidden = !canvasActive;
  if (!canvasActive) return;

  const selected = getSelectedArtboard(project);
  const rect = getArtboardScreenRect(selected, camera, vw, vh);
  assetOutlineEl.style.left = `${rect.left}px`;
  assetOutlineEl.style.top = `${rect.top}px`;
  assetOutlineEl.style.width = `${rect.width}px`;
  assetOutlineEl.style.height = `${rect.height}px`;

  const headerTop = Math.max(52, rect.top > 36 ? rect.top - 30 : rect.top + 8);
  const headerLeft = Math.max(8, Math.min(vw - 230, rect.left));
  assetHeaderEl.style.left = `${headerLeft}px`;
  assetHeaderEl.style.top = `${headerTop}px`;

  assetNameEl.textContent = selected.name;
  assetDimsEl.textContent = `${selected.width}×${selected.height}`;
  assetFitBtn.hidden = project.artboards.length > 1 || !selected.customSize;
  assetDelBtn.hidden = project.artboards.length <= 1;

  const handlePositions: Record<ResizeHandle, [number, number]> = {
    nw: [rect.left, rect.top],
    n: [rect.left + rect.width * 0.5, rect.top],
    ne: [rect.left + rect.width, rect.top],
    e: [rect.left + rect.width, rect.top + rect.height * 0.5],
    se: [rect.left + rect.width, rect.top + rect.height],
    s: [rect.left + rect.width * 0.5, rect.top + rect.height],
    sw: [rect.left, rect.top + rect.height],
    w: [rect.left, rect.top + rect.height * 0.5],
  };

  for (const el of handleEls) {
    const h = el.dataset.handle as ResizeHandle | undefined;
    if (!h) continue;
    const [hx, hy] = handlePositions[h];
    el.style.left = `${hx}px`;
    el.style.top = `${hy}px`;
  }
}

function renderArtboard(item: ArtboardItem, dt: number, frameMs?: number): void {
  const rt = runtimes.get(item.id);
  if (!rt) return;

  const design = getDesignForItem(item);
  const spec = resolveArtboardSpec(item, rt.mediaCanvas);
  const dpr = quantizeRenderDpr(camera.zoom, window.devicePixelRatio || 1);
  const pinnedCells = computeHudCells(item, design, rt.metrics, spec, rt.hoverCell);

  rt.metrics = sharedRenderer.renderToCanvas(rt.canvasEl, rt.ctx2d, {
    width: item.width,
    height: item.height,
    dpr,
    spec,
    time: projectTime,
    dt,
    frameMs,
    pointer: rt.pointer,
    pinnedCells,
    onBeforeRender:
      design.kind === 'canvas' && design.renderCanvas
        ? (info) => {
            if (!rt.mediaCtx) return;
            if (rt.mediaCanvas.width !== info.width || rt.mediaCanvas.height !== info.height) {
              rt.mediaCanvas.width = info.width;
              rt.mediaCanvas.height = info.height;
            }
            design.renderCanvas!({
              ctx: rt.mediaCtx,
              width: info.width,
              height: info.height,
              time: info.time,
              dt: info.dt,
              pointer: info.pointer,
              params: item.params,
              palette: spec.palette,
            });
          }
        : undefined,
  });
}

function renderAllVisible(dt: number, frameMs?: number): void {
  const { width: vw, height: vh } = getViewportSize();
  const visible = project.artboards
    .filter((item) => isArtboardVisible(item, camera, vw, vh))
    .sort((a, b) => a.zIndex - b.zIndex);

  for (const item of visible) {
    try {
      renderArtboard(item, dt, frameMs);
    } catch (err) {
      showError(err);
    }
  }
}

function setPlayState(playing: boolean): void {
  isPlaying = playing;
  togglePlayBtn.textContent = playing ? 'Pause' : 'Play';
  togglePlayBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
}

function applyZoom(factorOrTarget: number, isAbsolute: boolean, screenX?: number, screenY?: number): void {
  const { width: vw, height: vh } = getViewportSize();
  const sx = screenX ?? vw * 0.5;
  const sy = screenY ?? vh * 0.5;
  const rawNext = isAbsolute ? factorOrTarget : camera.zoom * factorOrTarget;
  const safeNext = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number.isFinite(rawNext) ? rawNext : camera.zoom));
  const snappedZoom = Math.abs(safeNext - 1) < 0.002 ? 1 : safeNext;

  const cx = vw * 0.5;
  const cy = vh * 0.5;
  const worldX = (sx - cx - camera.panX) / camera.zoom;
  const worldY = (sy - cy - camera.panY) / camera.zoom;

  camera = {
    zoom: snappedZoom,
    panX: sx - cx - worldX * snappedZoom,
    panY: sy - cy - worldY * snappedZoom,
  };
  renderViewportChrome();
  if (!isPlaying) renderAllVisible(0);
}

// Wheel zoom
stageEl.addEventListener(
  'wheel',
  (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('#controls-drawer, #design-menu')) return;
    e.preventDefault();
    const scaleStep = Math.exp(-e.deltaY * 0.0018);
    applyZoom(scaleStep, false, e.clientX, e.clientY);
  },
  { passive: false }
);

// Panning (studio backdrop drag, or middle-mouse / Alt+drag anywhere)
stageEl.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement | null;
  if (
    target?.closest(
      '.design-bar, .design-menu, .top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header'
    )
  ) {
    return;
  }
  const onBackdrop =
    (e.target === backdropEl || e.target === stageEl) && (e.button === 0 || e.button === 1);
  const modifierPan = e.button === 1 || (e.button === 0 && e.altKey);
  if (!onBackdrop && !modifierPan) return;
  e.preventDefault();
  panSession = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
  stageEl.classList.add('panning');
  stageEl.setPointerCapture(e.pointerId);
});

stageEl.addEventListener('pointermove', (e) => {
  if (!panSession || panSession.pointerId !== e.pointerId) return;
  const dx = e.clientX - panSession.lastX;
  const dy = e.clientY - panSession.lastY;
  panSession.lastX = e.clientX;
  panSession.lastY = e.clientY;
  camera = { ...camera, panX: camera.panX + dx, panY: camera.panY + dy };
  renderViewportChrome();
});

function endPan(e: PointerEvent): void {
  if (!panSession || panSession.pointerId !== e.pointerId) return;
  panSession = null;
  stageEl.classList.remove('panning');
  if (!isPlaying) renderAllVisible(0);
}
stageEl.addEventListener('pointerup', endPan);
stageEl.addEventListener('pointercancel', endPan);

// Resize handles on selected artboard
for (const el of handleEls) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const handle = el.dataset.handle as ResizeHandle | undefined;
    if (!handle) return;
    e.preventDefault();
    e.stopPropagation();
    sizeFromDesignDefault = false;
    const selected = getSelectedArtboard(project);
    resizeSession = {
      pointerId: e.pointerId,
      artboardId: selected.id,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      originItem: { ...selected, params: { ...selected.params }, overrides: { ...selected.overrides } },
    };
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - resizeSession.startX;
    const dy = e.clientY - resizeSession.startY;
    project = resizeArtboardByHandle(
      project,
      resizeSession.artboardId,
      resizeSession.originItem,
      resizeSession.handle,
      dx,
      dy,
      camera.zoom,
      e.shiftKey
    );
    renderViewportChrome();
    syncProjectPanelUi();
    if (!isPlaying) renderAllVisible(0);
  });

  const endResize = (e: PointerEvent) => {
    if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
    resizeSession = null;
    scheduleProjectSave();
    if (!isPlaying) renderAllVisible(0);
  };
  el.addEventListener('pointerup', endResize);
  el.addEventListener('pointercancel', endResize);
}

// Header drag-to-move selected artboard
assetHeaderEl.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement | null;
  if (target?.closest('button')) return;
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  sizeFromDesignDefault = false;
  moveSession = {
    pointerId: e.pointerId,
    artboardId: getSelectedArtboard(project).id,
    lastX: e.clientX,
    lastY: e.clientY,
  };
  assetHeaderEl.setPointerCapture(e.pointerId);
});

assetHeaderEl.addEventListener('pointermove', (e) => {
  if (!moveSession || moveSession.pointerId !== e.pointerId) return;
  e.stopPropagation();
  const dx = e.clientX - moveSession.lastX;
  const dy = e.clientY - moveSession.lastY;
  moveSession.lastX = e.clientX;
  moveSession.lastY = e.clientY;
  project = moveArtboardByScreenDelta(project, moveSession.artboardId, dx, dy, camera.zoom);
  renderViewportChrome();
});

const endMove = (e: PointerEvent) => {
  if (!moveSession || moveSession.pointerId !== e.pointerId) return;
  moveSession = null;
  scheduleProjectSave();
  if (!isPlaying) renderAllVisible(0);
};
assetHeaderEl.addEventListener('pointerup', endMove);
assetHeaderEl.addEventListener('pointercancel', endMove);

// Two-finger pinch zoom & pan
const activeTouches = new Map<number, { x: number; y: number }>();
let lastPinch: { dist: number; cx: number; cy: number } | null = null;

stageEl.addEventListener(
  'touchstart',
  (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.design-bar, .design-menu, .top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header'
      )
    ) {
      return;
    }
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    if (activeTouches.size === 2) {
      const [a, b] = Array.from(activeTouches.values());
      lastPinch = {
        dist: Math.hypot(b.x - a.x, b.y - a.y),
        cx: (a.x + b.x) * 0.5,
        cy: (a.y + b.y) * 0.5,
      };
    }
  },
  { passive: true }
);

stageEl.addEventListener(
  'touchmove',
  (e) => {
    if (activeTouches.size < 2) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (activeTouches.has(t.identifier)) {
        activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
    }
    if (activeTouches.size === 2 && lastPinch) {
      e.preventDefault();
      const [a, b] = Array.from(activeTouches.values());
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const cx = (a.x + b.x) * 0.5;
      const cy = (a.y + b.y) * 0.5;
      const dx = cx - lastPinch.cx;
      const dy = cy - lastPinch.cy;
      camera = { ...camera, panX: camera.panX + dx, panY: camera.panY + dy };
      applyZoom(camera.zoom * (dist / Math.max(1, lastPinch.dist)), true, cx, cy);
      lastPinch = { dist, cx, cy };
    }
  },
  { passive: false }
);

const endTouch = (e: TouchEvent) => {
  for (let i = 0; i < e.changedTouches.length; i++) {
    activeTouches.delete(e.changedTouches[i].identifier);
  }
  if (activeTouches.size < 2) {
    lastPinch = null;
  }
};
stageEl.addEventListener('touchend', endTouch, { passive: true });
stageEl.addEventListener('touchcancel', endTouch, { passive: true });

// Zoom controls
zoomInBtn.addEventListener('click', () => applyZoom(1.25, false));
zoomOutBtn.addEventListener('click', () => applyZoom(1 / 1.25, false));
zoomResetBtn.addEventListener('click', () => {
  const { width: vw, height: vh } = getViewportSize();
  if (project.artboards.length > 1) {
    camera = fitBoundsToCamera(getProjectBounds(project), vw, vh, 64, 128);
  } else {
    const selected = getSelectedArtboard(project);
    if (
      Math.abs(camera.zoom - 1) < 0.01 &&
      Math.hypot(camera.panX, camera.panY) < 2 &&
      selected.customSize
    ) {
      project = updateArtboard(project, selected.id, {
        x: 0,
        y: 0,
        width: Math.max(MIN_ASSET_SIZE, Math.round(vw)),
        height: Math.max(MIN_ASSET_SIZE, Math.round(vh)),
        customSize: false,
      });
      sizeFromDesignDefault = false;
    } else {
      camera = { zoom: 1, panX: 0, panY: 0 };
    }
  }
  renderViewportChrome();
  syncProjectPanelUi();
  scheduleProjectSave();
  if (!isPlaying) renderAllVisible(0);
});

window.addEventListener('resize', () => {
  const { width: vw, height: vh } = getViewportSize();
  if (project.artboards.length === 1) {
    const selected = getSelectedArtboard(project);
    if (!selected.customSize) {
      project = updateArtboard(project, selected.id, {
        width: Math.max(MIN_ASSET_SIZE, Math.round(vw)),
        height: Math.max(MIN_ASSET_SIZE, Math.round(vh)),
      });
    }
  }
  renderViewportChrome();
  syncProjectPanelUi();
  if (!isPlaying) renderAllVisible(0);
});

// Controls UI builders
const sliderConfigs: SliderConfig[] = [
  { key: 'flowSpeed', label: 'Flow Speed', min: 0, max: 2.5, step: 0.05, get: (s) => s.flow.speed, apply: (v) => ({ flow: { speed: v } }) },
  { key: 'turbulence', label: 'Turbulence', min: 0.2, max: 2.2, step: 0.05, get: (s) => s.flow.turbulence, apply: (v) => ({ flow: { turbulence: v } }) },
  { key: 'pixelSize', label: 'Pixel Size', min: 3, max: 16, step: 1, get: (s) => s.pixel.pixelSize, apply: (v) => ({ pixel: { pixelSize: v } }), format: (v) => `${Math.round(v)}px` },
  { key: 'bayerDither', label: 'Bayer Dither', min: 0, max: 1.4, step: 0.05, get: (s) => s.pixel.ditherStrength, apply: (v) => ({ pixel: { ditherStrength: v } }) },
  { key: 'asciiSize', label: 'ASCII Size', min: 7, max: 20, step: 1, get: (s) => s.ascii.cellHeight, apply: (v) => ({ ascii: { cellHeight: v } }), format: (v) => `${Math.round(v)}px` },
  { key: 'asciiFlicker', label: 'ASCII Flicker', min: 0, max: 0.5, step: 0.02, get: (s) => s.ascii.flickerAmount, apply: (v) => ({ ascii: { flickerAmount: v } }) },
  { key: 'asciiColorMix', label: 'ASCII Color', min: 0, max: 1, step: 0.05, get: (s) => s.ascii.colorMix, apply: (v) => ({ ascii: { colorMix: v } }) },
  { key: 'bloom', label: 'Bloom', min: 0, max: 1.8, step: 0.05, get: (s) => s.crt.bloomStrength, apply: (v) => ({ crt: { bloomStrength: v } }) },
  { key: 'scanlines', label: 'Scanlines', min: 0, max: 1.0, step: 0.05, get: (s) => s.crt.scanlines, apply: (v) => ({ crt: { scanlines: v } }) },
  { key: 'curvature', label: 'Curvature', min: 0, max: 0.2, step: 0.005, get: (s) => s.crt.curvature, apply: (v) => ({ crt: { curvature: v } }), format: (v) => v.toFixed(3) },
];

function createSliderControl(opts: {
  label: string;
  min: number;
  max: number;
  step: number;
  initialValue: number;
  format?: (value: number) => string;
  onInput: (value: number) => void;
}): {
  el: HTMLLabelElement;
  setValue: (value: number) => void;
} {
  const wrap = document.createElement('label');
  wrap.className = 'control';

  const head = document.createElement('span');
  head.className = 'control-head';

  const labelEl = document.createElement('span');
  labelEl.textContent = opts.label;

  const valEl = document.createElement('span');
  valEl.className = 'control-val';

  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(opts.min);
  input.max = String(opts.max);
  input.step = String(opts.step);

  const formatVal = (v: number) => (opts.format ? opts.format(v) : v.toFixed(2));
  const setValue = (v: number) => {
    input.value = String(v);
    valEl.textContent = formatVal(v);
  };
  setValue(opts.initialValue);

  input.addEventListener('input', () => {
    const num = Number(input.value);
    valEl.textContent = formatVal(num);
    opts.onInput(num);
  });

  head.append(labelEl, valEl);
  wrap.append(head, input);
  return { el: wrap, setValue };
}

const sliderSyncCallbacks: Array<(spec: SceneSpec) => void> = [];
const controlElements = new Map<ControlKey, HTMLElement>([['pointerLens', lensControlEl]]);

for (const cfg of sliderConfigs) {
  const ctrl = createSliderControl({
    label: cfg.label,
    min: cfg.min,
    max: cfg.max,
    step: cfg.step,
    initialValue: cfg.min,
    format: cfg.format,
    onInput: (num) => {
      runSafe(() => {
        const selected = getSelectedArtboard(project);
        const nextOverrides = mergePartialSpec(selected.overrides, cfg.apply(num));
        const nextItem = { ...selected, overrides: nextOverrides };
        const rt = getRuntime(selected.id);
        // Validate spec eagerly before committing state
        resolveArtboardSpec(nextItem, rt?.mediaCanvas ?? document.createElement('canvas'));
        project = updateArtboard(project, selected.id, { overrides: nextOverrides });
        scheduleProjectSave();
        if (!isPlaying) renderArtboard(nextItem, 0);
      });
    },
  });
  ctrl.el.dataset.controlKey = cfg.key;
  controlElements.set(cfg.key, ctrl.el);
  sliderSyncCallbacks.push((spec) => ctrl.setValue(cfg.get(spec)));
  slidersHost.append(ctrl.el);
}

const designMenuButtons = new Map<string, HTMLButtonElement>();
const designChipButtons = new Map<string, HTMLButtonElement>();

function setDesignMenuOpen(open: boolean): void {
  designMenuEl.hidden = !open;
  designMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

for (const design of designs) {
  const menuItem = document.createElement('button');
  menuItem.type = 'button';
  menuItem.role = 'menuitem';
  menuItem.className = 'design-menu-item';
  menuItem.dataset.designId = design.id;

  const titleSpan = document.createElement('span');
  titleSpan.textContent = design.name;
  const tagSpan = document.createElement('span');
  tagSpan.className = 'design-kind-tag';
  tagSpan.textContent =
    design.badge ?? (design.kind === 'canvas' ? '2D' : design.kind.toUpperCase());
  menuItem.append(titleSpan, tagSpan);
  menuItem.addEventListener('click', () => {
    setDesignMenuOpen(false);
    selectDesignOnSelectedArtboard(design);
  });
  designMenuEl.append(menuItem);
  designMenuButtons.set(design.id, menuItem);

  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip-btn';
  chip.dataset.designId = design.id;
  chip.textContent = design.name;
  chip.title = design.description;
  chip.addEventListener('click', () => selectDesignOnSelectedArtboard(design));
  designListEl.append(chip);
  designChipButtons.set(design.id, chip);
}

function renderDesignParamsUi(item: ArtboardItem, design: DesignDefinition): void {
  designParamsHost.replaceChildren();
  const params = design.params;
  if (!params || params.length === 0) {
    designParamsHost.hidden = true;
    return;
  }
  designParamsHost.hidden = false;

  for (const param of params) {
    const val = item.params[param.key] ?? param.defaultValue;
    const ctrl = createSliderControl({
      label: param.label,
      min: param.min,
      max: param.max,
      step: param.step,
      initialValue: val,
      format: param.format,
      onInput: (num) => {
        runSafe(() => {
          const cur = getSelectedArtboard(project);
          const nextParams = { ...cur.params, [param.key]: num };
          project = updateArtboard(project, cur.id, { params: nextParams });
          scheduleProjectSave();
          if (!isPlaying) {
            const updated = getSelectedArtboard(project);
            renderArtboard(updated, 0);
          }
        });
      },
    });
    designParamsHost.append(ctrl.el);
  }
}

function renderStyleParamsUi(spec: SceneSpec): void {
  styleParamsHost.replaceChildren();
  const activeStyle = getStyleById(spec.view);
  if (!activeStyle || activeStyle.params.length === 0) {
    styleParamsHost.hidden = true;
    return;
  }
  styleParamsHost.hidden = false;

  const activeValues = spec.styles[activeStyle.id] ?? {};
  for (const param of activeStyle.params) {
    const val = activeValues[param.key] ?? param.defaultValue;
    const ctrl = createSliderControl({
      label: param.label,
      min: param.min,
      max: param.max,
      step: param.step,
      initialValue: val,
      format: param.format,
      onInput: (num) => {
        runSafe(() => {
          const cur = getSelectedArtboard(project);
          const nextOverrides = mergePartialSpec(cur.overrides, {
            styles: { [activeStyle.id]: { [param.key]: num } },
          });
          const nextItem = { ...cur, overrides: nextOverrides };
          const rt = getRuntime(cur.id);
          resolveArtboardSpec(nextItem, rt?.mediaCanvas ?? document.createElement('canvas'));
          project = updateArtboard(project, cur.id, { overrides: nextOverrides });
          scheduleProjectSave();
          if (!isPlaying) renderArtboard(nextItem, 0);
        });
      },
    });
    styleParamsHost.append(ctrl.el);
  }
}

function syncProjectPanelUi(): void {
  const count = project.artboards.length;
  projectCountEl.textContent = `${count} ${count === 1 ? 'artboard' : 'artboards'}`;
  projectDelBtn.disabled = count <= 1;
  exportBoardPngBtn.hidden = count <= 1;

  artboardListEl.replaceChildren();
  for (const item of project.artboards) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'artboard-row';
    row.classList.toggle('active', item.id === project.selectedId);
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', item.id === project.selectedId ? 'true' : 'false');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'artboard-row-name';
    nameSpan.textContent = item.name;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'artboard-row-meta';
    metaSpan.textContent = `${item.view.toUpperCase()} · ${item.width}×${item.height}`;

    row.append(nameSpan, metaSpan);
    row.addEventListener('click', () => {
      project = selectArtboard(project, item.id, true);
      syncAllUiAfterProjectChange();
      scheduleProjectSave();
      if (!isPlaying) renderAllVisible(0);
    });
    artboardListEl.append(row);
  }
}

function syncSelectedArtboardControls(): void {
  const selected = getSelectedArtboard(project);
  const design = getDesignForItem(selected);
  const rt = getRuntime(selected.id);
  const spec = resolveArtboardSpec(selected, rt?.mediaCanvas ?? document.createElement('canvas'));

  const foundIdx = selected.externalSource
    ? -1
    : designs.findIndex((d) => d.id === design.id);
  designCurrentNameEl.textContent = selected.externalSource ? selected.name : design.name;
  designCurrentIdxEl.textContent =
    foundIdx >= 0 ? `${foundIdx + 1}/${designs.length}` : (design.badge ?? 'EXT');
  designDescEl.textContent = design.description;

  for (const [id, btn] of designMenuButtons) {
    btn.classList.toggle('active', !selected.externalSource && id === design.id);
  }
  for (const [id, btn] of designChipButtons) {
    btn.classList.toggle('active', !selected.externalSource && id === design.id);
  }

  renderDesignParamsUi(selected, design);
  renderStyleParamsUi(spec);

  lensSelect.value = spec.routing.lensMode;
  for (const btn of viewButtons) {
    btn.classList.toggle('active', btn.dataset.view === spec.view);
  }
  for (const sync of sliderSyncCallbacks) sync(spec);

  const relevant = getRelevantControls(spec.view, design.kind);
  for (const [key, el] of controlElements) {
    el.hidden = !relevant.has(key);
  }
}

function syncAllUiAfterProjectChange(): void {
  renderViewportChrome();
  syncProjectPanelUi();
  syncSelectedArtboardControls();
}

function fitAllArtboards(): void {
  const { width: vw, height: vh } = getViewportSize();
  camera = fitBoundsToCamera(
    getProjectBounds(project),
    vw,
    vh,
    project.artboards.length > 1 ? 64 : 48,
    128
  );
  renderViewportChrome();
  if (!isPlaying) renderAllVisible(0);
}

function addNextDesignArtboard(): void {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    const curIdx = Math.max(0, designs.findIndex((d) => d.id === selected.designId));
    const nextDesign = designs[(curIdx + 1) % designs.length];
    sizeFromDesignDefault = false;
    project = addArtboard(project, nextDesign);
    const { width: vw, height: vh } = getViewportSize();
    camera = fitBoundsToCamera(getProjectBounds(project), vw, vh, 64, 128);
    syncAllUiAfterProjectChange();
    scheduleProjectSave();
    if (!isPlaying) renderAllVisible(0);
  });
}

function duplicateSelectedArtboard(): void {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    sizeFromDesignDefault = false;
    project = duplicateArtboard(project, selected.id);
    const { width: vw, height: vh } = getViewportSize();
    camera = fitBoundsToCamera(getProjectBounds(project), vw, vh, 64, 128);
    syncAllUiAfterProjectChange();
    scheduleProjectSave();
    if (!isPlaying) renderAllVisible(0);
  });
}

function deleteSelectedArtboard(): void {
  runSafe(() => {
    if (project.artboards.length <= 1) return;
    const selected = getSelectedArtboard(project);
    project = removeArtboard(project, selected.id);
    const { width: vw, height: vh } = getViewportSize();
    if (project.artboards.length > 1) {
      camera = fitBoundsToCamera(getProjectBounds(project), vw, vh, 64, 128);
    }
    syncAllUiAfterProjectChange();
    scheduleProjectSave();
    if (!isPlaying) renderAllVisible(0);
  });
}

function selectDesignOnSelectedArtboard(design: DesignDefinition): void {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    const nextParams = getDefaultParamValues(design);
    const nextView = design.defaultView ?? selected.view;

    let nextWidth = selected.width;
    let nextHeight = selected.height;
    let nextCustomSize = selected.customSize;
    const { width: vw, height: vh } = getViewportSize();

    if (project.artboards.length === 1) {
      if (design.defaultSize) {
        nextWidth = Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.width));
        nextHeight = Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.height));
        nextCustomSize = true;
        sizeFromDesignDefault = true;
      } else if (sizeFromDesignDefault) {
        nextWidth = Math.max(MIN_ASSET_SIZE, Math.round(vw));
        nextHeight = Math.max(MIN_ASSET_SIZE, Math.round(vh));
        nextCustomSize = false;
        sizeFromDesignDefault = false;
        camera = { zoom: 1, panX: 0, panY: 0 };
      }
    } else if (design.defaultSize) {
      nextWidth = Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.width));
      nextHeight = Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.height));
      nextCustomSize = true;
    }

    const candidateItem: ArtboardItem = {
      ...selected,
      name: design.name,
      designId: design.id,
      externalSource: undefined,
      view: nextView,
      params: nextParams,
      overrides: {},
      width: nextWidth,
      height: nextHeight,
      customSize: nextCustomSize,
    };
    const rt = getRuntime(selected.id);
    // Validate candidate shader/spec cleanly before applying
    resolveArtboardSpec(candidateItem, rt?.mediaCanvas ?? document.createElement('canvas'));

    project = updateArtboard(project, selected.id, {
      name: candidateItem.name,
      designId: candidateItem.designId,
      externalSource: undefined,
      view: candidateItem.view,
      params: candidateItem.params,
      overrides: candidateItem.overrides,
      width: candidateItem.width,
      height: candidateItem.height,
      customSize: candidateItem.customSize,
      ...(project.artboards.length === 1 && !nextCustomSize ? { x: 0, y: 0 } : {}),
    });

    if (project.artboards.length === 1 && design.defaultSize) {
      camera = fitBoundsToCamera(getProjectBounds(project), vw, vh, 48, 120);
    }

    syncAllUiAfterProjectChange();
    scheduleProjectSave();
    renderAllVisible(0);

    if (project.artboards.length === 1) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('designs');
        url.searchParams.set('design', design.id);
        if (isPlaying) url.searchParams.delete('t');
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Ignore History API restrictions
      }
    }
  });
}

function setActiveView(view: ViewMode): void {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    project = updateArtboard(project, selected.id, { view });
    syncProjectPanelUi();
    syncSelectedArtboardControls();
    scheduleProjectSave();
    if (!isPlaying) renderArtboard(getSelectedArtboard(project), 0);
  });
}

function stepDesign(delta: number): void {
  if (designs.length === 0) return;
  const selected = getSelectedArtboard(project);
  const idx = Math.max(0, designs.findIndex((d) => d.id === selected.designId));
  const nextIdx = (idx + delta + designs.length) % designs.length;
  selectDesignOnSelectedArtboard(designs[nextIdx]);
}

// Event wiring
for (const btn of viewButtons) {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view as ViewMode | undefined;
    if (view) setActiveView(view);
  });
}

togglePlayBtn.addEventListener('click', () => setPlayState(!isPlaying));
toggleDrawerBtn.addEventListener('click', () => {
  const open = drawerEl.hidden;
  drawerEl.hidden = !open;
  toggleDrawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
});

designPrevBtn.addEventListener('click', () => stepDesign(-1));
designNextBtn.addEventListener('click', () => stepDesign(1));
designMenuBtn.addEventListener('click', () => setDesignMenuOpen(designMenuEl.hidden));

window.addEventListener('pointerdown', (e) => {
  if (designMenuEl.hidden) return;
  const target = e.target as HTMLElement | null;
  if (!target?.closest('#design-menu, #design-menu-btn')) {
    setDesignMenuOpen(false);
  }
});

projectAddBtn.addEventListener('click', addNextDesignArtboard);
assetAddBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  addNextDesignArtboard();
});

projectDupBtn.addEventListener('click', duplicateSelectedArtboard);
assetDupBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  duplicateSelectedArtboard();
});

projectDelBtn.addEventListener('click', deleteSelectedArtboard);
assetDelBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  deleteSelectedArtboard();
});

projectFitBtn.addEventListener('click', fitAllArtboards);
assetFitBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (project.artboards.length > 1) {
    fitAllArtboards();
    return;
  }
  sizeFromDesignDefault = false;
  const { width: vw, height: vh } = getViewportSize();
  const selected = getSelectedArtboard(project);
  project = updateArtboard(project, selected.id, {
    x: 0,
    y: 0,
    width: Math.max(MIN_ASSET_SIZE, Math.round(vw)),
    height: Math.max(MIN_ASSET_SIZE, Math.round(vh)),
    customSize: false,
  });
  camera = { zoom: 1, panX: 0, panY: 0 };
  syncAllUiAfterProjectChange();
  scheduleProjectSave();
  if (!isPlaying) renderAllVisible(0);
});

lensSelect.addEventListener('change', () => {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    const nextOverrides = mergePartialSpec(selected.overrides, {
      routing: { lensMode: lensSelect.value as PointerLensMode },
    });
    project = updateArtboard(project, selected.id, { overrides: nextOverrides });
    scheduleProjectSave();
    if (!isPlaying) renderArtboard(getSelectedArtboard(project), 0);
  });
});

resetBtn.addEventListener('click', () => {
  runSafe(() => {
    const selected = getSelectedArtboard(project);
    const design = getDesignForItem(selected);
    project = updateArtboard(project, selected.id, {
      params: getDefaultParamValues(design),
      overrides: {},
    });
    syncSelectedArtboardControls();
    scheduleProjectSave();
    if (!isPlaying) renderArtboard(getSelectedArtboard(project), 0);
  });
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === '1') setActiveView('amalgamation');
  else if (e.key === '2') setActiveView('ascii');
  else if (e.key === '3') setActiveView('pixel');
  else if (e.key === '4') setActiveView('crt');
  else if (e.key >= '5' && e.key <= '9') {
    const styleIdx = Number(e.key) - 5;
    if (styleIdx < pluggableStyles.length) {
      setActiveView(pluggableStyles[styleIdx].id as ViewMode);
    }
  }
  else if (e.key === '[') stepDesign(-1);
  else if (e.key === ']') stepDesign(1);
  else if (e.key.toLowerCase() === 'f') fitAllArtboards();
  else if (e.key === 'Escape' && !designMenuEl.hidden) setDesignMenuOpen(false);
  else if (e.key === '+' || e.key === '=') applyZoom(1.25, false);
  else if (e.key === '-' || e.key === '_') applyZoom(1 / 1.25, false);
  else if (e.key === '0') zoomResetBtn.click();
  else if (e.key === ' ') {
    e.preventDefault();
    togglePlayBtn.click();
  } else if (e.key.toLowerCase() === 'h') {
    toggleDrawerBtn.click();
  }
});

// Exports
let activeWebmSession: WebmExportSession | null = null;
let exportBusy = false;

function setExportStatus(message: string | null): void {
  if (!message) {
    exportStatusEl.textContent = '';
    exportStatusEl.hidden = true;
    return;
  }
  exportStatusEl.textContent = message;
  exportStatusEl.hidden = false;
}

function setExportBusy(busy: boolean, recording = false): void {
  exportBusy = busy;
  exportPngBtn.disabled = busy;
  exportTxtBtn.disabled = busy;
  exportBoardPngBtn.disabled = busy;
  exportSizePresetEl.disabled = busy;
  exportWidthInput.disabled = busy;
  exportHeightInput.disabled = busy;
  exportWebmBtn.disabled = busy && !recording;
  exportWebmBtn.classList.toggle('recording', recording);
  if (!recording) {
    exportWebmBtn.textContent = 'WebM';
  }
}

exportSizePresetEl.addEventListener('change', () => {
  if (exportSizePresetEl.value === 'custom') {
    const selected = getSelectedArtboard(project);
    exportWidthInput.value = String(selected.width);
    exportHeightInput.value = String(selected.height);
  }
  syncExportSizeReadout();
});

exportWidthInput.addEventListener('input', syncExportSizeReadout);
exportHeightInput.addEventListener('input', syncExportSizeReadout);

function resolveExportForItem(item: ArtboardItem): { spec: SceneSpec; hooks: ExportHooks } {
  const design = getDesignForItem(item);
  const rt = getRuntime(item.id);
  const spec = resolveArtboardSpec(item, rt?.mediaCanvas ?? document.createElement('canvas'));
  return {
    spec,
    hooks: {
      designId: design.id,
      renderCanvas: design.renderCanvas,
      params: { ...item.params },
    },
  };
}

exportPngBtn.addEventListener('click', async () => {
  if (exportBusy) return;
  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    const selected = getSelectedArtboard(project);
    const { spec, hooks } = resolveExportForItem(selected);
    setExportBusy(true, false);
    setExportStatus(`Rendering clean PNG (${width}×${height})...`);
    const result = await exportArtboardPng(sharedRenderer, spec, projectTime, width, height, hooks);
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename}`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    setExportBusy(false, false);
    if (!isPlaying) renderAllVisible(0);
  }
});

exportTxtBtn.addEventListener('click', () => {
  if (exportBusy) return;
  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    const selected = getSelectedArtboard(project);
    const { spec, hooks } = resolveExportForItem(selected);
    setExportBusy(true, false);
    setExportStatus(`Extracting ASCII (${width}×${height})...`);
    const result = exportArtboardAsciiTxt(sharedRenderer, spec, projectTime, width, height, hooks);
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename} (${result.cols}×${result.rows} chars)`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    setExportBusy(false, false);
    if (!isPlaying) renderAllVisible(0);
  }
});

exportWebmBtn.addEventListener('click', async () => {
  if (activeWebmSession) {
    activeWebmSession.stop();
    return;
  }
  if (exportBusy) return;

  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    const selected = getSelectedArtboard(project);
    const { spec, hooks } = resolveExportForItem(selected);
    setExportBusy(true, true);
    exportWebmBtn.textContent = 'Stop (0.0s)';
    setExportStatus(`Recording WebM (${width}×${height})...`);

    const session = startArtboardWebmExport(
      spec,
      projectTime,
      width,
      height,
      4000,
      (elapsedMs, totalMs) => {
        const rem = Math.max(0, (totalMs - elapsedMs) / 1000).toFixed(1);
        exportWebmBtn.textContent = `Stop (${rem}s)`;
      },
      hooks
    );
    activeWebmSession = session;

    const result = await session.promise;
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename} (${(result.durationMs / 1000).toFixed(1)}s)`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    activeWebmSession = null;
    setExportBusy(false, false);
  }
});

exportBoardPngBtn.addEventListener('click', async () => {
  if (exportBusy) return;
  try {
    clearError();
    setExportBusy(true, false);
    setExportStatus('Rendering full project board PNG...');
    const result = await exportProjectBoardPng(
      sharedRenderer,
      project,
      projectTime,
      (item) => resolveExportForItem(item)
    );
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename}`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    setExportBusy(false, false);
    if (!isPlaying) renderAllVisible(0);
  }
});

copyProjectJsonBtn.addEventListener('click', async () => {
  try {
    clearError();
    const json = serializeProject(project);
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(json);
      setExportStatus(`Copied project JSON (${project.artboards.length} artboards)`);
    } else {
      setExportStatus(`Project JSON ready (${json.length} chars)`);
    }
  } catch (err) {
    showError(err);
  }
});

copyCliCmdBtn.addEventListener('click', async () => {
  try {
    clearError();
    const selected = getSelectedArtboard(project);
    const { width, height } = getResolvedExportDims();
    const cmd = buildCliRenderCommand(selected, {
      projectFile: syncActive ? syncedProjectFileName : undefined,
      width,
      height,
      time: projectTime > 0 ? projectTime : undefined,
    });
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cmd);
      setExportStatus(`Copied CLI: ${cmd}`);
    } else {
      setExportStatus(cmd);
    }
  } catch (err) {
    showError(err);
  }
});

function adoptRemoteProject(remoteProj: ProjectSpec, nextRev: number, fitCameraOnLoad: boolean): void {
  const prevCount = project.artboards.length;
  const prevIds = project.artboards.map((a) => a.id).join('|');
  applyingRemote = true;
  try {
    localRev = Math.max(localRev, nextRev);
    syncActive = true;
    projectSyncBadgeEl.hidden = false;
    sizeFromDesignDefault = false;
    project = remoteProj;

    const nextIds = remoteProj.artboards.map((a) => a.id).join('|');
    if (fitCameraOnLoad || remoteProj.artboards.length !== prevCount || nextIds !== prevIds) {
      const { width: vw, height: vh } = getViewportSize();
      if (remoteProj.artboards.length > 1 || getSelectedArtboard(remoteProj).customSize) {
        camera = fitBoundsToCamera(
          getProjectBounds(remoteProj),
          vw,
          vh,
          remoteProj.artboards.length > 1 ? 64 : 48,
          128
        );
      } else {
        camera = { zoom: 1, panX: 0, panY: 0 };
      }
    }

    syncAllUiAfterProjectChange();
    if (!isPlaying) renderAllVisible(0);
  } finally {
    applyingRemote = false;
  }
}

async function initLiveProjectSync(): Promise<void> {
  if (urlPreview.sync === false || urlPreview.designId || urlPreview.designIds) return;

  try {
    const res = await fetch('/api/project', { cache: 'no-store' });
    if (res.ok) {
      const payload = (await res.json()) as {
        ok?: boolean;
        exists?: boolean;
        rev?: number;
        projectPath?: string;
        project?: unknown;
      };
      if (payload.projectPath) {
        syncedProjectFileName = payload.projectPath.split(/[\\/]/).pop() || 'project.json';
      }
      if (payload.exists && payload.project) {
        adoptRemoteProject(parseProjectSpec(payload.project), payload.rev ?? 1, true);
      }
    }
  } catch {
    // Local project API not active (e.g. static bundle host)
    return;
  }

  if (typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/events');
  es.addEventListener('project-updated', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent<string>).data) as {
        rev?: number;
        clientId?: string;
        projectPath?: string;
        project?: unknown;
      };
      if (data.clientId === syncClientId) return;
      if (typeof data.rev === 'number' && data.rev <= localRev) return;
      if (data.projectPath) {
        syncedProjectFileName = data.projectPath.split(/[\\/]/).pop() || syncedProjectFileName;
      }
      if (data.project) {
        clearError();
        adoptRemoteProject(parseProjectSpec(data.project), data.rev ?? localRev + 1, false);
      }
    } catch (err) {
      showError(err);
    }
  });
  es.addEventListener('project-cleared', () => {
    syncActive = false;
    projectSyncBadgeEl.hidden = true;
  });
  es.addEventListener('asset-updated', () => {
    invalidateExternalGlslCache();
    if (!isPlaying) renderAllVisible(0);
  });
  es.addEventListener('project-error', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent<string>).data) as { error?: string };
      if (data.error) showError(data.error);
    } catch {
      // Ignore malformed error event
    }
  });
}

window.addEventListener('pixciirt:media-ready', () => {
  if (!isPlaying) {
    renderAllVisible(0);
  }
});

// Boot state & animation loop
if (urlPreview.controlsOpen) {
  drawerEl.hidden = false;
  toggleDrawerBtn.setAttribute('aria-expanded', 'true');
}
setPlayState(isPlaying);
syncAllUiAfterProjectChange();
renderAllVisible(0);
void initLiveProjectSync();

if (bootNotices.length > 0) {
  showError(bootNotices.join('\n'));
}

let lastTimestamp: number | null = null;
function tick(now: number): void {
  const dt =
    lastTimestamp === null ? 1 / 60 : Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
  const frameMs = lastTimestamp === null ? 16.67 : Math.max(0.1, now - lastTimestamp);
  lastTimestamp = now;

  if (isPlaying) {
    projectTime += dt;
    for (const rt of runtimes.values()) {
      decayArtboardPointerState(rt.pointer, dt);
    }
    renderAllVisible(dt, frameMs);
  }

  window.requestAnimationFrame(tick);
}

window.requestAnimationFrame(tick);
}
