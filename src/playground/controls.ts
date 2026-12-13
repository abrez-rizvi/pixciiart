import { CoreViewMode, ViewMode } from '../engine/types';
import { isPluggableStyle } from '../styles/definitions';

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

const VIEW_CONTROLS: Record<CoreViewMode, readonly ControlKey[]> = {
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
  const viewSpecific = isPluggableStyle(view) ? [] : VIEW_CONTROLS[view as CoreViewMode];
  const relevant = new Set<ControlKey>(['bloom', ...viewSpecific]);
  if (sourceKind === 'flow') {
    relevant.add('flowSpeed');
    relevant.add('turbulence');
  }
  return relevant;
}
