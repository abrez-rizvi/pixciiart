import { ViewMode } from '../engine/index';

export type SourceKind = 'flow' | 'glsl' | 'canvas';

export type ControlKey =
  | 'pointerLens'
  | 'flowSpeed'
  | 'turbulence'
  | 'pixelSize'
  | 'bayerDither'
  | 'asciiSize'
  | 'asciiFlicker'
  | 'asciiColorMix'
  | 'bloom'
  | 'scanlines'
  | 'curvature';

const VIEW_CONTROLS: Record<ViewMode, readonly ControlKey[]> = {
  amalgamation: [
    'pointerLens',
    'pixelSize',
    'bayerDither',
    'asciiSize',
    'asciiFlicker',
    'asciiColorMix',
    'scanlines',
    'curvature',
  ],
  pixel: ['pixelSize', 'bayerDither'],
  ascii: ['asciiSize', 'asciiFlicker', 'asciiColorMix'],
  crt: ['scanlines', 'curvature'],
};

/**
 * Returns the set of tuning controls that actively affect the WebGL2 render
 * output for the given (view, sourceKind) combination.
 */
export function getRelevantControls(view: ViewMode, sourceKind: SourceKind): Set<ControlKey> {
  const relevant = new Set<ControlKey>(['bloom', ...VIEW_CONTROLS[view]]);
  if (sourceKind === 'flow') {
    relevant.add('flowSpeed');
    relevant.add('turbulence');
  }
  return relevant;
}
