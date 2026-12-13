import { describe, expect, it } from 'vitest';
import {
  cellToScreenCoords,
  charToAtlasIndex,
  computeGridMetrics,
  encodeRampIndices,
  screenToCellCoords,
  unwarpBarrelUv,
  warpBarrelUv,
} from '../src/engine/font-atlas';

describe('Font atlas & barrel-aware coordinate bridge', () => {
  it('maps printable ASCII to 16x6 atlas indices and falls back to space', () => {
    expect(charToAtlasIndex(' ')).toBe(0);
    expect(charToAtlasIndex('@')).toBe(32);
    expect(charToAtlasIndex('~')).toBe(94);
    expect(charToAtlasIndex('\n')).toBe(0);

    const ramp = encodeRampIndices('@:.');
    expect(ramp[0]).toBe(charToAtlasIndex('@'));
    expect(ramp[1]).toBe(charToAtlasIndex(':'));
    expect(ramp[2]).toBe(charToAtlasIndex('.'));
  });

  it('inverts barrel distortion accurately across interior and corner UVs', () => {
    const k = 0.085;
    for (const [u, v] of [
      [0.5, 0.5],
      [0.2, 0.3],
      [0.85, 0.15],
      [0.12, 0.88],
    ]) {
      const warped = warpBarrelUv(u, v, k);
      const recovered = unwarpBarrelUv(warped.u, warped.v, k);
      expect(recovered.u).toBeCloseTo(u, 6);
      expect(recovered.v).toBeCloseTo(v, 6);
    }
  });

  it('round-trips cellToScreen -> screenToCell with zero and active CRT curvature', () => {
    const metrics = computeGridMetrics(1280, 720, 2, 11, 0.6);
    expect(metrics.cols).toBeGreaterThan(100);
    expect(metrics.rows).toBeGreaterThan(40);

    for (const curvature of [0, 0.085, 0.16]) {
      for (const [col, row] of [
        [2, 2],
        [Math.floor(metrics.cols / 2), Math.floor(metrics.rows / 2)],
        [metrics.cols - 3, metrics.rows - 3],
      ]) {
        const pt = cellToScreenCoords(col, row, 1280, 720, metrics, curvature);
        const back = screenToCellCoords(pt.x, pt.y, 1280, 720, metrics, curvature);
        expect(back).toEqual({ col, row });
      }
    }
  });
});
