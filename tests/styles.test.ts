import { describe, expect, it } from 'vitest';
import { getDefaultDesign } from '../src/designs/registry';
import {
  DEFAULT_SCENE_SPEC,
  SpecValidationError,
  VIEW_MODES,
  cloneSceneSpec,
  mergeAndValidateSpec,
} from '../src/engine/types';
import { getRelevantControls } from '../src/playground/controls';
import {
  applySpecPathPatch,
  buildCliRenderCommand,
  createSingleArtboardProject,
  updateArtboard,
} from '../src/project/state';
import {
  getAllStyles,
  getDefaultStyleParams,
  getStyleById,
  isPluggableStyle,
  quantizeStyleTime,
} from '../src/styles/definitions';
import { SPIDERVERSE_STYLE } from '../src/styles/spiderverse';
import { validateStyleDefinition } from '../src/styles/types';

describe('Pluggable style registry, SceneSpec.styles, and Spider-Verse style', () => {
  it('registers spiderverse in VIEW_MODES and exposes validated style metadata', () => {
    expect(VIEW_MODES).toContain('spiderverse');
    expect(isPluggableStyle('spiderverse')).toBe(true);
    expect(isPluggableStyle('amalgamation')).toBe(false);

    const styles = getAllStyles();
    expect(styles.some((s) => s.id === 'spiderverse')).toBe(true);
    expect(getStyleById('spiderverse')).toBe(SPIDERVERSE_STYLE);

    const defaults = getDefaultStyleParams(SPIDERVERSE_STYLE);
    expect(defaults.halftoneStrength).toBe(SPIDERVERSE_STYLE.params[0].defaultValue);
    expect(defaults.frameStep).toBe(12);

    expect(() =>
      validateStyleDefinition({ ...SPIDERVERSE_STYLE, id: 'Bad Slug!' })
    ).toThrow(/Invalid style id/);
  });

  it('merges, clones, and strictly validates SceneSpec.styles overrides', () => {
    const baseClone = cloneSceneSpec(DEFAULT_SCENE_SPEC);
    baseClone.styles.spiderverse.inkStrength = 1.25;
    expect(DEFAULT_SCENE_SPEC.styles.spiderverse.inkStrength).toBe(0.9);

    const merged = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
      view: 'spiderverse',
      styles: {
        spiderverse: { halftoneScale: 1.4, colorBands: 6 },
      },
    });
    expect(merged.view).toBe('spiderverse');
    expect(merged.styles.spiderverse.halftoneScale).toBe(1.4);
    expect(merged.styles.spiderverse.colorBands).toBe(6);
    expect(merged.styles.spiderverse.inkStrength).toBe(0.9);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
        styles: { unknownStyle: { foo: 1 } },
      })
    ).toThrow(SpecValidationError);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
        styles: { spiderverse: { halftoneScale: 99 } },
      })
    ).toThrow(/out of bounds/);

    expect(() =>
      mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
        styles: { spiderverse: { frameStep: 12.5 } },
      })
    ).toThrow(/integer/);
  });

  it('quantizes stepped animation cadence deterministically when frameStep > 0', () => {
    expect(quantizeStyleTime(0.11, SPIDERVERSE_STYLE, { frameStep: 12 })).toBeCloseTo(1 / 12, 6);
    expect(quantizeStyleTime(0.24, SPIDERVERSE_STYLE, { frameStep: 12 })).toBeCloseTo(2 / 12, 6);
    expect(quantizeStyleTime(0.11, SPIDERVERSE_STYLE, { frameStep: 0 })).toBe(0.11);
  });

  it('supports 3-part styles.* patching, CLI command emission, and control visibility', () => {
    let overrides = applySpecPathPatch({}, 'styles.spiderverse.halftoneScale', '1.35');
    overrides = applySpecPathPatch(overrides, 'style.spiderverse.colorBands', '4');
    expect(overrides.styles?.spiderverse?.halftoneScale).toBe(1.35);
    expect(overrides.styles?.spiderverse?.colorBands).toBe(4);

    expect(() => applySpecPathPatch({}, 'styles.spiderverse.halftoneScale', '99')).toThrow(
      /out of bounds/
    );
    expect(() => applySpecPathPatch({}, 'styles.missing.x', '1')).toThrow(/unknown style/);

    const proj = createSingleArtboardProject(getDefaultDesign(), 800, 600, {
      viewOverride: 'spiderverse',
    });
    const item = updateArtboard(proj, proj.artboards[0].id, { overrides }).artboards[0];
    const cmd = buildCliRenderCommand(item);
    expect(cmd).toContain('--view spiderverse');
    expect(cmd).toContain('--set styles.spiderverse.halftoneScale=1.35');
    expect(cmd).toContain('--set styles.spiderverse.colorBands=4');

    expect([...getRelevantControls('spiderverse', 'flow')].sort()).toEqual([
      'bloom',
      'flowSpeed',
      'turbulence',
    ]);
    expect([...getRelevantControls('spiderverse', 'canvas')].sort()).toEqual(['bloom']);
  });
});
