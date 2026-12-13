import { describe, expect, it } from 'vitest';
import {
  MAX_ASSET_SIZE,
  MAX_ZOOM,
  MIN_ASSET_SIZE,
  MIN_ZOOM,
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
} from '../src/playground/viewport';

describe('Viewport zoom, canvas threshold, and resizable asset math', () => {
  it('starts at 100% fullscreen non-canvas mode and transitions past 1.0 zoom-out threshold', () => {
    const initial = createInitialViewport(1280, 720);
    expect(initial.zoom).toBe(1);
    expect(isCanvasMode(initial)).toBe(false);

    // Zooming in keeps canvas mode false (unless customSize is true)
    const zoomedIn = zoomAtPoint(initial, 2.0, 640, 360, 1280, 720);
    expect(zoomedIn.zoom).toBe(2.0);
    expect(isCanvasMode(zoomedIn)).toBe(false);

    // Zooming out past 1.0 is NOT clamped to 1.0 and activates studio canvas mode
    const zoomedOut = zoomAtPoint(initial, 0.45, 640, 360, 1280, 720);
    expect(zoomedOut.zoom).toBe(0.45);
    expect(isCanvasMode(zoomedOut)).toBe(true);

    // Extreme zoom out / in clamps at MIN_ZOOM and MAX_ZOOM
    expect(zoomAtPoint(initial, 0.001, 640, 360, 1280, 720).zoom).toBe(MIN_ZOOM);
    expect(zoomAtPoint(initial, 50, 640, 360, 1280, 720).zoom).toBe(MAX_ZOOM);
  });

  it('keeps the world point under cursor stationary when zooming at arbitrary screen coordinates', () => {
    const initial = createInitialViewport(1280, 720);
    const cursorX = 940;
    const cursorY = 210;

    // World point before zoom
    const wxBefore = (cursorX - 640 - initial.panX) / initial.zoom;
    const wyBefore = (cursorY - 360 - initial.panY) / initial.zoom;

    const zoomed = zoomAtPoint(initial, 0.35, cursorX, cursorY, 1280, 720);
    const sxAfter = 640 + zoomed.panX + wxBefore * zoomed.zoom;
    const syAfter = 360 + zoomed.panY + wyBefore * zoomed.zoom;

    expect(sxAfter).toBeCloseTo(cursorX, 6);
    expect(syAfter).toBeCloseTo(cursorY, 6);
  });

  it('resizes asset cleanly across corners/edges under zoom, anchors opposite edge, and clamps bounds', () => {
    const base = zoomAtPoint(createInitialViewport(1000, 600), 0.5, 500, 300, 1000, 600);
    // At zoom 0.5, +100px screen drag on 'se' handle expands asset by +200px in world space
    const expanded = applyAssetResize(base, 'se', 100, 50, false);
    expect(expanded.customSize).toBe(true);
    expect(expanded.assetWidth).toBe(1200);
    expect(expanded.assetHeight).toBe(700);
    // Top-left corner (left0 = -500, top0 = -300) remains anchored
    expect(expanded.assetX - expanded.assetWidth / 2).toBe(-500);
    expect(expanded.assetY - expanded.assetHeight / 2).toBe(-300);

    // Dragging 'nw' handle inward shrinks toward MIN_ASSET_SIZE while anchoring bottom-right
    const shrunk = applyAssetResize(base, 'nw', 900, 900, false);
    expect(shrunk.assetWidth).toBe(MIN_ASSET_SIZE);
    expect(shrunk.assetHeight).toBe(MIN_ASSET_SIZE);
    expect(shrunk.assetX + shrunk.assetWidth / 2).toBe(500);
    expect(shrunk.assetY + shrunk.assetHeight / 2).toBe(300);

    // Aspect-ratio lock on 'se' preserves 1000/600 = 5/3
    const locked = applyAssetResize(base, 'se', 150, 20, true);
    expect(locked.assetWidth / locked.assetHeight).toBeCloseTo(1000 / 600, 2);

    // Huge drag clamps at MAX_ASSET_SIZE
    const huge = applyAssetResize(base, 'e', 5000, 0, false);
    expect(huge.assetWidth).toBe(MAX_ASSET_SIZE);
  });

  it('computes screen rect, panning, asset move, and viewport sync/reset properly', () => {
    let state = zoomAtPoint(createInitialViewport(1200, 800), 0.5, 600, 400, 1200, 800);
    state = panViewport(state, 40, -20);
    state = moveAsset(state, 50, 25); // +100, +50 in world space at zoom 0.5

    const rect = getAssetScreenRect(state, 1200, 800);
    // assetX=100, width=1200 => worldLeft=-500 => screenLeft = 600 + 40 + (-500)*0.5 = 390
    expect(rect.left).toBe(390);
    expect(rect.width).toBe(600);
    expect(rect.height).toBe(400);

    // syncViewportResize does not overwrite customSize assets
    const syncedCustom = syncViewportResize(state, 800, 600);
    expect(syncedCustom.assetWidth).toBe(1200);

    const resetZoom = resetZoomAndPan(state);
    expect(resetZoom.zoom).toBe(1);
    expect(resetZoom.panX).toBe(0);
    expect(resetZoom.customSize).toBe(true);
    expect(isCanvasMode(resetZoom)).toBe(true);

    const resetFit = resetAssetToViewport(resetZoom, 800, 600);
    expect(resetFit.customSize).toBe(false);
    expect(resetFit.assetWidth).toBe(800);
    expect(resetFit.assetHeight).toBe(600);
    expect(isCanvasMode(resetFit)).toBe(false);
  });
});
