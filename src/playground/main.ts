import { getAllDesigns, getDefaultDesign, getDesignById } from '../designs/registry';
import {
  DesignDefinition,
  buildDesignSpec,
  clampParamValues,
  getDefaultParamValues,
} from '../designs/types';
import {
  AmalgamationEngine,
  PartialSceneSpec,
  PinnedCell,
  PointerLensMode,
  SceneSpec,
  ViewMode,
  createAmalgamationEngine,
} from '../engine/index';
import { ControlKey, getRelevantControls } from './controls';
import { ExportSizePreset, resolveExportDimensions } from './export-utils';
import {
  ExportHooks,
  WebmExportSession,
  exportCleanAsciiTxt,
  exportCleanPng,
  startCleanWebmExport,
  triggerBlobDownload,
} from './exporter';
import { parsePreviewParams } from './preview-params';
import {
  ResizeHandle,
  ViewportState,
  applyAssetResize,
  applyFixedAssetSize,
  createInitialViewport,
  getAssetScreenRect,
  isCanvasMode,
  moveAsset,
  panViewport,
  resetAssetToViewport,
  resetZoomAndPan,
  syncViewportResize,
  zoomAtPoint,
} from './viewport';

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

const stageEl = document.getElementById('stage') as HTMLElement;
const backdropEl = document.getElementById('canvas-backdrop') as HTMLDivElement;
const worldLayerEl = document.getElementById('world-layer') as HTMLDivElement;
const assetFrameEl = document.getElementById('asset-frame') as HTMLDivElement;
const assetChromeEl = document.getElementById('asset-chrome') as HTMLDivElement;
const assetOutlineEl = document.getElementById('asset-outline') as HTMLDivElement;
const assetHeaderEl = document.getElementById('asset-header') as HTMLDivElement;
const assetDimsEl = document.getElementById('asset-dims') as HTMLSpanElement;
const assetFitBtn = document.getElementById('asset-fit-btn') as HTMLButtonElement;
const handleEls = Array.from(document.querySelectorAll<HTMLDivElement>('.resize-handle'));

const canvas = document.getElementById('compositor-canvas') as HTMLCanvasElement;
const errorBanner = document.getElementById('error-banner') as HTMLDivElement;
const togglePlayBtn = document.getElementById('toggle-play') as HTMLButtonElement;
const toggleDrawerBtn = document.getElementById('toggle-drawer') as HTMLButtonElement;
const drawerEl = document.getElementById('controls-drawer') as HTMLElement;
const designPrevBtn = document.getElementById('design-prev') as HTMLButtonElement;
const designNextBtn = document.getElementById('design-next') as HTMLButtonElement;
const designMenuBtn = document.getElementById('design-menu-btn') as HTMLButtonElement;
const designCurrentNameEl = document.getElementById('design-current-name') as HTMLSpanElement;
const designCurrentIdxEl = document.getElementById('design-current-idx') as HTMLSpanElement;
const designMenuEl = document.getElementById('design-menu') as HTMLDivElement;
const designListEl = document.getElementById('design-list') as HTMLDivElement;
const designDescEl = document.getElementById('design-desc') as HTMLDivElement;
const designParamsHost = document.getElementById('design-params-host') as HTMLDivElement;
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
const exportStatusEl = document.getElementById('export-status') as HTMLDivElement;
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

function getViewportSize(): { width: number; height: number } {
  return {
    width: Math.max(1, stageEl.clientWidth || window.innerWidth),
    height: Math.max(1, stageEl.clientHeight || window.innerHeight),
  };
}

let viewport: ViewportState = (() => {
  const { width, height } = getViewportSize();
  return createInitialViewport(width, height);
})();

function renderViewportChrome(): void {
  const { width: vw, height: vh } = getViewportSize();
  const canvasActive = isCanvasMode(viewport);

  stageEl.classList.toggle('canvas-mode', canvasActive);
  worldLayerEl.style.transform = `translate3d(${viewport.panX}px, ${viewport.panY}px, 0) scale(${viewport.zoom})`;

  assetFrameEl.style.width = `${viewport.assetWidth}px`;
  assetFrameEl.style.height = `${viewport.assetHeight}px`;
  assetFrameEl.style.transform = `translate3d(${viewport.assetX - viewport.assetWidth * 0.5}px, ${viewport.assetY - viewport.assetHeight * 0.5}px, 0)`;

  if (canvasActive) {
    const gridPx = Math.max(12, Math.min(80, 32 * viewport.zoom));
    const offsetX = vw * 0.5 + viewport.panX;
    const offsetY = vh * 0.5 + viewport.panY;
    backdropEl.style.backgroundSize = `${gridPx}px ${gridPx}px`;
    backdropEl.style.backgroundPosition = `${offsetX}px ${offsetY}px`;
  }

  zoomResetBtn.textContent = `${Math.round(viewport.zoom * 100)}%`;
  syncExportSizeReadout();

  assetChromeEl.hidden = !canvasActive;
  if (!canvasActive) return;

  const rect = getAssetScreenRect(viewport, vw, vh);
  assetOutlineEl.style.left = `${rect.left}px`;
  assetOutlineEl.style.top = `${rect.top}px`;
  assetOutlineEl.style.width = `${rect.width}px`;
  assetOutlineEl.style.height = `${rect.height}px`;

  const headerTop = rect.top > 36 ? rect.top - 28 : rect.top + 8;
  const headerLeft = Math.max(8, Math.min(vw - 170, rect.left));
  assetHeaderEl.style.left = `${headerLeft}px`;
  assetHeaderEl.style.top = `${headerTop}px`;

  assetDimsEl.textContent = `${viewport.assetWidth}×${viewport.assetHeight}`;
  assetFitBtn.hidden = !viewport.customSize;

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

function getResolvedExportDims(): { width: number; height: number } {
  const preset = exportSizePresetEl.value as ExportSizePreset;
  return resolveExportDimensions(
    preset,
    viewport.assetWidth,
    viewport.assetHeight,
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

const designs = getAllDesigns();
const urlPreview = parsePreviewParams(window.location.search);
const bootNotices = [...urlPreview.warnings];

let activeDesign: DesignDefinition = (() => {
  if (urlPreview.designId) {
    const found = getDesignById(urlPreview.designId);
    if (found) return found;
    bootNotices.push(`Unknown design "${urlPreview.designId}", loaded default design.`);
  }
  return getDefaultDesign();
})();

const designMenuButtons = new Map<string, HTMLButtonElement>();
const designChipButtons = new Map<string, HTMLButtonElement>();

function setDesignMenuOpen(open: boolean): void {
  designMenuEl.hidden = !open;
  designMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function syncDesignSelectionUi(): void {
  const idx = Math.max(0, designs.findIndex((d) => d.id === activeDesign.id));
  designCurrentNameEl.textContent = activeDesign.name;
  designCurrentIdxEl.textContent = `${idx + 1}/${designs.length}`;
  designDescEl.textContent = activeDesign.description;
  for (const [id, btn] of designMenuButtons) {
    btn.classList.toggle('active', id === activeDesign.id);
  }
  for (const [id, btn] of designChipButtons) {
    btn.classList.toggle('active', id === activeDesign.id);
  }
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
    selectDesign(design);
  });
  designMenuEl.append(menuItem);
  designMenuButtons.set(design.id, menuItem);

  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip-btn';
  chip.dataset.designId = design.id;
  chip.textContent = design.name;
  chip.title = design.description;
  chip.addEventListener('click', () => selectDesign(design));
  designListEl.append(chip);
  designChipButtons.set(design.id, chip);
}
syncDesignSelectionUi();

let activeParams = clampParamValues(activeDesign, urlPreview.params);
const hudEnabled = urlPreview.hud;
const canvas2dSource = document.createElement('canvas');
const canvas2dCtx = canvas2dSource.getContext('2d');
let sizeFromDesignDefault = false;

if (urlPreview.width !== undefined || urlPreview.height !== undefined) {
  const { width: vw, height: vh } = getViewportSize();
  viewport = applyFixedAssetSize(
    viewport,
    urlPreview.width ?? vw,
    urlPreview.height ?? vh,
    vw,
    vh
  );
} else if (activeDesign.defaultSize) {
  const { width: vw, height: vh } = getViewportSize();
  viewport = applyFixedAssetSize(
    viewport,
    activeDesign.defaultSize.width,
    activeDesign.defaultSize.height,
    vw,
    vh
  );
  sizeFromDesignDefault = true;
}

// Ensure initial layout dimensions exist before initializing WebGL2 FBOs
renderViewportChrome();

const initialSpec = buildDesignSpec(activeDesign, activeParams, {
  viewOverride: urlPreview.view,
  mediaCanvas: canvas2dSource,
});

let engine: AmalgamationEngine | null = null;
const liveEngine = createAmalgamationEngine(canvas, initialSpec, {
  initialTime: urlPreview.time,
  onBeforeRender: (info) => {
    if (activeDesign.kind !== 'canvas' || !activeDesign.renderCanvas || !canvas2dCtx) return;
    if (canvas2dSource.width !== info.width || canvas2dSource.height !== info.height) {
      canvas2dSource.width = info.width;
      canvas2dSource.height = info.height;
    }
    const palette = engine ? engine.getSpec().palette : initialSpec.palette;
    activeDesign.renderCanvas({
      ctx: canvas2dCtx,
      width: info.width,
      height: info.height,
      time: info.time,
      dt: info.dt,
      pointer: info.pointer,
      params: activeParams,
      palette,
    });
  },
});
engine = liveEngine;

let isPlaying = urlPreview.autoplay ?? true;

function setPlayState(playing: boolean): void {
  isPlaying = playing;
  if (playing) {
    liveEngine.start();
    togglePlayBtn.textContent = 'Pause';
    togglePlayBtn.setAttribute('aria-pressed', 'true');
  } else {
    liveEngine.stop();
    togglePlayBtn.textContent = 'Play';
    togglePlayBtn.setAttribute('aria-pressed', 'false');
  }
}

setPlayState(isPlaying);

if (urlPreview.controlsOpen) {
  drawerEl.hidden = false;
  toggleDrawerBtn.setAttribute('aria-expanded', 'true');
}

let hoverCell: { col: number; row: number } | null = null;

function pushTextLine(
  out: PinnedCell[],
  col: number,
  row: number,
  text: string,
  color: string
): void {
  for (let i = 0; i < text.length; i++) {
    out.push({ col: col + i, row, ch: text[i], color });
  }
}

let lastHudKey = '';

function updatePinnedHud(): void {
  if (!hudEnabled) {
    if (lastHudKey !== '__off__') {
      lastHudKey = '__off__';
      liveEngine.setCells([]);
    }
    return;
  }

  const m = liveEngine.getMetrics();
  const spec = liveEngine.getSpec();

  if (activeDesign.pinnedCells) {
    const customCells = activeDesign.pinnedCells(m, spec);
    const customKey = JSON.stringify(customCells);
    if (customKey !== lastHudKey) {
      lastHudKey = customKey;
      liveEngine.setCells(customCells);
    }
    return;
  }

  const fpsStr = m.fps.toFixed(0).padStart(2, '0');
  const ptrKey = hoverCell ? `${hoverCell.col},${hoverCell.row}` : '--,--';
  const hudKey = `${activeDesign.id}|${spec.view}|${fpsStr}|${m.cols}x${m.rows}|${ptrKey}`;
  if (hudKey === lastHudKey) return;
  lastHudKey = hudKey;

  const cells: PinnedCell[] = [];
  const startCol = m.cols < 72 ? 1 : 2;
  const startRow = 1;

  pushTextLine(cells, startCol, startRow, `PIXCIIRT // ${spec.view.toUpperCase()}`, '#9effef');
  pushTextLine(
    cells,
    startCol,
    startRow + 1,
    `FPS ${fpsStr} | ${m.cols}x${m.rows}`,
    '#66d8c8'
  );
  const ptrText = hoverCell ? `PTR ${hoverCell.col},${hoverCell.row}` : 'PTR --,--';
  pushTextLine(cells, startCol, startRow + 2, ptrText, '#66d8c8');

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

  liveEngine.setCells(cells);
}

function applyZoom(factorOrTarget: number, isAbsolute: boolean, screenX?: number, screenY?: number): void {
  const { width: vw, height: vh } = getViewportSize();
  const sx = screenX ?? vw * 0.5;
  const sy = screenY ?? vh * 0.5;
  const nextZoom = isAbsolute ? factorOrTarget : viewport.zoom * factorOrTarget;
  viewport = zoomAtPoint(viewport, nextZoom, sx, sy, vw, vh);
  renderViewportChrome();
}

// Wheel zoom (unrestricted past 100% into canvas workspace; keep drawer scrolling intact)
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

// Panning (drag studio backdrop, or middle-mouse / Alt+drag anywhere)
let panSession: { pointerId: number; lastX: number; lastY: number } | null = null;

stageEl.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement | null;
  if (target?.closest('.design-bar, .design-menu, .top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header')) {
    return;
  }
  const onBackdrop = e.target === backdropEl && (e.button === 0 || e.button === 1);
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
  viewport = panViewport(viewport, dx, dy);
  renderViewportChrome();
});

function endPan(e: PointerEvent): void {
  if (!panSession || panSession.pointerId !== e.pointerId) return;
  panSession = null;
  stageEl.classList.remove('panning');
}
stageEl.addEventListener('pointerup', endPan);
stageEl.addEventListener('pointercancel', endPan);

// Asset resize handles
let resizeSession: {
  pointerId: number;
  handle: ResizeHandle;
  startX: number;
  startY: number;
  origin: ViewportState;
} | null = null;

for (const el of handleEls) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const handle = el.dataset.handle as ResizeHandle | undefined;
    if (!handle) return;
    e.preventDefault();
    e.stopPropagation();
    sizeFromDesignDefault = false;
    resizeSession = {
      pointerId: e.pointerId,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      origin: { ...viewport },
    };
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - resizeSession.startX;
    const dy = e.clientY - resizeSession.startY;
    viewport = applyAssetResize(resizeSession.origin, resizeSession.handle, dx, dy, e.shiftKey);
    renderViewportChrome();
    updatePinnedHud();
  });

  const endResize = (e: PointerEvent) => {
    if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
    resizeSession = null;
    updatePinnedHud();
  };
  el.addEventListener('pointerup', endResize);
  el.addEventListener('pointercancel', endResize);
}

// Asset header drag-to-move
let moveSession: { pointerId: number; lastX: number; lastY: number } | null = null;

assetHeaderEl.addEventListener('pointerdown', (e) => {
  const target = e.target as HTMLElement | null;
  if (target?.closest('#asset-fit-btn')) return;
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  sizeFromDesignDefault = false;
  moveSession = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
  assetHeaderEl.setPointerCapture(e.pointerId);
});

assetHeaderEl.addEventListener('pointermove', (e) => {
  if (!moveSession || moveSession.pointerId !== e.pointerId) return;
  e.stopPropagation();
  const dx = e.clientX - moveSession.lastX;
  const dy = e.clientY - moveSession.lastY;
  moveSession.lastX = e.clientX;
  moveSession.lastY = e.clientY;
  viewport = moveAsset(viewport, dx, dy);
  renderViewportChrome();
});

const endMove = (e: PointerEvent) => {
  if (!moveSession || moveSession.pointerId !== e.pointerId) return;
  moveSession = null;
};
assetHeaderEl.addEventListener('pointerup', endMove);
assetHeaderEl.addEventListener('pointercancel', endMove);

assetFitBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sizeFromDesignDefault = false;
  const { width, height } = getViewportSize();
  viewport = resetAssetToViewport(viewport, width, height);
  renderViewportChrome();
  updatePinnedHud();
});

// Two-finger touch pinch-zoom & pan on stage
const activeTouches = new Map<number, { x: number; y: number }>();
let lastPinch: { dist: number; cx: number; cy: number } | null = null;

stageEl.addEventListener(
  'touchstart',
  (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.design-bar, .design-menu, .top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header')) {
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
      viewport = panViewport(viewport, dx, dy);
      const { width: vw, height: vh } = getViewportSize();
      viewport = zoomAtPoint(viewport, viewport.zoom * (dist / Math.max(1, lastPinch.dist)), cx, cy, vw, vh);
      lastPinch = { dist, cx, cy };
      renderViewportChrome();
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

// Zoom bar buttons
zoomInBtn.addEventListener('click', () => applyZoom(1.25, false));
zoomOutBtn.addEventListener('click', () => applyZoom(1 / 1.25, false));
zoomResetBtn.addEventListener('click', () => {
  const { width, height } = getViewportSize();
  if (Math.abs(viewport.zoom - 1) < 0.01 && Math.hypot(viewport.panX, viewport.panY) < 2 && viewport.customSize) {
    viewport = resetAssetToViewport(viewport, width, height);
  } else {
    viewport = resetZoomAndPan(viewport);
  }
  renderViewportChrome();
  updatePinnedHud();
});

window.addEventListener('resize', () => {
  const { width, height } = getViewportSize();
  viewport = syncViewportResize(viewport, width, height);
  renderViewportChrome();
});

function runSafe(fn: () => void): void {
  try {
    clearError();
    fn();
  } catch (err) {
    showError(err);
  }
}

// Sliders & view controls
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

const sliderSyncCallbacks: Array<(spec: SceneSpec) => void> = [];
const controlElements = new Map<ControlKey, HTMLElement>([['pointerLens', lensControlEl]]);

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

for (const cfg of sliderConfigs) {
  const ctrl = createSliderControl({
    label: cfg.label,
    min: cfg.min,
    max: cfg.max,
    step: cfg.step,
    initialValue: cfg.get(initialSpec),
    format: cfg.format,
    onInput: (num) => {
      runSafe(() => {
        liveEngine.update(cfg.apply(num));
        if (cfg.key === 'asciiSize') {
          updatePinnedHud();
        }
      });
    },
  });
  ctrl.el.dataset.controlKey = cfg.key;
  controlElements.set(cfg.key, ctrl.el);
  sliderSyncCallbacks.push((spec) => ctrl.setValue(cfg.get(spec)));
  slidersHost.append(ctrl.el);
}

const designParamSetters = new Map<string, (value: number) => void>();

function applyGlslParamsUniforms(): void {
  if (activeDesign.kind !== 'glsl') return;
  const specSrc = liveEngine.getSpec().source;
  const designSrc = activeDesign.spec.source;
  const baseUniforms =
    designSrc && typeof designSrc === 'object' && 'type' in designSrc && designSrc.type === 'glsl'
      ? designSrc.uniforms ?? {}
      : {};
  if (specSrc.type !== 'glsl') return;
  liveEngine.update({
    source: {
      type: 'glsl',
      fragmentShader: specSrc.fragmentShader,
      uniforms: { ...baseUniforms, ...activeParams },
    },
  });
}

function renderDesignParamsUi(): void {
  designParamsHost.replaceChildren();
  designParamSetters.clear();
  const params = activeDesign.params;
  if (!params || params.length === 0) {
    designParamsHost.hidden = true;
    return;
  }
  designParamsHost.hidden = false;

  for (const param of params) {
    const val = activeParams[param.key] ?? param.defaultValue;
    const ctrl = createSliderControl({
      label: param.label,
      min: param.min,
      max: param.max,
      step: param.step,
      initialValue: val,
      format: param.format,
      onInput: (num) => {
        runSafe(() => {
          activeParams[param.key] = num;
          if (activeDesign.kind === 'glsl') {
            applyGlslParamsUniforms();
          } else if (activeDesign.kind === 'canvas' && !isPlaying) {
            liveEngine.step(0);
          }
        });
      },
    });
    designParamSetters.set(param.key, ctrl.setValue);
    designParamsHost.append(ctrl.el);
  }
}

function syncUiFromSpec(spec: SceneSpec): void {
  lensSelect.value = spec.routing.lensMode;
  for (const btn of viewButtons) {
    btn.classList.toggle('active', btn.dataset.view === spec.view);
  }
  for (const sync of sliderSyncCallbacks) sync(spec);
  syncControlVisibility(spec.view);
}

function syncControlVisibility(view = liveEngine.getSpec().view): void {
  const relevant = getRelevantControls(view, activeDesign.kind);
  for (const [key, el] of controlElements) {
    el.hidden = !relevant.has(key);
  }
}

function setActiveView(view: ViewMode): void {
  runSafe(() => {
    liveEngine.setView(view);
    for (const btn of viewButtons) {
      btn.classList.toggle('active', btn.dataset.view === view);
    }
    syncControlVisibility(view);
    updatePinnedHud();
  });
}

function selectDesign(design: DesignDefinition): void {
  runSafe(() => {
    const nextParams = getDefaultParamValues(design);
    const nextView = design.defaultView ?? liveEngine.getSpec().view;
    const nextSpec = buildDesignSpec(design, nextParams, {
      viewOverride: nextView,
      mediaCanvas: canvas2dSource,
    });

    const prevDesign = activeDesign;
    const prevParams = activeParams;
    activeDesign = design;
    activeParams = nextParams;

    try {
      liveEngine.update(nextSpec);
    } catch (err) {
      activeDesign = prevDesign;
      activeParams = prevParams;
      syncDesignSelectionUi();
      throw err;
    }

    syncDesignSelectionUi();
    if (design.defaultSize) {
      const { width: vw, height: vh } = getViewportSize();
      viewport = applyFixedAssetSize(
        viewport,
        design.defaultSize.width,
        design.defaultSize.height,
        vw,
        vh
      );
      sizeFromDesignDefault = true;
      renderViewportChrome();
    } else if (sizeFromDesignDefault) {
      const { width: vw, height: vh } = getViewportSize();
      viewport = resetZoomAndPan(resetAssetToViewport(viewport, vw, vh));
      sizeFromDesignDefault = false;
      renderViewportChrome();
    }

    renderDesignParamsUi();
    syncUiFromSpec(liveEngine.getSpec());
    if (!isPlaying) {
      liveEngine.step(0);
    }
    updatePinnedHud();

    try {
      const url = new URL(window.location.href);
      url.searchParams.set('design', design.id);
      if (isPlaying) url.searchParams.delete('t');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore History API restrictions if any
    }
  });
}

function stepDesign(delta: number): void {
  if (designs.length === 0) return;
  const idx = Math.max(0, designs.findIndex((d) => d.id === activeDesign.id));
  const nextIdx = (idx + delta + designs.length) % designs.length;
  selectDesign(designs[nextIdx]);
}

for (const btn of viewButtons) {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view as ViewMode | undefined;
    if (view) setActiveView(view);
  });
}

togglePlayBtn.addEventListener('click', () => {
  setPlayState(!isPlaying);
});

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

lensSelect.addEventListener('change', () => {
  runSafe(() => {
    liveEngine.update({ routing: { lensMode: lensSelect.value as PointerLensMode } });
  });
});

resetBtn.addEventListener('click', () => {
  runSafe(() => {
    const activeView = liveEngine.getSpec().view;
    activeParams = getDefaultParamValues(activeDesign);
    const nextSpec = buildDesignSpec(activeDesign, activeParams, {
      viewOverride: activeView,
      mediaCanvas: canvas2dSource,
    });
    liveEngine.update(nextSpec);
    const resolvedSpec = liveEngine.getSpec();
    for (const [key, setValue] of designParamSetters) {
      setValue(activeParams[key] ?? 0);
    }
    syncUiFromSpec(resolvedSpec);
    if (!isPlaying) {
      liveEngine.step(0);
    }
    updatePinnedHud();
  });
});

canvas.addEventListener('pointermove', (e) => {
  if (panSession || resizeSession || moveSession) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const localX = ((e.clientX - rect.left) / rect.width) * (canvas.clientWidth || rect.width);
  const localY = ((e.clientY - rect.top) / rect.height) * (canvas.clientHeight || rect.height);
  const nextCell = liveEngine.screenToCell(localX, localY);
  if (hoverCell && hoverCell.col === nextCell.col && hoverCell.row === nextCell.row) return;
  hoverCell = nextCell;
  updatePinnedHud();
});

canvas.addEventListener('pointerleave', () => {
  hoverCell = null;
  updatePinnedHud();
});

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === '1') setActiveView('amalgamation');
  else if (e.key === '2') setActiveView('ascii');
  else if (e.key === '3') setActiveView('pixel');
  else if (e.key === '4') setActiveView('crt');
  else if (e.key === '[') stepDesign(-1);
  else if (e.key === ']') stepDesign(1);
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
    exportWidthInput.value = String(viewport.assetWidth);
    exportHeightInput.value = String(viewport.assetHeight);
  }
  syncExportSizeReadout();
});

exportWidthInput.addEventListener('input', syncExportSizeReadout);
exportHeightInput.addEventListener('input', syncExportSizeReadout);

function getExportHooks(): ExportHooks {
  return {
    designId: activeDesign.id,
    renderCanvas: activeDesign.renderCanvas,
    params: { ...activeParams },
  };
}

exportPngBtn.addEventListener('click', async () => {
  if (exportBusy) return;
  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    setExportBusy(true, false);
    setExportStatus(`Rendering clean PNG (${width}×${height})...`);
    const result = await exportCleanPng(liveEngine, width, height, getExportHooks());
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename}`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    setExportBusy(false, false);
  }
});

exportTxtBtn.addEventListener('click', () => {
  if (exportBusy) return;
  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    setExportBusy(true, false);
    setExportStatus(`Extracting ASCII (${width}×${height})...`);
    const result = exportCleanAsciiTxt(liveEngine, width, height, getExportHooks());
    triggerBlobDownload(result.blob, result.filename);
    setExportStatus(`Saved ${result.filename} (${result.cols}×${result.rows} chars)`);
  } catch (err) {
    showError(err);
    setExportStatus(null);
  } finally {
    setExportBusy(false, false);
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
    setExportBusy(true, true);
    exportWebmBtn.textContent = 'Stop (0.0s)';
    setExportStatus(`Recording WebM (${width}×${height})...`);

    const session = startCleanWebmExport(
      liveEngine,
      width,
      height,
      4000,
      (elapsedMs, totalMs) => {
        const rem = Math.max(0, (totalMs - elapsedMs) / 1000).toFixed(1);
        exportWebmBtn.textContent = `Stop (${rem}s)`;
      },
      getExportHooks()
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

window.addEventListener('pixciirt:media-ready', () => {
  if (!isPlaying) {
    liveEngine.step(0);
  }
});

renderDesignParamsUi();
syncUiFromSpec(liveEngine.getSpec());
updatePinnedHud();
if (bootNotices.length > 0) {
  showError(bootNotices.join('\n'));
}
window.setInterval(() => {
  if (isPlaying) updatePinnedHud();
}, 250);
