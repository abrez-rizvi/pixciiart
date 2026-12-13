import srcUrl from '../../input assets/35a49b59289e18cdc860ae64c5d73f4e.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'red-grid-entity',
  name: 'Red Grid Entity',
  description: 'VHS spectral silhouette standing between dual crimson perspective laser grids.',
  order: 11,
  src: srcUrl,
  defaultSize: { width: 608, height: 1080 },
  baseContrast: 1.32,
  baseBrightness: 0.92,
  baseSaturate: 1.24,
  defaultSignalBoost: 1.25,
  defaultMotion: 0.5,
  defaultGlitch: 0.65,
  spec: {
    palette: {
      background: '#050203',
      cyan: '#ff2a1f',
      mint: '#ff8a3d',
      cobalt: '#2a5cff',
      violet: '#ff3870',
      core: '#fff0e6',
      asciiLow: '#4f1210',
      asciiHigh: '#ff6e54',
    },
    routing: {
      asciiMin: 0.16,
      pixelMin: 0.28,
      pixelMax: 0.72,
      crtMin: 0.54,
    },
    pixel: {
      pixelSize: 6,
      ditherStrength: 0.94,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.94,
      edgeThreshold: 0.26,
    },
    crt: {
      bloomStrength: 0.84,
      scanlines: 0.54,
      chromaticAberration: 0.62,
      curvature: 0.056,
    },
  },
});
