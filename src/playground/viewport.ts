export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 8.0;
export const MIN_ASSET_SIZE = 160;
export const MAX_ASSET_SIZE = 2400;

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ViewportState {
  zoom: number;
  panX: number;
  panY: number;
  assetX: number;
  assetY: number;
  assetWidth: number;
  assetHeight: number;
  customSize: boolean;
}

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createInitialViewport(viewportW: number, viewportH: number): ViewportState {
  return {
    zoom: 1,
    panX: 0,
    panY: 0,
    assetX: 0,
    assetY: 0,
    assetWidth: Math.max(MIN_ASSET_SIZE, Math.round(viewportW)),
    assetHeight: Math.max(MIN_ASSET_SIZE, Math.round(viewportH)),
    customSize: false,
  };
}

/**
 * Returns true once zoomed out past the 1.0 threshold or once the asset has a custom canvas size.
 */
export function isCanvasMode(state: ViewportState): boolean {
  return state.zoom < 0.999 || state.customSize;
}

export function zoomAtPoint(
  state: ViewportState,
  nextZoom: number,
  screenX: number,
  screenY: number,
  viewportW: number,
  viewportH: number
): ViewportState {
  const safeNextZoom = clamp(
    Number.isFinite(nextZoom) ? nextZoom : state.zoom,
    MIN_ZOOM,
    MAX_ZOOM
  );
  // Snap cleanly to 1.0 when stepping right onto 100%
  const snappedZoom = Math.abs(safeNextZoom - 1) < 0.002 ? 1 : safeNextZoom;

  const cx = viewportW * 0.5;
  const cy = viewportH * 0.5;
  const worldX = (screenX - cx - state.panX) / state.zoom;
  const worldY = (screenY - cy - state.panY) / state.zoom;

  return {
    ...state,
    zoom: snappedZoom,
    panX: screenX - cx - worldX * snappedZoom,
    panY: screenY - cy - worldY * snappedZoom,
  };
}

export function panViewport(
  state: ViewportState,
  dxScreen: number,
  dyScreen: number
): ViewportState {
  return {
    ...state,
    panX: state.panX + dxScreen,
    panY: state.panY + dyScreen,
  };
}

export function moveAsset(
  state: ViewportState,
  dxScreen: number,
  dyScreen: number
): ViewportState {
  const invZoom = 1 / Math.max(MIN_ZOOM, state.zoom);
  return {
    ...state,
    assetX: state.assetX + dxScreen * invZoom,
    assetY: state.assetY + dyScreen * invZoom,
    customSize: true,
  };
}

export function applyAssetResize(
  origin: ViewportState,
  handle: ResizeHandle,
  dxScreen: number,
  dyScreen: number,
  lockAspect = false
): ViewportState {
  const invZoom = 1 / Math.max(MIN_ZOOM, origin.zoom);
  const dwX = dxScreen * invZoom;
  const dwY = dyScreen * invZoom;

  const left0 = origin.assetX - origin.assetWidth * 0.5;
  const right0 = origin.assetX + origin.assetWidth * 0.5;
  const top0 = origin.assetY - origin.assetHeight * 0.5;
  const bottom0 = origin.assetY + origin.assetHeight * 0.5;

  const movesW = handle === 'nw' || handle === 'w' || handle === 'sw';
  const movesE = handle === 'ne' || handle === 'e' || handle === 'se';
  const movesN = handle === 'nw' || handle === 'n' || handle === 'ne';
  const movesS = handle === 'sw' || handle === 's' || handle === 'se';

  let left = movesW ? clamp(left0 + dwX, right0 - MAX_ASSET_SIZE, right0 - MIN_ASSET_SIZE) : left0;
  let right = movesE ? clamp(right0 + dwX, left0 + MIN_ASSET_SIZE, left0 + MAX_ASSET_SIZE) : right0;
  let top = movesN ? clamp(top0 + dwY, bottom0 - MAX_ASSET_SIZE, bottom0 - MIN_ASSET_SIZE) : top0;
  let bottom = movesS ? clamp(bottom0 + dwY, top0 + MIN_ASSET_SIZE, top0 + MAX_ASSET_SIZE) : bottom0;

  if (lockAspect) {
    const aspect = origin.assetWidth / Math.max(1, origin.assetHeight);
    let w = right - left;
    let h = bottom - top;
    const fitWidth = () => {
      h = clamp(w / aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE);
      w = clamp(h * aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE);
    };
    const fitHeight = () => {
      w = clamp(h * aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE);
      h = clamp(w / aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE);
    };

    if ((movesW || movesE) && !(movesN || movesS)) {
      fitWidth();
      top = origin.assetY - h * 0.5;
      bottom = origin.assetY + h * 0.5;
    } else if ((movesN || movesS) && !(movesW || movesE)) {
      fitHeight();
      left = origin.assetX - w * 0.5;
      right = origin.assetX + w * 0.5;
    } else if (Math.abs(w - origin.assetWidth) >= Math.abs(h - origin.assetHeight) * aspect) {
      fitWidth();
    } else {
      fitHeight();
    }

    if (movesW) left = right0 - w;
    else if (movesE) right = left0 + w;
    if (movesN) top = bottom0 - h;
    else if (movesS) bottom = top0 + h;
  }

  const nextWidth = Math.round(clamp(right - left, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const nextHeight = Math.round(clamp(bottom - top, MIN_ASSET_SIZE, MAX_ASSET_SIZE));

  if (movesW && !movesE) {
    left = right - nextWidth;
  } else {
    right = left + nextWidth;
  }
  if (movesN && !movesS) {
    top = bottom - nextHeight;
  } else {
    bottom = top + nextHeight;
  }

  return {
    ...origin,
    assetX: (left + right) * 0.5,
    assetY: (top + bottom) * 0.5,
    assetWidth: nextWidth,
    assetHeight: nextHeight,
    customSize: true,
  };
}

export function getAssetScreenRect(
  state: ViewportState,
  viewportW: number,
  viewportH: number
): ScreenRect {
  const worldLeft = state.assetX - state.assetWidth * 0.5;
  const worldTop = state.assetY - state.assetHeight * 0.5;
  return {
    left: viewportW * 0.5 + state.panX + worldLeft * state.zoom,
    top: viewportH * 0.5 + state.panY + worldTop * state.zoom,
    width: state.assetWidth * state.zoom,
    height: state.assetHeight * state.zoom,
  };
}

export function syncViewportResize(
  state: ViewportState,
  nextViewportW: number,
  nextViewportH: number
): ViewportState {
  if (state.customSize) {
    return state;
  }
  return {
    ...state,
    assetWidth: Math.max(MIN_ASSET_SIZE, Math.round(nextViewportW)),
    assetHeight: Math.max(MIN_ASSET_SIZE, Math.round(nextViewportH)),
  };
}

export function resetZoomAndPan(state: ViewportState): ViewportState {
  return {
    ...state,
    zoom: 1,
    panX: 0,
    panY: 0,
    ...(state.customSize ? {} : { assetX: 0, assetY: 0 }),
  };
}

export function resetAssetToViewport(
  state: ViewportState,
  viewportW: number,
  viewportH: number
): ViewportState {
  return {
    ...state,
    assetX: 0,
    assetY: 0,
    assetWidth: Math.max(MIN_ASSET_SIZE, Math.round(viewportW)),
    assetHeight: Math.max(MIN_ASSET_SIZE, Math.round(viewportH)),
    customSize: false,
  };
}

export function applyFixedAssetSize(
  state: ViewportState,
  width: number,
  height: number,
  viewportW: number,
  viewportH: number
): ViewportState {
  const assetWidth = Math.round(clamp(width, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const assetHeight = Math.round(clamp(height, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const availW = Math.max(MIN_ASSET_SIZE, viewportW - 48);
  const availH = Math.max(MIN_ASSET_SIZE, viewportH - 120);
  const fitZoom = Math.min(1, Math.max(MIN_ZOOM, Math.min(availW / assetWidth, availH / assetHeight)));

  return {
    ...state,
    zoom: fitZoom,
    panX: 0,
    panY: 0,
    assetX: 0,
    assetY: 0,
    assetWidth,
    assetHeight,
    customSize: true,
  };
}
