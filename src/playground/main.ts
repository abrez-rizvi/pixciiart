import { getExternalGlslEpoch, invalidateExternalGlslCache, pruneExternalDesigns } from '../designs/lib/external-source';
import { getAllDesigns, getDefaultDesign, getDesignById } from '../designs/registry';
import { DesignDefinition, buildDesignSpec, clampParamValues, getDefaultParamValues } from '../designs/types';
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
  removeArtboard,
  selectArtboard,
  serializeProject,
  updateArtboard,
  zoomCameraAtPoint,
} from '../project/state';
import {
  type ArtboardItem,
  type CameraState,
  MAX_ASSET_SIZE,
  MIN_ASSET_SIZE,
  type ProjectSpec,
  type ResizeHandle,
} from '../project/types';
import { ControlKey, getRelevantControls } from './controls';
import { ExportSizePreset, resolveExportDimensions } from './export-utils';
import {
  ExportHooks,
  createCanvasBeforeRender,
  exportArtboardAsciiTxt,
  exportArtboardPng,
  exportProjectBoardPng,
  resolveDesignForItem,
  triggerBlobDownload,
} from './exporter';
import { initHeadlessBridge } from './headless-bridge';
import { bindStageInteractions } from './interactions';
import { createLiveProjectSync } from './live-sync';
import { parsePreviewParams } from './preview-params';

const urlPreviewBoot = parsePreviewParams(window.location.search);

if (urlPreviewBoot.headless) initHeadlessBridge();
else bootInteractivePlayground(urlPreviewBoot);

function bootInteractivePlayground(urlPreview: ReturnType<typeof parsePreviewParams>): void {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const mkEl = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props?: Partial<HTMLElementTagNameMap[K]>,
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    if (props) Object.assign(el, props);
    if (children.length) el.append(...children);
    return el;
  };
  const onClick = (id: string, fn: (e: MouseEvent) => void, stopProp = false) =>
    byId<HTMLButtonElement>(id).addEventListener('click', (e) => { if (stopProp) e.stopPropagation(); fn(e); });

  interface SliderConfig {
    key: ControlKey; label: string; min: number; max: number; step: number;
    get: (spec: SceneSpec) => number; apply: (value: number) => PartialSceneSpec; format?: (value: number) => string;
  }

  interface ArtboardRuntime {
    frameEl: HTMLDivElement; canvasEl: HTMLCanvasElement; ctx2d: CanvasRenderingContext2D;
    mediaCanvas: HTMLCanvasElement; mediaCtx: CanvasRenderingContext2D | null;
    pointer: ArtboardPointerState; hoverCell: { col: number; row: number } | null; metrics: EngineMetrics;
    cachedItemRef: ArtboardItem | null; cachedGlslEpoch: number; resolvedSpec: SceneSpec | null;
  }

  const stageEl = byId<HTMLElement>('stage');
  const backdropEl = byId<HTMLDivElement>('canvas-backdrop');
  const worldLayerEl = byId<HTMLDivElement>('world-layer');
  const artboardsLayerEl = byId<HTMLDivElement>('artboards-layer');
  const assetChromeEl = byId<HTMLDivElement>('asset-chrome');
  const assetOutlineEl = byId<HTMLDivElement>('asset-outline');
  const assetHeaderEl = byId<HTMLDivElement>('asset-header');
  const assetNameEl = byId<HTMLSpanElement>('asset-name');
  const assetDimsEl = byId<HTMLSpanElement>('asset-dims');
  const assetFitBtn = byId<HTMLButtonElement>('asset-fit-btn');
  const assetDelBtn = byId<HTMLButtonElement>('asset-del-btn');
  const handleEls = Array.from(document.querySelectorAll<HTMLDivElement>('.resize-handle'));
  const errorBanner = byId<HTMLDivElement>('error-banner');
  const togglePlayBtn = byId<HTMLButtonElement>('toggle-play');
  const toggleDrawerBtn = byId<HTMLButtonElement>('toggle-drawer');
  const drawerEl = byId<HTMLElement>('controls-drawer');
  const projectSyncBadgeEl = byId<HTMLSpanElement>('project-sync-badge');
  const projectCountEl = byId<HTMLSpanElement>('project-count');
  const projectDelBtn = byId<HTMLButtonElement>('project-del');
  const artboardListEl = byId<HTMLDivElement>('artboard-list');
  const designMenuBtn = byId<HTMLButtonElement>('design-menu-btn');
  const designCurrentNameEl = byId<HTMLSpanElement>('design-current-name');
  const designCurrentIdxEl = byId<HTMLSpanElement>('design-current-idx');
  const designMenuEl = byId<HTMLDivElement>('design-menu');
  const designListEl = byId<HTMLDivElement>('design-list');
  const designDescEl = byId<HTMLDivElement>('design-desc');
  const designParamsHost = byId<HTMLDivElement>('design-params-host');
  const styleParamsHost = byId<HTMLDivElement>('style-params-host');
  const slidersHost = byId<HTMLDivElement>('sliders-host');
  const lensControlEl = byId<HTMLLabelElement>('lens-control');
  const lensSelect = byId<HTMLSelectElement>('lens-mode');
  const exportSizePresetEl = byId<HTMLSelectElement>('export-size-preset');
  const exportSizePreviewEl = byId<HTMLSpanElement>('export-size-preview');
  const exportCustomDimsEl = byId<HTMLDivElement>('export-custom-dims');
  const exportWidthInput = byId<HTMLInputElement>('export-width');
  const exportHeightInput = byId<HTMLInputElement>('export-height');
  const exportPngBtn = byId<HTMLButtonElement>('export-png');
  const exportTxtBtn = byId<HTMLButtonElement>('export-txt');
  const exportBoardPngBtn = byId<HTMLButtonElement>('export-board-png');
  const exportStatusEl = byId<HTMLDivElement>('export-status');
  const zoomResetBtn = byId<HTMLButtonElement>('zoom-reset');

  const viewBarEl = document.querySelector('.view-bar') as HTMLElement;
  const pluggableStyles = getAllStyles();
  for (const style of pluggableStyles) {
    if (!viewBarEl.querySelector(`[data-view="${style.id}"]`)) {
      const btn = mkEl('button', { type: 'button', className: 'view-btn', title: style.description, textContent: style.shortLabel });
      btn.dataset.view = style.id;
      viewBarEl.append(btn);
    }
  }
  const viewButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.view-btn'));

  const showError = (err: unknown) => {
    errorBanner.textContent = err instanceof Error ? err.message : String(err);
    errorBanner.hidden = false;
  };
  const clearError = () => { errorBanner.hidden = true; };
  const runSafe = (fn: () => void) => { try { clearError(); fn(); } catch (err) { showError(err); } };
  const getViewportSize = () => ({
    width: Math.max(1, stageEl.clientWidth || window.innerWidth),
    height: Math.max(1, stageEl.clientHeight || window.innerHeight),
  });

  const SPEC_MERGE_KEYS = ['flow', 'palette', 'routing', 'pixel', 'ascii', 'crt'] as const;
  function mergePartialSpec(base: PartialSceneSpec, patch: PartialSceneSpec): PartialSceneSpec {
    const out: Record<string, unknown> = { ...base, ...patch };
    for (const key of SPEC_MERGE_KEYS) if (base[key] || patch[key]) out[key] = { ...base[key], ...patch[key] };
    if (base.styles || patch.styles) {
      const styles: NonNullable<PartialSceneSpec['styles']> = {};
      for (const src of [base.styles, patch.styles]) {
        for (const [id, params] of Object.entries(src ?? {})) if (params) styles[id] = { ...(styles[id] ?? {}), ...params };
      }
      out.styles = styles;
    }
    return out as PartialSceneSpec;
  }

  const designs = getAllDesigns();
  const bootNotices = [...urlPreview.warnings];
  const hudEnabled = urlPreview.hud;
  const sharedRenderer = createSharedCompositorRenderer();
  const runtimes = new Map<string, ArtboardRuntime>();
  const validationCanvas = document.createElement('canvas');

  const fitCameraFor = (proj: ProjectSpec) => {
    const { width: vw, height: vh } = getViewportSize();
    return fitBoundsToCamera(getProjectBounds(proj), vw, vh, proj.artboards.length > 1 ? 64 : 48, 128);
  };

  const initialViewport = getViewportSize();
  let sizeFromDesignDefault = false;
  let project: ProjectSpec;
  let camera: CameraState = { zoom: 1, panX: 0, panY: 0 };

  if (urlPreview.designIds?.length) {
    const matched = urlPreview.designIds.flatMap((id) => {
      const found = getDesignById(id);
      if (found) return [found];
      bootNotices.push(`Unknown design "${id}" in URL ?designs.`);
      return [];
    });
    project = createMultiDesignProject(matched.length ? matched : [getDefaultDesign()], initialViewport.width, initialViewport.height, { viewOverride: urlPreview.view });
    if (project.artboards.length > 1 || getSelectedArtboard(project).customSize) camera = fitCameraFor(project);
  } else {
    let initialDesign = getDefaultDesign();
    if (urlPreview.designId) {
      const found = getDesignById(urlPreview.designId);
      if (found) initialDesign = found;
      else bootNotices.push(`Unknown design "${urlPreview.designId}", loaded default design.`);
    }
    project = createSingleArtboardProject(initialDesign, initialViewport.width, initialViewport.height, {
      viewOverride: urlPreview.view, paramsOverride: clampParamValues(initialDesign, urlPreview.params),
      widthOverride: urlPreview.width, heightOverride: urlPreview.height,
    });
    if (urlPreview.width !== undefined || urlPreview.height !== undefined || initialDesign.defaultSize) {
      if (urlPreview.width === undefined && urlPreview.height === undefined && initialDesign.defaultSize) sizeFromDesignDefault = true;
      camera = fitCameraFor(project);
    }
  }

  let projectTime = urlPreview.time ?? 0;
  let isPlaying = urlPreview.autoplay ?? true;
  let rafId: number | null = null;
  let lastTimestamp: number | null = null;
  let isGestureActive = () => false;

  const liveSync = createLiveProjectSync({
    enabled: urlPreview.sync !== false && !urlPreview.designId && !urlPreview.designIds,
    getProject: () => project,
    onSyncBadge: (visible) => { projectSyncBadgeEl.hidden = !visible; },
    onRemoteProject: (remoteProj, fitCameraOnLoad) => {
      const prevCount = project.artboards.length;
      const prevIds = project.artboards.map((a) => a.id).join('|');
      sizeFromDesignDefault = false;
      project = remoteProj;
      if (fitCameraOnLoad || remoteProj.artboards.length !== prevCount || remoteProj.artboards.map((a) => a.id).join('|') !== prevIds) {
        camera = remoteProj.artboards.length > 1 || getSelectedArtboard(remoteProj).customSize
          ? fitCameraFor(remoteProj)
          : { zoom: 1, panX: 0, panY: 0 };
      }
      clearError();
      syncAllUiAfterProjectChange();
      if (!isPlaying) renderAllVisible(0);
    },
    onAssetUpdated: () => { invalidateExternalGlslCache(); if (!isPlaying) renderAllVisible(0); },
    onError: showError,
  });

  const resetSingleToViewport = (updateCam = true) => {
    const { width: vw, height: vh } = getViewportSize();
    sizeFromDesignDefault = false;
    if (updateCam) camera = { zoom: 1, panX: 0, panY: 0 };
    return { x: 0, y: 0, width: Math.max(MIN_ASSET_SIZE, Math.round(vw)), height: Math.max(MIN_ASSET_SIZE, Math.round(vh)), customSize: false };
  };

  function resolveFreshSpec(item: ArtboardItem, mediaCanvas: HTMLCanvasElement): SceneSpec {
    return buildDesignSpec(resolveDesignForItem(item), item.params, {
      viewOverride: item.view,
      mediaCanvas,
      specOverrides: item.overrides,
    });
  }

  function getArtboardSpec(item: ArtboardItem, rt?: ArtboardRuntime): SceneSpec {
    if (!rt) return resolveFreshSpec(item, validationCanvas);
    const epoch = getExternalGlslEpoch();
    if (rt.resolvedSpec && rt.cachedItemRef === item && rt.cachedGlslEpoch === epoch) return rt.resolvedSpec;
    const spec = resolveFreshSpec(item, rt.mediaCanvas);
    rt.cachedItemRef = item;
    rt.cachedGlslEpoch = epoch;
    rt.resolvedSpec = spec;
    return spec;
  }

  function computeHudCells(
    item: ArtboardItem,
    design: DesignDefinition,
    metrics: EngineMetrics,
    spec: SceneSpec,
    hoverCell: { col: number; row: number } | null
  ): PinnedCell[] {
    if (!hudEnabled || item.id !== project.selectedId) return [];
    if (design.pinnedCells) return design.pinnedCells(metrics, spec);

    const cells: PinnedCell[] = [];
    const startCol = metrics.cols < 72 ? 1 : 2;
    const pushText = (col: number, row: number, text: string, color: string) => {
      for (let i = 0; i < text.length; i++) cells.push({ col: col + i, row, ch: text[i], color });
    };
    pushText(startCol, 1, `PIXCIIRT // ${spec.view.toUpperCase()}`, '#9effef');
    pushText(startCol, 2, `FPS ${metrics.fps.toFixed(0).padStart(2, '0')} | ${metrics.cols}x${metrics.rows}`, '#66d8c8');
    pushText(startCol, 3, hoverCell ? `PTR ${hoverCell.col},${hoverCell.row}` : 'PTR --,--', '#66d8c8');

    if (hoverCell && !(hoverCell.row >= 1 && hoverCell.row <= 3 && hoverCell.col >= startCol && hoverCell.col <= startCol + 24)) {
      cells.push({ col: hoverCell.col, row: hoverCell.row, ch: '+', color: '#ffffff' });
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
    if (!ctx2d) throw new Error('Canvas2D context unavailable for artboard tile');

    const mediaCanvas = document.createElement('canvas');
    frameEl.append(canvasEl);

    const rt: ArtboardRuntime = {
      frameEl,
      canvasEl,
      ctx2d,
      mediaCanvas,
      mediaCtx: mediaCanvas.getContext('2d'),
      pointer: createArtboardPointerState(),
      hoverCell: null,
      metrics: { ...computeGridMetrics(640, 360, 1, 11), fps: 60, frameMs: 16.67 },
      cachedItemRef: null,
      cachedGlslEpoch: -1,
      resolvedSpec: null,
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
      if (isGestureActive()) return;
      const item = project.artboards.find((a) => a.id === itemId);
      if (!item) return;
      const { u, v, localX, localY } = toLocalUv(e);
      updateArtboardPointerMove(rt.pointer, u, v);
      const spec = getArtboardSpec(item, rt);
      const cur = spec.view === 'amalgamation' || spec.view === 'crt' ? spec.crt.curvature : 0;
      rt.hoverCell = screenToCellCoords(localX, localY, item.width, item.height, rt.metrics, cur);
      if (!isPlaying) renderArtboard(item, 0);
    });

    canvasEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.altKey) return;
      triggerArtboardPointerDown(rt.pointer, toLocalUv(e).u, toLocalUv(e).v);
      if (project.selectedId !== itemId) {
        project = selectArtboard(project, itemId, project.artboards.length > 1);
        syncAllUiAfterProjectChange();
        liveSync.scheduleSave();
      }
      if (!isPlaying) renderAllVisible(0);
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

  window.addEventListener('pointerup', () => {
    for (const rt of runtimes.values()) releaseArtboardPointer(rt.pointer);
  }, { passive: true });

  function syncArtboardDom(): void {
    const activeIds = new Set(project.artboards.map((a) => a.id));
    for (const [id, rt] of runtimes) {
      if (!activeIds.has(id)) {
        rt.frameEl.remove();
        runtimes.delete(id);
      }
    }
    pruneExternalDesigns(project.artboards);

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
    return resolveExportDimensions(
      exportSizePresetEl.value as ExportSizePreset,
      selected.width,
      selected.height,
      Number(exportWidthInput.value),
      Number(exportHeightInput.value)
    );
  }

  function syncExportSizeReadout(): void {
    exportCustomDimsEl.hidden = exportSizePresetEl.value !== 'custom';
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
      backdropEl.style.backgroundSize = `${gridPx}px ${gridPx}px`;
      backdropEl.style.backgroundPosition = `${vw * 0.5 + camera.panX}px ${vh * 0.5 + camera.panY}px`;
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

    assetHeaderEl.style.left = `${Math.max(8, Math.min(vw - 230, rect.left))}px`;
    assetHeaderEl.style.top = `${Math.max(52, rect.top > 36 ? rect.top - 30 : rect.top + 8)}px`;
    assetNameEl.textContent = selected.name;
    assetDimsEl.textContent = `${selected.width}×${selected.height}`;
    assetFitBtn.hidden = project.artboards.length > 1 || !selected.customSize;
    assetDelBtn.hidden = project.artboards.length <= 1;

    const cx = rect.left + rect.width * 0.5, r = rect.left + rect.width;
    const cy = rect.top + rect.height * 0.5, b = rect.top + rect.height;
    const handlePositions: Record<ResizeHandle, [number, number]> = {
      nw: [rect.left, rect.top], n: [cx, rect.top], ne: [r, rect.top], e: [r, cy],
      se: [r, b], s: [cx, b], sw: [rect.left, b], w: [rect.left, cy],
    };
    for (const el of handleEls) {
      const h = el.dataset.handle as ResizeHandle | undefined;
      if (!h) continue;
      el.style.left = `${handlePositions[h][0]}px`;
      el.style.top = `${handlePositions[h][1]}px`;
    }
  }

  function renderArtboard(item: ArtboardItem, dt: number, frameMs?: number): void {
    const rt = runtimes.get(item.id);
    if (!rt) return;
    const design = resolveDesignForItem(item);
    const spec = getArtboardSpec(item, rt);
    const dpr = quantizeRenderDpr(camera.zoom, window.devicePixelRatio || 1);

    rt.metrics = sharedRenderer.renderToCanvas(rt.canvasEl, rt.ctx2d, {
      width: item.width,
      height: item.height,
      dpr,
      spec,
      time: projectTime,
      dt,
      frameMs,
      pointer: rt.pointer,
      pinnedCells: computeHudCells(item, design, rt.metrics, spec, rt.hoverCell),
      onBeforeRender:
        design.kind === 'canvas' && design.renderCanvas
          ? createCanvasBeforeRender(design.renderCanvas, rt.mediaCanvas, rt.mediaCtx, item.params, spec.palette)
          : undefined,
    });
  }

  function renderAllVisible(dt: number, frameMs?: number): void {
    const { width: vw, height: vh } = getViewportSize();
    const visible = project.artboards
      .filter((item) => isArtboardVisible(item, camera, vw, vh))
      .sort((a, b) => a.zIndex - b.zIndex);
    for (const item of visible) {
      try { renderArtboard(item, dt, frameMs); }
      catch (err) { showError(err); }
    }
  }

  function tick(now: number): void {
    if (!isPlaying) {
      rafId = null;
      return;
    }
    const dt = lastTimestamp === null ? 1 / 60 : Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
    const frameMs = lastTimestamp === null ? 16.67 : Math.max(0.1, now - lastTimestamp);
    lastTimestamp = now;
    projectTime += dt;
    for (const rt of runtimes.values()) decayArtboardPointerState(rt.pointer, dt);
    renderAllVisible(dt, frameMs);
    rafId = window.requestAnimationFrame(tick);
  }

  function setPlayState(playing: boolean): void {
    isPlaying = playing;
    togglePlayBtn.textContent = playing ? 'Pause' : 'Play';
    togglePlayBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    if (playing && rafId === null) {
      lastTimestamp = null;
      rafId = window.requestAnimationFrame(tick);
    } else if (!playing && rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
      lastTimestamp = null;
    }
  }

  function applyZoom(factorOrTarget: number, isAbsolute: boolean, screenX?: number, screenY?: number): void {
    const { width: vw, height: vh } = getViewportSize();
    camera = zoomCameraAtPoint(
      camera,
      isAbsolute ? factorOrTarget : camera.zoom * factorOrTarget,
      screenX ?? vw * 0.5,
      screenY ?? vh * 0.5,
      vw,
      vh
    );
    renderViewportChrome();
    if (!isPlaying) renderAllVisible(0);
  }

  isGestureActive = bindStageInteractions({
    stageEl,
    backdropEl,
    assetHeaderEl,
    handleEls,
    getProject: () => project,
    setProject: (next) => { project = next; },
    getCamera: () => camera,
    setCamera: (next) => { camera = next; },
    applyZoom,
    onViewportUpdate: () => { renderViewportChrome(); syncProjectPanelUi(); },
    onResizeStep: () => { if (!isPlaying) renderAllVisible(0); },
    onGestureCommit: () => { liveSync.scheduleSave(); if (!isPlaying) renderAllVisible(0); },
    onClearDefaultSizeFlag: () => { sizeFromDesignDefault = false; },
  }).isGestureActive;

  function commitProject(
    next: ProjectSpec,
    opts?: { fit?: boolean; syncControls?: boolean; save?: boolean; render?: boolean }
  ): void {
    project = next;
    if (opts?.fit) camera = fitCameraFor(project);
    renderViewportChrome();
    syncProjectPanelUi();
    if (opts?.syncControls !== false) syncSelectedArtboardControls();
    if (opts?.save !== false) liveSync.scheduleSave();
    if (opts?.render !== false && !isPlaying) renderAllVisible(0);
  }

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
    label: string; min: number; max: number; step: number;
    initialValue: number; format?: (value: number) => string; onInput: (value: number) => void;
  }) {
    const valEl = mkEl('span', { className: 'control-val' });
    const input = mkEl('input', { type: 'range', min: String(opts.min), max: String(opts.max), step: String(opts.step) });
    const fmt = (v: number) => (opts.format ? opts.format(v) : v.toFixed(2));
    const setValue = (v: number) => { input.value = String(v); valEl.textContent = fmt(v); };
    setValue(opts.initialValue);
    input.addEventListener('input', () => {
      const num = Number(input.value);
      valEl.textContent = fmt(num);
      opts.onInput(num);
    });
    const el = mkEl('label', { className: 'control' }, mkEl('span', { className: 'control-head' }, mkEl('span', { textContent: opts.label }), valEl), input);
    return { el, setValue };
  }

  function renderParamSliders(
    host: HTMLElement,
    defs: readonly { key: string; label: string; min: number; max: number; step: number; defaultValue: number; format?: (v: number) => string }[] | undefined,
    values: Readonly<Record<string, number>>,
    onChange: (key: string, val: number) => void
  ): void {
    host.replaceChildren();
    host.hidden = !defs?.length;
    if (!defs?.length) return;
    for (const p of defs) {
      host.append(createSliderControl({
        label: p.label, min: p.min, max: p.max, step: p.step,
        initialValue: values[p.key] ?? p.defaultValue, format: p.format, onInput: (num) => onChange(p.key, num),
      }).el);
    }
  }

  const sliderSyncCallbacks: Array<(spec: SceneSpec) => void> = [];
  const controlElements = new Map<ControlKey, HTMLElement>([['pointerLens', lensControlEl]]);

  const applySelectedOverride = (patch: PartialSceneSpec) => {
    const selected = getSelectedArtboard(project);
    const nextOverrides = mergePartialSpec(selected.overrides, patch);
    const nextItem = { ...selected, overrides: nextOverrides };
    resolveFreshSpec(nextItem, runtimes.get(selected.id)?.mediaCanvas ?? validationCanvas);
    project = updateArtboard(project, selected.id, { overrides: nextOverrides });
    liveSync.scheduleSave();
    if (!isPlaying) renderArtboard(nextItem, 0);
  };

  for (const cfg of sliderConfigs) {
    const ctrl = createSliderControl({
      label: cfg.label, min: cfg.min, max: cfg.max, step: cfg.step,
      initialValue: cfg.min, format: cfg.format, onInput: (num) => runSafe(() => applySelectedOverride(cfg.apply(num))),
    });
    ctrl.el.dataset.controlKey = cfg.key;
    controlElements.set(cfg.key, ctrl.el);
    sliderSyncCallbacks.push((spec) => ctrl.setValue(cfg.get(spec)));
    slidersHost.append(ctrl.el);
  }

  const designMenuButtons = new Map<string, HTMLButtonElement>();
  const designChipButtons = new Map<string, HTMLButtonElement>();
  const setDesignMenuOpen = (open: boolean) => {
    designMenuEl.hidden = !open;
    designMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  for (const design of designs) {
    const menuItem = mkEl(
      'button',
      { type: 'button', role: 'menuitem', className: 'design-menu-item' },
      mkEl('span', { textContent: design.name }),
      mkEl('span', { className: 'design-kind-tag', textContent: design.badge ?? (design.kind === 'canvas' ? '2D' : design.kind.toUpperCase()) })
    );
    menuItem.addEventListener('click', () => { setDesignMenuOpen(false); selectDesignOnSelectedArtboard(design); });
    designMenuEl.append(menuItem);
    designMenuButtons.set(design.id, menuItem);

    const chip = mkEl('button', { type: 'button', className: 'chip-btn', textContent: design.name, title: design.description });
    chip.addEventListener('click', () => selectDesignOnSelectedArtboard(design));
    designListEl.append(chip);
    designChipButtons.set(design.id, chip);
  }

  function syncProjectPanelUi(): void {
    const count = project.artboards.length;
    projectCountEl.textContent = `${count} ${count === 1 ? 'artboard' : 'artboards'}`;
    projectDelBtn.disabled = count <= 1;
    exportBoardPngBtn.hidden = count <= 1;

    artboardListEl.replaceChildren(...project.artboards.map((item) => {
      const row = mkEl(
        'button',
        { type: 'button', className: 'artboard-row', role: 'option' },
        mkEl('span', { className: 'artboard-row-name', textContent: item.name }),
        mkEl('span', { className: 'artboard-row-meta', textContent: `${item.view.toUpperCase()} · ${item.width}×${item.height}` })
      );
      row.classList.toggle('active', item.id === project.selectedId);
      row.setAttribute('aria-selected', item.id === project.selectedId ? 'true' : 'false');
      row.addEventListener('click', () => commitProject(selectArtboard(project, item.id, true)));
      return row;
    }));
  }

  function syncSelectedArtboardControls(): void {
    const selected = getSelectedArtboard(project);
    const design = resolveDesignForItem(selected);
    const spec = getArtboardSpec(selected, runtimes.get(selected.id));
    const foundIdx = selected.externalSource ? -1 : designs.findIndex((d) => d.id === design.id);

    designCurrentNameEl.textContent = selected.externalSource ? selected.name : design.name;
    designCurrentIdxEl.textContent = foundIdx >= 0 ? `${foundIdx + 1}/${designs.length}` : (design.badge ?? 'EXT');
    designDescEl.textContent = design.description;

    for (const [id, btn] of designMenuButtons) btn.classList.toggle('active', !selected.externalSource && id === design.id);
    for (const [id, btn] of designChipButtons) btn.classList.toggle('active', !selected.externalSource && id === design.id);

    renderParamSliders(designParamsHost, design.params, selected.params, (key, num) => {
      runSafe(() => {
        const cur = getSelectedArtboard(project);
        project = updateArtboard(project, cur.id, { params: { ...cur.params, [key]: num } });
        liveSync.scheduleSave();
        if (!isPlaying) renderArtboard(getSelectedArtboard(project), 0);
      });
    });

    const activeStyle = getStyleById(spec.view);
    renderParamSliders(styleParamsHost, activeStyle?.params, activeStyle ? (spec.styles[activeStyle.id] ?? {}) : {}, (key, num) => {
      if (activeStyle) runSafe(() => applySelectedOverride({ styles: { [activeStyle.id]: { [key]: num } } }));
    });

    lensSelect.value = spec.routing.lensMode;
    for (const btn of viewButtons) btn.classList.toggle('active', btn.dataset.view === spec.view);
    for (const sync of sliderSyncCallbacks) sync(spec);

    const relevant = getRelevantControls(spec.view, design.kind);
    for (const [key, el] of controlElements) el.hidden = !relevant.has(key);
  }

  function syncAllUiAfterProjectChange(): void {
    renderViewportChrome();
    syncProjectPanelUi();
    syncSelectedArtboardControls();
  }

  function fitAllArtboards(): void {
    camera = fitCameraFor(project);
    renderViewportChrome();
    if (!isPlaying) renderAllVisible(0);
  }

  function selectDesignOnSelectedArtboard(design: DesignDefinition): void {
    runSafe(() => {
      const selected = getSelectedArtboard(project);
      let dims: { x?: number; y?: number; width: number; height: number; customSize: boolean } = {
        width: selected.width, height: selected.height, customSize: selected.customSize,
      };
      if (design.defaultSize) {
        dims = {
          width: Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.width)),
          height: Math.max(MIN_ASSET_SIZE, Math.min(MAX_ASSET_SIZE, design.defaultSize.height)),
          customSize: true,
        };
        if (project.artboards.length === 1) sizeFromDesignDefault = true;
      } else if (project.artboards.length === 1 && sizeFromDesignDefault) {
        dims = resetSingleToViewport(true);
      } else if (project.artboards.length === 1 && !selected.customSize) {
        dims.x = 0; dims.y = 0;
      }

      const candidateItem: ArtboardItem = {
        ...selected, ...dims, name: design.name, designId: design.id, externalSource: undefined,
        view: design.defaultView ?? selected.view, params: getDefaultParamValues(design), overrides: {},
      };
      resolveFreshSpec(candidateItem, runtimes.get(selected.id)?.mediaCanvas ?? validationCanvas);
      commitProject(updateArtboard(project, selected.id, candidateItem), {
        fit: project.artboards.length === 1 && Boolean(design.defaultSize), render: false,
      });
      renderAllVisible(0);

      if (project.artboards.length === 1) {
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('designs');
          url.searchParams.set('design', design.id);
          if (isPlaying) url.searchParams.delete('t');
          window.history.replaceState(null, '', url.toString());
        } catch { /* ignore */ }
      }
    });
  }

  const addNextDesignArtboard = () => runSafe(() => {
    const selected = getSelectedArtboard(project);
    const curIdx = Math.max(0, designs.findIndex((d) => d.id === selected.designId));
    sizeFromDesignDefault = false;
    commitProject(addArtboard(project, designs[(curIdx + 1) % designs.length]), { fit: true });
  });
  const duplicateSelectedArtboard = () => runSafe(() => {
    sizeFromDesignDefault = false;
    commitProject(duplicateArtboard(project, getSelectedArtboard(project).id), { fit: true });
  });
  const deleteSelectedArtboard = () => runSafe(() => {
    if (project.artboards.length <= 1) return;
    commitProject(removeArtboard(project, getSelectedArtboard(project).id), { fit: project.artboards.length > 2 });
  });
  const setActiveView = (view: ViewMode) => runSafe(() => commitProject(updateArtboard(project, getSelectedArtboard(project).id, { view })));
  const stepDesign = (delta: number) => {
    if (!designs.length) return;
    const idx = Math.max(0, designs.findIndex((d) => d.id === getSelectedArtboard(project).designId));
    selectDesignOnSelectedArtboard(designs[(idx + delta + designs.length) % designs.length]);
  };

  for (const btn of viewButtons) {
    btn.addEventListener('click', () => { if (btn.dataset.view) setActiveView(btn.dataset.view as ViewMode); });
  }
  togglePlayBtn.addEventListener('click', () => setPlayState(!isPlaying));
  toggleDrawerBtn.addEventListener('click', () => {
    const open = drawerEl.hidden;
    drawerEl.hidden = !open;
    toggleDrawerBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  onClick('design-prev', () => stepDesign(-1));
  onClick('design-next', () => stepDesign(1));
  designMenuBtn.addEventListener('click', () => setDesignMenuOpen(designMenuEl.hidden));
  window.addEventListener('pointerdown', (e) => {
    if (!designMenuEl.hidden && !(e.target as HTMLElement | null)?.closest('#design-menu, #design-menu-btn')) setDesignMenuOpen(false);
  });

  onClick('project-add', addNextDesignArtboard);
  onClick('asset-add-btn', addNextDesignArtboard, true);
  onClick('project-dup', duplicateSelectedArtboard);
  onClick('asset-dup-btn', duplicateSelectedArtboard, true);
  projectDelBtn.addEventListener('click', deleteSelectedArtboard);
  assetDelBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteSelectedArtboard(); });
  onClick('project-fit', fitAllArtboards);

  assetFitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (project.artboards.length > 1) return fitAllArtboards();
    commitProject(updateArtboard(project, getSelectedArtboard(project).id, resetSingleToViewport()));
  });

  onClick('zoom-in', () => applyZoom(1.25, false));
  onClick('zoom-out', () => applyZoom(1 / 1.25, false));
  zoomResetBtn.addEventListener('click', () => {
    if (project.artboards.length > 1) {
      camera = fitCameraFor(project);
    } else {
      const selected = getSelectedArtboard(project);
      if (Math.abs(camera.zoom - 1) < 0.01 && Math.hypot(camera.panX, camera.panY) < 2 && selected.customSize) {
        project = updateArtboard(project, selected.id, resetSingleToViewport(false));
      } else camera = { zoom: 1, panX: 0, panY: 0 };
    }
    commitProject(project, { syncControls: false });
  });

  window.addEventListener('resize', () => {
    if (project.artboards.length === 1) {
      const selected = getSelectedArtboard(project);
      if (!selected.customSize) {
        const { width: vw, height: vh } = getViewportSize();
        project = updateArtboard(project, selected.id, { width: Math.max(MIN_ASSET_SIZE, Math.round(vw)), height: Math.max(MIN_ASSET_SIZE, Math.round(vh)) });
      }
    }
    renderViewportChrome();
    syncProjectPanelUi();
    if (!isPlaying) renderAllVisible(0);
  });

  lensSelect.addEventListener('change', () => runSafe(() => applySelectedOverride({ routing: { lensMode: lensSelect.value as PointerLensMode } })));
  onClick('reset-spec', () => runSafe(() => {
    const selected = getSelectedArtboard(project);
    commitProject(updateArtboard(project, selected.id, { params: getDefaultParamValues(resolveDesignForItem(selected)), overrides: {} }));
  }));

  const CORE_KEY_VIEWS: Record<string, ViewMode> = { '1': 'amalgamation', '2': 'ascii', '3': 'pixel', '4': 'crt' };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (CORE_KEY_VIEWS[e.key]) return setActiveView(CORE_KEY_VIEWS[e.key]);
    if (e.key >= '5' && e.key <= '9') { const style = pluggableStyles[Number(e.key) - 5]; if (style) setActiveView(style.id as ViewMode); }
    else if (e.key === '[') stepDesign(-1);
    else if (e.key === ']') stepDesign(1);
    else if (e.key.toLowerCase() === 'f') fitAllArtboards();
    else if (e.key === 'Escape' && !designMenuEl.hidden) setDesignMenuOpen(false);
    else if (e.key === '+' || e.key === '=') applyZoom(1.25, false);
    else if (e.key === '-' || e.key === '_') applyZoom(1 / 1.25, false);
    else if (e.key === '0') zoomResetBtn.click();
    else if (e.key === ' ') { e.preventDefault(); togglePlayBtn.click(); }
    else if (e.key.toLowerCase() === 'h') toggleDrawerBtn.click();
  });

  let exportBusy = false;
  const setExportStatus = (msg: string | null) => { exportStatusEl.textContent = msg ?? ''; exportStatusEl.hidden = !msg; };
  const setExportBusy = (busy: boolean) => {
    exportBusy = busy;
    for (const el of [exportPngBtn, exportTxtBtn, exportBoardPngBtn, exportSizePresetEl, exportWidthInput, exportHeightInput]) el.disabled = busy;
  };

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

  const resolveExportForItem = (item: ArtboardItem): { spec: SceneSpec; hooks: ExportHooks } => {
    const design = resolveDesignForItem(item);
    return { spec: getArtboardSpec(item, runtimes.get(item.id)), hooks: { designId: design.id, renderCanvas: design.renderCanvas, params: { ...item.params } } };
  };

  async function runExportAction(initialStatus: string, fn: () => Promise<string> | string): Promise<void> {
    if (exportBusy) return;
    try {
      clearError();
      setExportBusy(true);
      setExportStatus(initialStatus);
      setExportStatus(await fn());
    } catch (err) {
      showError(err);
      setExportStatus(null);
    } finally {
      setExportBusy(false);
      if (!isPlaying) renderAllVisible(0);
    }
  }

  async function copyText(text: string, copiedMsg: string, fallbackMsg: string): Promise<void> {
    try {
      clearError();
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); setExportStatus(copiedMsg); }
      else setExportStatus(fallbackMsg);
    } catch (err) { showError(err); }
  }

  exportPngBtn.addEventListener('click', () => void runExportAction('Rendering clean PNG...', async () => {
    const { width, height } = getResolvedExportDims();
    setExportStatus(`Rendering clean PNG (${width}×${height})...`);
    const { spec, hooks } = resolveExportForItem(getSelectedArtboard(project));
    const res = await exportArtboardPng(sharedRenderer, spec, projectTime, width, height, hooks);
    triggerBlobDownload(res.blob, res.filename);
    return `Saved ${res.filename}`;
  }));
  exportTxtBtn.addEventListener('click', () => void runExportAction('Extracting ASCII...', () => {
    const { width, height } = getResolvedExportDims();
    setExportStatus(`Extracting ASCII (${width}×${height})...`);
    const { spec, hooks } = resolveExportForItem(getSelectedArtboard(project));
    const res = exportArtboardAsciiTxt(sharedRenderer, spec, projectTime, width, height, hooks);
    triggerBlobDownload(res.blob, res.filename);
    return `Saved ${res.filename} (${res.cols}×${res.rows} chars)`;
  }));
  exportBoardPngBtn.addEventListener('click', () => void runExportAction('Rendering full project board PNG...', async () => {
    const res = await exportProjectBoardPng(sharedRenderer, project, projectTime, resolveExportForItem);
    triggerBlobDownload(res.blob, res.filename);
    return `Saved ${res.filename}`;
  }));

  onClick('copy-project-json', () => {
    const json = serializeProject(project);
    void copyText(json, `Copied project JSON (${project.artboards.length} artboards)`, `Project JSON ready (${json.length} chars)`);
  });
  onClick('copy-cli-cmd', () => runSafe(() => {
    const { width, height } = getResolvedExportDims();
    const cmd = buildCliRenderCommand(getSelectedArtboard(project), {
      projectFile: liveSync.isActive() ? liveSync.getFileName() : undefined, width, height, time: projectTime > 0 ? projectTime : undefined,
    });
    void copyText(cmd, `Copied CLI: ${cmd}`, cmd);
  }));

  window.addEventListener('pixciirt:media-ready', () => { if (!isPlaying) renderAllVisible(0); });
  if (urlPreview.controlsOpen) { drawerEl.hidden = false; toggleDrawerBtn.setAttribute('aria-expanded', 'true'); }
  syncAllUiAfterProjectChange();
  renderAllVisible(0);
  setPlayState(isPlaying);
  if (bootNotices.length > 0) showError(bootNotices.join('\n'));
}
