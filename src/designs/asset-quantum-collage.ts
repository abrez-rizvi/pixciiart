import srcUrl from '../../input assets/54c8beaf8eabad500477a9a7d53e9b53.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'quantum-collage',
  name: 'Quantum Collage',
  description: 'Mixed-media physics zine with wireframe mesh, four-point star, and equation sheets.',
  order: 13,
  src: srcUrl,
  defaultSize: { width: 608, height: 1080 },
  baseContrast: 1.22,
  baseBrightness: 0.95,
  baseSaturate: 1.2,
  defaultSignalBoost: 1.15,
  defaultMotion: 0.45,
  defaultGlitch: 0.5,
  spec: {
    palette: {
      background: '#040605',
      cyan: '#e64cff',
      mint: '#98ff59',
      cobalt: '#3b4dff',
      violet: '#e02438',
      core: '#f6fff0',
      asciiLow: '#2b1b3a',
      asciiHigh: '#d89eff',
    },
    routing: {
      asciiMin: 0.13,
      pixelMin: 0.26,
      pixelMax: 0.74,
      crtMin: 0.58,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.9,
    },
    ascii: {
      cellHeight: 9,
      colorMix: 0.94,
      edgeThreshold: 0.3,
    },
    crt: {
      bloomStrength: 0.7,
      scanlines: 0.38,
      chromaticAberration: 0.48,
      curvature: 0.044,
    },
  },
});
