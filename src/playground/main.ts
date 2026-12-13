import {
  DEFAULT_SCENE_SPEC,
  PartialSceneSpec,
  PinnedCell,
  PointerLensMode,
  ViewMode,
  createAmalgamationEngine,
} from '../engine/index';
import { ControlKey, SourceKind, getRelevantControls } from './controls';
import { ExportSizePreset, resolveExportDimensions } from './export-utils';
import {
  WebmExportSession,
  exportCleanAsciiTxt,
  exportCleanPng,
  startCleanWebmExport,
  triggerBlobDownload,
} from './exporter';
import {
  ResizeHandle,
  ViewportState,
  applyAssetResize,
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

const CUSTOM_GLSL_DEMO = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_pointer;

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);
  vec2 ptr = vec2((u_pointer.x - 0.5) * aspect, u_pointer.y - 0.5);

  float dPtr = length(p - ptr);
  float wave = sin(length(p) * 18.0 - u_time * 3.1 + sin(atan(p.y, p.x) * 4.0 + u_time));
  float ring = exp(-abs(length(p) - 0.28 - 0.04 * sin(u_time * 1.6)) * 16.0);
  float ptrPulse = u_pointer.z * exp(-dPtr * dPtr * 26.0) * 0.85;

  float energy = clamp(0.45 * smoothstep(-0.2, 0.9, wave) * exp(-length(p) * 1.4) + ring * 0.9 + ptrPulse, 0.0, 1.0);
  vec3 col = vec3(0.012, 0.027, 0.047)
    + vec3(0.12, 0.88, 1.0) * pow(energy, 1.1)
    + vec3(0.75, 0.32, 1.0) * max(0.0, sin(p.x * 5.0 + u_time)) * energy * 0.45
    + vec3(0.94, 1.0, 1.0) * pow(energy, 3.0) * 0.7;

  fragColor = vec4(col, energy);
}
`;

interface SliderConfig {
  key: ControlKey;
  label: string;
  min: number;
  max: number;
  step: number;
  get: () => number;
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
const slidersHost = document.getElementById('sliders-host') as HTMLDivElement;
const lensControlEl = document.getElementById('lens-control') as HTMLLabelElement;
const lensSelect = document.getElementById('lens-mode') as HTMLSelectElement;
const srcFlowBtn = document.getElementById('src-flow') as HTMLButtonElement;
const srcGlslBtn = document.getElementById('src-glsl') as HTMLButtonElement;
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

// Ensure initial layout dimensions exist before initializing WebGL2 FBOs
renderViewportChrome();

const engine = createAmalgamationEngine(canvas);
engine.start();

let isPlaying = true;
let hoverCell: { col: number; row: number } | null = null;
let currentSourceKind: SourceKind = 'flow';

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

function updatePinnedHud(): void {
  const m = engine.getMetrics();
  const spec = engine.getSpec();
  const cells: PinnedCell[] = [];
  const startCol = m.cols < 72 ? 1 : 2;
  const startRow = 1;

  pushTextLine(cells, startCol, startRow, `PIXCIIRT // ${spec.view.toUpperCase()}`, '#9effef');
  pushTextLine(
    cells,
    startCol,
    startRow + 1,
    `FPS ${m.fps.toFixed(0).padStart(2, '0')} | ${m.cols}x${m.rows}`,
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

  engine.setCells(cells);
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
    if (target?.closest('#controls-drawer')) return;
    e.preventDefault();
    const scaleStep = Math.exp(-e.deltaY * 0.0018);
    applyZoom(scaleStep, false, e.clientX, e.clientY);
  },
  { passive: false }
);

// Panning (drag studio backdrop, or middle-mouse / Alt+drag anywhere)
let panSession: { pointerId: number; lastX: number; lastY: number } | null = null;

backdropEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 1) return;
  e.preventDefault();
  panSession = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
  stageEl.classList.add('panning');
  backdropEl.setPointerCapture(e.pointerId);
});

backdropEl.addEventListener('pointermove', (e) => {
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
backdropEl.addEventListener('pointerup', endPan);
backdropEl.addEventListener('pointercancel', endPan);

stageEl.addEventListener('pointerdown', (e) => {
  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header')) {
      return;
    }
    e.preventDefault();
    panSession = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    stageEl.classList.add('panning');
    stageEl.setPointerCapture(e.pointerId);
  }
});

stageEl.addEventListener('pointermove', (e) => {
  if (!panSession || panSession.pointerId !== e.pointerId) return;
  if (e.target === backdropEl) return;
  const dx = e.clientX - panSession.lastX;
  const dy = e.clientY - panSession.lastY;
  panSession.lastX = e.clientX;
  panSession.lastY = e.clientY;
  viewport = panViewport(viewport, dx, dy);
  renderViewportChrome();
});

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
    if (target?.closest('.top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header')) {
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

// Sliders & view controls
const sliderConfigs: SliderConfig[] = [
  {
    key: 'flowSpeed',
    label: 'Flow Speed',
    min: 0,
    max: 2.5,
    step: 0.05,
    get: () => engine.getSpec().flow.speed,
    apply: (v) => ({ flow: { speed: v } }),
  },
  {
    key: 'turbulence',
    label: 'Turbulence',
    min: 0.2,
    max: 2.2,
    step: 0.05,
    get: () => engine.getSpec().flow.turbulence,
    apply: (v) => ({ flow: { turbulence: v } }),
  },
  {
    key: 'pixelSize',
    label: 'Pixel Size',
    min: 3,
    max: 16,
    step: 1,
    get: () => engine.getSpec().pixel.pixelSize,
    apply: (v) => ({ pixel: { pixelSize: v } }),
    format: (v) => `${Math.round(v)}px`,
  },
  {
    key: 'bayerDither',
    label: 'Bayer Dither',
    min: 0,
    max: 1.4,
    step: 0.05,
    get: () => engine.getSpec().pixel.ditherStrength,
    apply: (v) => ({ pixel: { ditherStrength: v } }),
  },
  {
    key: 'asciiSize',
    label: 'ASCII Size',
    min: 7,
    max: 20,
    step: 1,
    get: () => engine.getSpec().ascii.cellHeight,
    apply: (v) => ({ ascii: { cellHeight: v } }),
    format: (v) => `${Math.round(v)}px`,
  },
  {
    key: 'asciiFlicker',
    label: 'ASCII Flicker',
    min: 0,
    max: 0.5,
    step: 0.02,
    get: () => engine.getSpec().ascii.flickerAmount,
    apply: (v) => ({ ascii: { flickerAmount: v } }),
  },
  {
    key: 'bloom',
    label: 'Bloom',
    min: 0,
    max: 1.8,
    step: 0.05,
    get: () => engine.getSpec().crt.bloomStrength,
    apply: (v) => ({ crt: { bloomStrength: v } }),
  },
  {
    key: 'scanlines',
    label: 'Scanlines',
    min: 0,
    max: 1.0,
    step: 0.05,
    get: () => engine.getSpec().crt.scanlines,
    apply: (v) => ({ crt: { scanlines: v } }),
  },
  {
    key: 'curvature',
    label: 'Curvature',
    min: 0,
    max: 0.2,
    step: 0.005,
    get: () => engine.getSpec().crt.curvature,
    apply: (v) => ({ crt: { curvature: v } }),
    format: (v) => v.toFixed(3),
  },
];

const sliderSyncCallbacks: Array<() => void> = [];
const controlElements = new Map<ControlKey, HTMLElement>([['pointerLens', lensControlEl]]);

for (const cfg of sliderConfigs) {
  const wrap = document.createElement('label');
  wrap.className = 'control';
  wrap.dataset.controlKey = cfg.key;
  controlElements.set(cfg.key, wrap);

  const head = document.createElement('span');
  head.className = 'control-head';

  const labelEl = document.createElement('span');
  labelEl.textContent = cfg.label;

  const valEl = document.createElement('span');
  valEl.className = 'control-val';

  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(cfg.min);
  input.max = String(cfg.max);
  input.step = String(cfg.step);

  const sync = () => {
    const val = cfg.get();
    input.value = String(val);
    valEl.textContent = cfg.format ? cfg.format(val) : val.toFixed(2);
  };
  sync();
  sliderSyncCallbacks.push(sync);

  input.addEventListener('input', () => {
    try {
      clearError();
      const num = Number(input.value);
      engine.update(cfg.apply(num));
      valEl.textContent = cfg.format ? cfg.format(num) : num.toFixed(2);
    } catch (err) {
      showError(err);
    }
  });

  head.append(labelEl, valEl);
  wrap.append(head, input);
  slidersHost.append(wrap);
}

function syncControlVisibility(): void {
  const relevant = getRelevantControls(engine.getSpec().view, currentSourceKind);
  for (const [key, el] of controlElements) {
    el.hidden = !relevant.has(key);
  }
}

function setActiveView(view: ViewMode): void {
  try {
    clearError();
    engine.setView(view);
    for (const btn of viewButtons) {
      btn.classList.toggle('active', btn.dataset.view === view);
    }
    syncControlVisibility();
    updatePinnedHud();
  } catch (err) {
    showError(err);
  }
}

for (const btn of viewButtons) {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view as ViewMode | undefined;
    if (view) setActiveView(view);
  });
}

togglePlayBtn.addEventListener('click', () => {
  if (isPlaying) {
    engine.stop();
    isPlaying = false;
    togglePlayBtn.textContent = 'Play';
    togglePlayBtn.setAttribute('aria-pressed', 'false');
  } else {
    engine.start();
    isPlaying = true;
    togglePlayBtn.textContent = 'Pause';
    togglePlayBtn.setAttribute('aria-pressed', 'true');
  }
});

toggleDrawerBtn.addEventListener('click', () => {
  const open = drawerEl.hidden;
  drawerEl.hidden = !open;
  toggleDrawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
});

lensSelect.addEventListener('change', () => {
  try {
    clearError();
    engine.update({ routing: { lensMode: lensSelect.value as PointerLensMode } });
  } catch (err) {
    showError(err);
  }
});

srcFlowBtn.addEventListener('click', () => {
  try {
    clearError();
    engine.setSource('flowRibbons');
    currentSourceKind = 'flow';
    srcFlowBtn.classList.add('active');
    srcGlslBtn.classList.remove('active');
    syncControlVisibility();
  } catch (err) {
    showError(err);
  }
});

srcGlslBtn.addEventListener('click', () => {
  try {
    clearError();
    engine.setSource({ type: 'glsl', fragmentShader: CUSTOM_GLSL_DEMO });
    currentSourceKind = 'glsl';
    srcGlslBtn.classList.add('active');
    srcFlowBtn.classList.remove('active');
    syncControlVisibility();
  } catch (err) {
    showError(err);
  }
});

resetBtn.addEventListener('click', () => {
  try {
    clearError();
    const activeView = engine.getSpec().view;
    const { source, view: _defaultView, ...rest } = DEFAULT_SCENE_SPEC;
    engine.update({
      view: activeView,
      source: currentSourceKind === 'flow' ? source : { type: 'glsl', fragmentShader: CUSTOM_GLSL_DEMO },
      ...rest,
    });
    lensSelect.value = DEFAULT_SCENE_SPEC.routing.lensMode;
    for (const btn of viewButtons) {
      btn.classList.toggle('active', btn.dataset.view === activeView);
    }
    for (const sync of sliderSyncCallbacks) sync();
    syncControlVisibility();
    updatePinnedHud();
  } catch (err) {
    showError(err);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (panSession || resizeSession || moveSession) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const localX = ((e.clientX - rect.left) / rect.width) * (canvas.clientWidth || rect.width);
  const localY = ((e.clientY - rect.top) / rect.height) * (canvas.clientHeight || rect.height);
  hoverCell = engine.screenToCell(localX, localY);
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

exportPngBtn.addEventListener('click', async () => {
  if (exportBusy) return;
  try {
    clearError();
    const { width, height } = getResolvedExportDims();
    setExportBusy(true, false);
    setExportStatus(`Rendering clean PNG (${width}×${height})...`);
    const result = await exportCleanPng(engine, width, height);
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
    const result = exportCleanAsciiTxt(engine, width, height);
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

    const session = startCleanWebmExport(engine, width, height, 4000, (elapsedMs, totalMs) => {
      const rem = Math.max(0, (totalMs - elapsedMs) / 1000).toFixed(1);
      exportWebmBtn.textContent = `Stop (${rem}s)`;
    });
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

syncControlVisibility();
updatePinnedHud();
window.setInterval(updatePinnedHud, 250);
