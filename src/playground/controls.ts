import { ViewMode } from '../engine/index';

export type SourceKind = 'flow' | 'glsl';

export type ControlKey =
  | 'pointerLens'
  | 'flowSpeed'
  | 'turbulence'
  | 'pixelSize'
  | 'bayerDither'
  | 'asciiSize'
  | 'asciiFlicker'
  | 'bloom'
  | 'scanlines'
  | 'curvature';

/**
 * Returns the set of tuning controls that actively affect the WebGL2 render
 * output for the given (view, sourceKind) combination.
 */
export function getRelevantControls(view: ViewMode, sourceKind: SourceKind): Set<ControlKey> {
  const relevant = new Set<ControlKey>(['bloom']);

  if (sourceKind === 'flow') {
    relevant.add('flowSpeed');
    relevant.add('turbulence');
  }

  if (view === 'amalgamation') {
    relevant.add('pointerLens');
    relevant.add('pixelSize');
    relevant.add('bayerDither');
    relevant.add('asciiSize');
    relevant.add('asciiFlicker');
    relevant.add('scanlines');
    relevant.add('curvature');
  } else if (view === 'pixel') {
    relevant.add('pixelSize');
    relevant.add('bayerDither');
  } else if (view === 'ascii') {
    relevant.add('asciiSize');
    relevant.add('asciiFlicker');
  } else if (view === 'crt') {
    relevant.add('scanlines');
    relevant.add('curvature');
  }

  return relevant;
}
