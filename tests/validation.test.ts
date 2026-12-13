import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_SPEC,
  SpecValidationError,
  mergeAndValidateSpec,
  parseCellColor,
  parseHexColor,
  validatePinnedCells,
  validateViewMode,
} from '../src/engine/types';

describe('SceneSpec validation', () => {
  it('returns an isolated clone of DEFAULT_SCENE_SPEC when partial is undefined', () => {
    const spec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC);
    expect(spec).toEqual(DEFAULT_SCENE_SPEC);
    expect(spec).not.toBe(DEFAULT_SCENE_SPEC);
    spec.flow.speed = 2.5;
    expect(DEFAULT_SCENE_SPEC.flow.speed).toBe(1.0);
  });

  it('deep-merges valid partial overrides without mutating base', () => {
    const next = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
      view: 'pixel',
      pixel: { pixelSize: 8, ditherMatrix: 4 },
      palette: { cyan: '#0ff' },
    });
    expect(next.view).toBe('pixel');
    expect(next.pixel.pixelSize).toBe(8);
    expect(next.pixel.ditherMatrix).toBe(4);
    expect(next.pixel.ditherStrength).toBe(DEFAULT_SCENE_SPEC.pixel.ditherStrength);
    expect(next.palette.cyan).toBe('#0ff');
    expect(DEFAULT_SCENE_SPEC.view).toBe('amalgamation');
  });

  it('rejects unknown top-level and nested properties loudly', () => {
    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { unknownFlag: true })
    ).toThrowError(SpecValidationError);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { crt: { fakeKnob: 1 } })
    ).toThrowError(/crt\.fakeKnob/);
  });

  it('rejects out-of-range numbers, NaN, and invalid routing bands', () => {
    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { flow: { speed: Number.NaN } })
    ).toThrowError(SpecValidationError);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { pixel: { pixelSize: 1 } })
    ).toThrowError(/pixel\.pixelSize/);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { routing: { pixelMin: 0.8, pixelMax: 0.5 } })
    ).toThrowError(/routing\.pixelMin/);
  });

  it('rejects invalid colors, ramps, view modes, and pinned cells', () => {
    expect(() => parseHexColor('not-a-color')).toThrowError(SpecValidationError);
    expect(() => validateViewMode('3d')).toThrowError(SpecValidationError);
    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { ascii: { ramp: '@' } })
    ).toThrowError(/ascii\.ramp/);
    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, { ascii: { ramp: '@\n#' } })
    ).toThrowError(/ascii\.ramp/);

    expect(() =>
      validatePinnedCells([{ col: 1.5, row: 0, ch: 'A' }])
    ).toThrowError(/cells\[0\]\.col/);

    expect(parseCellColor('#0f8')).toEqual([0, 255, 136, 255]);
    expect(parseCellColor([1, 0.5, 0])).toEqual([255, 128, 0, 255]);
    expect(parseCellColor([12, 200, 255, 128])).toEqual([12, 200, 255, 128]);
  });
});
