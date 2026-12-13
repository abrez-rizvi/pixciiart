import { describe, expect, it } from 'vitest';
import { getAllDesigns, getDefaultDesign, getDesignById } from '../src/designs/registry';
import {
  DesignDefinition,
  buildDesignSpec,
  clampParamValues,
  validateDesignDefinition,
} from '../src/designs/types';
import { parsePreviewParams } from '../src/playground/preview-params';
import { applyFixedAssetSize, createInitialViewport } from '../src/playground/viewport';

describe('Design registry & authoring surface', () => {
  it('auto-discovers valid registered designs in deterministic order', () => {
    const designs = getAllDesigns();
    expect(designs.map((d) => d.id)).toEqual([
      'flow-ribbons',
      'pulse-rings',
      'event-horizon',
      'tactical-sonar',
      'seismic-topo',
      'brutalist-poster',
      'lissajous-scope',
      'aurora-curtain',
      'singularity-mono',
      'red-grid-entity',
      'chrome-mask',
      'quantum-collage',
      'orbital-reach',
      'orbital-express',
      'phosphor-melt',
      'liquid-chrome',
      'firewatch-live',
    ]);
    expect(getDefaultDesign().id).toBe('flow-ribbons');
    expect(getDesignById('pulse-rings')?.kind).toBe('glsl');
    expect(getDesignById('event-horizon')?.kind).toBe('glsl');
    expect(getDesignById('tactical-sonar')?.renderCanvas).toBeTypeOf('function');
    expect(getDesignById('brutalist-poster')?.defaultSize).toEqual({ width: 1080, height: 1080 });
    expect(getDesignById('chrome-mask')?.badge).toBe('IMG');
    expect(getDesignById('firewatch-live')?.badge).toBe('VID');
    for (const d of designs) {
      expect(() => validateDesignDefinition(d)).not.toThrow();
      if (d.kind === 'glsl') {
        const spec = buildDesignSpec(d, clampParamValues(d));
        expect(spec.source.type).toBe('glsl');
      }
      if (d.kind === 'canvas') {
        expect(typeof d.renderCanvas).toBe('function');
      }
    }
  });

  it('builds specs for flow, glsl, and canvas designs with clamped param uniforms', () => {
    const flowSpec = buildDesignSpec(getDefaultDesign(), {});
    expect(flowSpec.source).toEqual({ type: 'builtin', preset: 'flowRibbons' });

    const pulse = getDesignById('pulse-rings')!;
    const pulseParams = clampParamValues(pulse, { u_ringRadius: 0.99, u_waveFreq: 12, unknown: 5 });
    expect(pulseParams).toEqual({ u_ringRadius: 0.44, u_waveFreq: 12 });

    const pulseSpec = buildDesignSpec(pulse, pulseParams, { viewOverride: 'crt' });
    expect(pulseSpec.view).toBe('crt');
    expect(pulseSpec.source.type).toBe('glsl');
    if (pulseSpec.source.type === 'glsl') {
      expect(pulseSpec.source.uniforms).toEqual({ u_ringRadius: 0.44, u_waveFreq: 12 });
    }

    const canvasDesign: DesignDefinition = {
      id: 'canvas-test',
      name: 'Canvas Test',
      description: 'Validates Canvas2D spec building.',
      kind: 'canvas',
      defaultView: 'pixel',
      spec: { pixel: { pixelSize: 8 } },
      renderCanvas: () => {},
    };
    expect(() => validateDesignDefinition(canvasDesign)).not.toThrow();
    expect(() => buildDesignSpec(canvasDesign, {})).toThrow(/mediaCanvas/);
  });

  it('rejects invalid design definitions loudly', () => {
    const baseGlsl: DesignDefinition = {
      id: 'valid-glsl',
      name: 'Valid',
      description: 'Desc',
      kind: 'glsl',
      spec: { source: { type: 'glsl', fragmentShader: 'void main(){}' } },
    };

    expect(() => validateDesignDefinition({ ...baseGlsl, id: 'Bad Slug' })).toThrow(/Invalid design id/);
    expect(() =>
      validateDesignDefinition({
        ...baseGlsl,
        kind: 'canvas',
        spec: {},
      })
    ).toThrow(/renderCanvas/);
    expect(() =>
      validateDesignDefinition({
        ...baseGlsl,
        defaultSize: { width: 80, height: 800 },
      })
    ).toThrow(/defaultSize/);
    expect(() =>
      validateDesignDefinition({
        ...baseGlsl,
        params: [
          {
            key: 'u_bad',
            label: 'Bad',
            min: 0,
            max: 1,
            step: 0.1,
            defaultValue: 2,
          },
        ],
      })
    ).toThrow(/out of \[0, 1\]/);
  });

  it('parses deterministic preview URL query parameters and flags invalid entries', () => {
    const parsed = parsePreviewParams(
      '?design=pulse-rings&view=crt&t=2.5&w=720&h=720&hud=0&controls=1&p.u_ringRadius=0.35'
    );
    expect(parsed.designId).toBe('pulse-rings');
    expect(parsed.view).toBe('crt');
    expect(parsed.time).toBe(2.5);
    expect(parsed.autoplay).toBe(false);
    expect(parsed.width).toBe(720);
    expect(parsed.height).toBe(720);
    expect(parsed.hud).toBe(false);
    expect(parsed.controlsOpen).toBe(true);
    expect(parsed.params).toEqual({ u_ringRadius: 0.35 });
    expect(parsed.warnings).toEqual([]);

    const playingOverride = parsePreviewParams('?t=1.0&play=1&view=nope&w=20&p.x=abc');
    expect(playingOverride.autoplay).toBe(true);
    expect(playingOverride.view).toBeUndefined();
    expect(playingOverride.width).toBeUndefined();
    expect(playingOverride.params).toEqual({});
    expect(playingOverride.warnings).toHaveLength(3);

    const multi = parsePreviewParams('?designs=event-horizon, tactical-sonar ,chrome-mask');
    expect(multi.designIds).toEqual(['event-horizon', 'tactical-sonar', 'chrome-mask']);
    expect(multi.warnings).toEqual([]);
  });

  it('applies fixed design asset dimensions cleanly in viewport state', () => {
    const init = createInitialViewport(1280, 720);

    const small = applyFixedAssetSize(init, 720, 720, 1280, 720);
    expect(small.assetWidth).toBe(720);
    expect(small.assetHeight).toBe(720);
    expect(small.customSize).toBe(true);
    expect(small.zoom).toBeCloseTo((720 - 120) / 720, 4);

    const compact = applyFixedAssetSize(init, 500, 400, 1280, 720);
    expect(compact.zoom).toBe(1);
    expect(compact.customSize).toBe(true);
  });
});
