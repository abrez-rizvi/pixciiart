import { describe, expect, it } from 'vitest';
import { getDefaultDesign, getDesignById } from '../src/designs/registry';
import {
  createArtboardPointerState,
  decayArtboardPointerState,
  quantizeRenderDpr,
  triggerArtboardPointerDown,
  updateArtboardPointerMove,
} from '../src/engine/shared-renderer';
import { MAX_ASSET_SIZE, MIN_ASSET_SIZE, MIN_ZOOM } from '../src/playground/viewport';
import {
  ARTBOARD_GAP,
  addArtboard,
  createMultiDesignProject,
  createSingleArtboardProject,
  duplicateArtboard,
  fitBoundsToCamera,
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
} from '../src/project/state';

describe('Multi-asset ProjectSpec model & shared renderer math', () => {
  it('creates single and multi-design projects with non-overlapping layout', () => {
    const flow = getDefaultDesign();
    const horizon = getDesignById('event-horizon')!;
    const poster = getDesignById('brutalist-poster')!;

    const single = createSingleArtboardProject(flow, 1280, 720);
    expect(single.artboards).toHaveLength(1);
    expect(single.artboards[0].customSize).toBe(false);
    expect(isProjectCanvasMode(single, { zoom: 1, panX: 0, panY: 0 })).toBe(false);

    const multi = createMultiDesignProject([flow, horizon, poster], 1280, 720);
    expect(multi.artboards).toHaveLength(3);
    expect(multi.selectedId).toBe(multi.artboards[0].id);
    expect(isProjectCanvasMode(multi, { zoom: 1, panX: 0, panY: 0 })).toBe(true);

    // Check exact horizontal non-overlapping spacing
    const a0 = multi.artboards[0];
    const a1 = multi.artboards[1];
    const a2 = multi.artboards[2];
    expect(a1.x - a1.width / 2 - (a0.x + a0.width / 2)).toBe(ARTBOARD_GAP);
    expect(a2.x - a2.width / 2 - (a1.x + a1.width / 2)).toBe(ARTBOARD_GAP);
    expect(a2.width).toBe(1080);
    expect(a2.height).toBe(1080);
  });

  it('adds, duplicates, removes, selects, and preserves isolated artboard overrides', () => {
    const flow = getDefaultDesign();
    const pulse = getDesignById('pulse-rings')!;

    let proj = createSingleArtboardProject(flow, 1280, 720);
    // Refuses to remove the last remaining artboard
    expect(removeArtboard(proj, proj.artboards[0].id).artboards).toHaveLength(1);

    proj = addArtboard(proj, pulse);
    expect(proj.artboards).toHaveLength(2);
    expect(proj.selectedId).toBe('pulse-rings-1');
    const added = getSelectedArtboard(proj);
    expect(added.x - added.width / 2 - (proj.artboards[0].x + proj.artboards[0].width / 2)).toBe(
      ARTBOARD_GAP
    );

    // Mutate added artboard params & overrides, then duplicate
    proj = updateArtboard(proj, added.id, {
      params: { ...added.params, u_ringRadius: 0.4 },
      overrides: { crt: { bloomStrength: 1.25 } },
    });
    proj = duplicateArtboard(proj, added.id);
    expect(proj.artboards).toHaveLength(3);
    const dup = getSelectedArtboard(proj);
    expect(dup.id).toBe('pulse-rings-1-2');
    expect(dup.params.u_ringRadius).toBe(0.4);
    expect(dup.overrides.crt?.bloomStrength).toBe(1.25);

    // Editing duplicate does NOT mutate original artboard
    proj = updateArtboard(proj, dup.id, {
      params: { ...dup.params, u_ringRadius: 0.2 },
      overrides: { crt: { bloomStrength: 0.3 } },
    });
    expect(proj.artboards[1].params.u_ringRadius).toBe(0.4);
    expect(proj.artboards[1].overrides.crt?.bloomStrength).toBe(1.25);

    // Removing selected picks highest remaining zIndex
    proj = selectArtboard(proj, proj.artboards[0].id, true);
    expect(proj.artboards[0].zIndex).toBeGreaterThan(dup.zIndex);
    proj = removeArtboard(proj, dup.id);
    expect(proj.artboards).toHaveLength(2);
  });

  it('computes world bounds, camera fit, move/resize transforms, and viewport culling', () => {
    const flow = getDefaultDesign();
    const sonar = getDesignById('tactical-sonar')!;
    let proj = createMultiDesignProject([flow, sonar], 1280, 720);

    const bounds = getProjectBounds(proj);
    const cam = fitBoundsToCamera(bounds, 1280, 720, 64, 128);
    expect(cam.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
    expect(cam.zoom).toBeLessThanOrEqual(1);
    expect(cam.panX).toBeCloseTo(-bounds.centerX * cam.zoom, 6);

    const first = proj.artboards[0];
    proj = moveArtboardByScreenDelta(proj, first.id, 50, -25, 0.5);
    expect(proj.artboards[0].x).toBe(first.x + 100);
    expect(proj.artboards[0].y).toBe(first.y - 50);

    const origin = proj.artboards[0];
    proj = resizeArtboardByHandle(proj, origin.id, origin, 'se', 40, 20, 0.5, false);
    expect(proj.artboards[0].width).toBe(Math.min(MAX_ASSET_SIZE, origin.width + 80));
    expect(proj.artboards[0].height).toBe(Math.min(MAX_ASSET_SIZE, origin.height + 40));

    // Tiny resize clamps at MIN_ASSET_SIZE
    const shrunk = resizeArtboardByHandle(proj, origin.id, proj.artboards[0], 'nw', 9000, 9000, 1, false);
    expect(shrunk.artboards[0].width).toBe(MIN_ASSET_SIZE);
    expect(shrunk.artboards[0].height).toBe(MIN_ASSET_SIZE);

    // Viewport culling drops artboards placed far off-screen
    proj = updateArtboard(proj, proj.artboards[1].id, { x: 12000, y: 0 });
    expect(isArtboardVisible(proj.artboards[0], cam, 1280, 720)).toBe(true);
    expect(isArtboardVisible(proj.artboards[1], cam, 1280, 720)).toBe(false);
  });

  it('serializes and validates ProjectSpec JSON roundtrips loudly', () => {
    const proj = createMultiDesignProject(
      [getDefaultDesign(), getDesignById('chrome-mask')!],
      1280,
      720
    );
    const json = serializeProject(proj);
    const parsed = parseProjectSpec(json);
    expect(parsed).toEqual(proj);

    expect(() => parseProjectSpec({ ...proj, schemaVersion: 99 })).toThrow(/schemaVersion/);
    expect(() => parseProjectSpec({ ...proj, artboards: [] })).toThrow(/non-empty array/);
    expect(() => parseProjectSpec({ ...proj, selectedId: 'missing' })).toThrow(/selectedId/);
    expect(() =>
      parseProjectSpec({
        ...proj,
        artboards: [proj.artboards[0], { ...proj.artboards[0] }],
      })
    ).toThrow(/Duplicate artboard id/);
  });

  it('quantizes DPR into bounded cache tiers and decays per-artboard pointer ripples', () => {
    expect(quantizeRenderDpr(0.25, 2)).toBe(0.5);
    expect(quantizeRenderDpr(0.52, 1.5)).toBe(0.75);
    expect(quantizeRenderDpr(0.95, 1)).toBe(1.0);
    expect(quantizeRenderDpr(2.0, 2)).toBe(1.5);

    const ptr = createArtboardPointerState();
    triggerArtboardPointerDown(ptr, 0.3, 0.6);
    expect(ptr.down).toBe(true);
    expect(ptr.ripples[0].strength).toBeCloseTo(0.42, 4);
    expect(ptr.ripples[1].strength).toBeCloseTo(0.95, 4);

    updateArtboardPointerMove(ptr, 0.6, 0.6);
    expect(ptr.ripples[2].strength).toBeCloseTo(0.42, 4);

    decayArtboardPointerState(ptr, 0.1);
    expect(ptr.ripples[1].age).toBeCloseTo(0.1, 4);
    expect(ptr.ripples[1].strength).toBeLessThan(0.95);
    expect(Math.abs(ptr.velU)).toBeLessThan(Math.abs(0.3 * 24));
  });
});
