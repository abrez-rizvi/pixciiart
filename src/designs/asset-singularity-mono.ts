import srcUrl from '../../input assets/3318faae74f16148c3963c1d668f6a17.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'singularity-mono',
  name: 'Singularity Mono',
  description: 'Vertical silver-white gravitational singularity rendered across ASCII dust and CRT glow.',
  order: 10,
  src: srcUrl,
  defaultSize: { width: 560, height: 1150 },
  baseContrast: 1.18,
  baseBrightness: 0.98,
  baseSaturate: 0.25,
  defaultSignalBoost: 1.15,
  defaultMotion: 0.55,
  defaultGlitch: 0.25,
  spec: {
    palette: {
      background: '#020203',
      cyan: '#d4e4ff',
      mint: '#f0f7ff',
      cobalt: '#5f7499',
      violet: '#9bb4e0',
      core: '#ffffff',
      asciiLow: '#2b3444',
      asciiHigh: '#e8f1ff',
    },
    routing: {
      asciiMin: 0.08,
      pixelMin: 0.24,
      pixelMax: 0.72,
      crtMin: 0.56,
    },
    ascii: {
      ramp: '@#%8W*+=-:.',
      cellHeight: 10,
      colorMix: 0.78,
      edgeThreshold: 0.24,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.92,
    },
    crt: {
      bloomStrength: 0.92,
      scanlines: 0.36,
      curvature: 0.048,
      chromaticAberration: 0.3,
    },
  },
});
