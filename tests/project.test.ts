import { describe, expect, it } from 'vitest';
import { getDefaultDesign, getDesignById } from '../src/designs/registry';
import {
  createArtboardPointerState,
  decayArtboardPointerState,
  quantizeRenderDpr,
  triggerArtboardPointerDown,
  updateArtboardPointerMove,
} from '../src/engine/shared-renderer';
import { MAX_ASSET_SIZE, MIN_ASSET_SIZE, MIN_ZOOM } from '../src/project/types';
import {
  ARTBOARD_GAP,
  addArtboard,
  addExternalArtboard,
  applySpecPathPatch,
  buildCliRenderCommand,
  createExternalArtboardProject,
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
  zoomCameraAtPoint,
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
    // Anchors top-left corner during SE resize
    expect(proj.artboards[0].x - proj.artboards[0].width / 2).toBeCloseTo(
      origin.x - origin.width / 2,
      6
    );
    expect(proj.artboards[0].y - proj.artboards[0].height / 2).toBeCloseTo(
      origin.y - origin.height / 2,
      6
    );

    // Aspect-ratio lock on SE preserves aspect ratio
    const locked = resizeArtboardByHandle(proj, origin.id, origin, 'se', 150, 20, 1, true);
    expect(locked.artboards[0].width / locked.artboards[0].height).toBeCloseTo(
      origin.width / origin.height,
      2
    );

    // Camera zoom keeps world point under cursor stationary
    const cursorX = 940;
    const cursorY = 210;
    const wxBefore = (cursorX - 640 - cam.panX) / cam.zoom;
    const wyBefore = (cursorY - 360 - cam.panY) / cam.zoom;
    const zoomedCam = zoomCameraAtPoint(cam, 0.35, cursorX, cursorY, 1280, 720);
    expect(640 + zoomedCam.panX + wxBefore * zoomedCam.zoom).toBeCloseTo(cursorX, 6);
    expect(360 + zoomedCam.panY + wyBefore * zoomedCam.zoom).toBeCloseTo(cursorY, 6);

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
      [getDefaultDesign(), getDesignById('brutalist-poster')!],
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

  it('supports externalSource artboards, spec path patching, and CLI command generation', () => {
    let extProj = createExternalArtboardProject(
      { kind: 'image', path: 'input assets/62c3736ac10910689dc7671582fbc52b~2.jpg' },
      { width: 800, height: 600, view: 'crt' }
    );
    expect(extProj.artboards[0].designId).toBe('external-image');
    expect(extProj.artboards[0].externalSource?.kind).toBe('image');

    extProj = addExternalArtboard(
      extProj,
      { kind: 'video', path: 'input assets/firewatch.mp4', posterPath: 'input assets/poster.jpg' },
      { width: 1280, height: 720, view: 'amalgamation' }
    );
    expect(extProj.artboards).toHaveLength(2);
    expect(extProj.artboards[1].externalSource?.kind).toBe('video');

    const roundtrip = parseProjectSpec(serializeProject(extProj));
    expect(roundtrip).toEqual(extProj);

    expect(() =>
      parseProjectSpec({
        ...extProj,
        artboards: [{ ...extProj.artboards[0], externalSource: { kind: 'audio', path: 'a.mp3' } }],
      })
    ).toThrow(/externalSource\.kind/);

    // Spec path patching validates bounds, types, strings, and enums
    let overrides = applySpecPathPatch({}, 'crt.bloomStrength', '1.35');
    overrides = applySpecPathPatch(overrides, 'palette.cyan', '#00ffcc');
    overrides = applySpecPathPatch(overrides, 'routing.lensMode', 'ascii');
    overrides = applySpecPathPatch(overrides, 'pixel.ditherMatrix', '4');
    expect(overrides.crt?.bloomStrength).toBe(1.35);
    expect(overrides.palette?.cyan).toBe('#00ffcc');
    expect(overrides.routing?.lensMode).toBe('ascii');
    expect(overrides.pixel?.ditherMatrix).toBe(4);

    expect(() => applySpecPathPatch({}, 'crt.bloomStrength', '99')).toThrow(/out of bounds/);
    expect(() => applySpecPathPatch({}, 'bad.key', '1')).toThrow(/unknown spec section/);
    expect(() => applySpecPathPatch({}, 'crt.scanlines', 'not-a-number')).toThrow(/finite number/);

    // CLI command generation (project mode vs standalone mode)
    const projCmd = buildCliRenderCommand(extProj.artboards[0], { projectFile: 'project.json' });
    expect(projCmd).toContain('pixciirt render project.json --item');

    const standaloneItem = updateArtboard(extProj, extProj.artboards[0].id, { overrides }).artboards[0];
    const standaloneCmd = buildCliRenderCommand(standaloneItem, { time: 2.5 });
    expect(standaloneCmd).toContain('--view crt');
    expect(standaloneCmd).toContain('--size 800x600');
    expect(standaloneCmd).toContain('--set crt.bloomStrength=1.35');
    expect(standaloneCmd).toContain('--time 2.5');
  });
});
