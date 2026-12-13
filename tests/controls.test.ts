import { describe, expect, it } from 'vitest';
import { getRelevantControls } from '../src/playground/controls';

describe('Control visibility mapping by view and source', () => {
  it('shows all controls in amalgamation + flow mode', () => {
    const controls = getRelevantControls('amalgamation', 'flow');
    expect([...controls].sort()).toEqual([
      'asciiColorMix',
      'asciiFlicker',
      'asciiSize',
      'bayerDither',
      'bloom',
      'curvature',
      'flowSpeed',
      'pixelSize',
      'pointerLens',
      'scanlines',
      'turbulence',
    ]);
  });

  it('hides pixel, ascii, and pointer lens controls in crt mode', () => {
    const controls = getRelevantControls('crt', 'flow');
    expect([...controls].sort()).toEqual([
      'bloom',
      'curvature',
      'flowSpeed',
      'scanlines',
      'turbulence',
    ]);
    expect(controls.has('pixelSize')).toBe(false);
    expect(controls.has('bayerDither')).toBe(false);
    expect(controls.has('asciiSize')).toBe(false);
    expect(controls.has('asciiFlicker')).toBe(false);
    expect(controls.has('asciiColorMix')).toBe(false);
    expect(controls.has('pointerLens')).toBe(false);
  });

  it('shows only pixel, flow, and bloom controls in pixel mode', () => {
    const controls = getRelevantControls('pixel', 'flow');
    expect([...controls].sort()).toEqual([
      'bayerDither',
      'bloom',
      'flowSpeed',
      'pixelSize',
      'turbulence',
    ]);
  });

  it('shows only ascii, flow, and bloom controls in ascii mode', () => {
    const controls = getRelevantControls('ascii', 'flow');
    expect([...controls].sort()).toEqual([
      'asciiColorMix',
      'asciiFlicker',
      'asciiSize',
      'bloom',
      'flowSpeed',
      'turbulence',
    ]);
  });

  it('hides flowSpeed and turbulence when Custom GLSL source is active', () => {
    expect([...getRelevantControls('crt', 'glsl')].sort()).toEqual([
      'bloom',
      'curvature',
      'scanlines',
    ]);
    expect([...getRelevantControls('pixel', 'glsl')].sort()).toEqual([
      'bayerDither',
      'bloom',
      'pixelSize',
    ]);
    expect([...getRelevantControls('ascii', 'glsl')].sort()).toEqual([
      'asciiColorMix',
      'asciiFlicker',
      'asciiSize',
      'bloom',
    ]);
    expect([...getRelevantControls('crt', 'canvas')].sort()).toEqual([
      'bloom',
      'curvature',
      'scanlines',
    ]);
  });
});
