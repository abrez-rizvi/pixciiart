import {
  getSelectedArtboard,
  moveArtboardByScreenDelta,
  resizeArtboardByHandle,
} from '../project/state';
import type { ArtboardItem, CameraState, ProjectSpec, ResizeHandle } from '../project/types';

const UI_STOP_SELECTOR = '.design-bar, .design-menu, .top-actions, .drawer, .view-bar, .zoom-bar, .resize-handle, .asset-header';

export function bindStageInteractions(opts: {
  stageEl: HTMLElement;
  backdropEl: HTMLElement;
  assetHeaderEl: HTMLElement;
  handleEls: readonly HTMLElement[];
  getProject: () => ProjectSpec;
  setProject: (next: ProjectSpec) => void;
  getCamera: () => CameraState;
  setCamera: (next: CameraState) => void;
  applyZoom: (factorOrTarget: number, isAbsolute: boolean, screenX?: number, screenY?: number) => void;
  onViewportUpdate: () => void;
  onResizeStep: () => void;
  onGestureCommit: () => void;
  onClearDefaultSizeFlag: () => void;
}): { isGestureActive: () => boolean } {
  const { stageEl, backdropEl, assetHeaderEl, handleEls } = opts;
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

  stageEl.addEventListener(
    'wheel',
    (e) => {
      if ((e.target as HTMLElement | null)?.closest('#controls-drawer, #design-menu')) return;
      e.preventDefault();
      opts.applyZoom(Math.exp(-e.deltaY * 0.0018), false, e.clientX, e.clientY);
    },
    { passive: false }
  );

  stageEl.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(UI_STOP_SELECTOR)) return;
    const onBackdrop = (e.target === backdropEl || e.target === stageEl) && (e.button === 0 || e.button === 1);
    const modifierPan = e.button === 1 || (e.button === 0 && e.altKey);
    if (!onBackdrop && !modifierPan) return;
    e.preventDefault();
    panSession = { pointerId: e.pointerId, lastX: e.clientX, lastY: e.clientY };
    stageEl.classList.add('panning');
    stageEl.setPointerCapture(e.pointerId);
  });

  stageEl.addEventListener('pointermove', (e) => {
    if (!panSession || panSession.pointerId !== e.pointerId) return;
    const cam = opts.getCamera();
    opts.setCamera({ ...cam, panX: cam.panX + (e.clientX - panSession.lastX), panY: cam.panY + (e.clientY - panSession.lastY) });
    panSession.lastX = e.clientX;
    panSession.lastY = e.clientY;
    opts.onViewportUpdate();
  });

  const bindPointerEnd = (el: HTMLElement, fn: (e: PointerEvent) => void) => {
    el.addEventListener('pointerup', fn);
    el.addEventListener('pointercancel', fn);
  };

  bindPointerEnd(stageEl, (e) => {
    if (!panSession || panSession.pointerId !== e.pointerId) return;
    panSession = null;
    stageEl.classList.remove('panning');
    opts.onResizeStep();
  });

  for (const el of handleEls) {
    el.addEventListener('pointerdown', (e) => {
      const handle = el.dataset.handle as ResizeHandle | undefined;
      if (e.button !== 0 || !handle) return;
      e.preventDefault();
      e.stopPropagation();
      opts.onClearDefaultSizeFlag();
      const selected = getSelectedArtboard(opts.getProject());
      resizeSession = {
        pointerId: e.pointerId, artboardId: selected.id, handle, startX: e.clientX, startY: e.clientY,
        originItem: { ...selected, params: { ...selected.params }, overrides: { ...selected.overrides } },
      };
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
      e.stopPropagation();
      opts.setProject(resizeArtboardByHandle(
        opts.getProject(), resizeSession.artboardId, resizeSession.originItem, resizeSession.handle,
        e.clientX - resizeSession.startX, e.clientY - resizeSession.startY, opts.getCamera().zoom, e.shiftKey
      ));
      opts.onViewportUpdate();
      opts.onResizeStep();
    });

    bindPointerEnd(el, (e) => {
      if (!resizeSession || resizeSession.pointerId !== e.pointerId) return;
      resizeSession = null;
      opts.onGestureCommit();
    });
  }

  assetHeaderEl.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('button') || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    opts.onClearDefaultSizeFlag();
    moveSession = { pointerId: e.pointerId, artboardId: getSelectedArtboard(opts.getProject()).id, lastX: e.clientX, lastY: e.clientY };
    assetHeaderEl.setPointerCapture(e.pointerId);
  });

  assetHeaderEl.addEventListener('pointermove', (e) => {
    if (!moveSession || moveSession.pointerId !== e.pointerId) return;
    e.stopPropagation();
    opts.setProject(moveArtboardByScreenDelta(
      opts.getProject(), moveSession.artboardId, e.clientX - moveSession.lastX, e.clientY - moveSession.lastY, opts.getCamera().zoom
    ));
    moveSession.lastX = e.clientX;
    moveSession.lastY = e.clientY;
    opts.onViewportUpdate();
  });

  bindPointerEnd(assetHeaderEl, (e) => {
    if (!moveSession || moveSession.pointerId !== e.pointerId) return;
    moveSession = null;
    opts.onGestureCommit();
  });

  const activeTouches = new Map<number, { x: number; y: number }>();
  let lastPinch: { dist: number; cx: number; cy: number } | null = null;
  const getPinchState = () => {
    const [a, b] = Array.from(activeTouches.values());
    return { dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), cx: (a.x + b.x) * 0.5, cy: (a.y + b.y) * 0.5 };
  };

  stageEl.addEventListener('touchstart', (e) => {
    if ((e.target as HTMLElement | null)?.closest(UI_STOP_SELECTOR)) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    if (activeTouches.size === 2) lastPinch = getPinchState();
  }, { passive: true });

  stageEl.addEventListener('touchmove', (e) => {
    if (activeTouches.size < 2) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (activeTouches.has(t.identifier)) activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    if (activeTouches.size === 2 && lastPinch) {
      e.preventDefault();
      const cur = getPinchState();
      const cam = opts.getCamera();
      opts.setCamera({ ...cam, panX: cam.panX + (cur.cx - lastPinch.cx), panY: cam.panY + (cur.cy - lastPinch.cy) });
      opts.applyZoom(cam.zoom * (cur.dist / Math.max(1, lastPinch.dist)), true, cur.cx, cur.cy);
      lastPinch = cur;
    }
  }, { passive: false });

  const endTouch = (e: TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) activeTouches.delete(e.changedTouches[i].identifier);
    if (activeTouches.size < 2) lastPinch = null;
  };
  stageEl.addEventListener('touchend', endTouch, { passive: true });
  stageEl.addEventListener('touchcancel', endTouch, { passive: true });

  return { isGestureActive: () => Boolean(panSession || resizeSession || moveSession) };
}
