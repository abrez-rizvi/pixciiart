import srcUrl from '../../input assets/3d0a869664be9a9d4bd39887b70dea39.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'chrome-mask',
  name: 'Chrome Mask',
  description: 'Airbrushed ice-chrome visage with solar orange aura flare across halftone & CRT.',
  order: 12,
  src: srcUrl,
  defaultSize: { width: 630, height: 1080 },
  baseContrast: 1.1,
  baseBrightness: 0.94,
  baseSaturate: 1.18,
  defaultSignalBoost: 1.1,
  defaultMotion: 0.55,
  defaultGlitch: 0.35,
  spec: {
    palette: {
      background: '#030305',
      cyan: '#7cc8ff',
      mint: '#ff944d',
      cobalt: '#2259a8',
      violet: '#ff6226',
      core: '#fff6eb',
      asciiLow: '#3a2216',
      asciiHigh: '#9fd8ff',
    },
    routing: {
      asciiMin: 0.09,
      pixelMin: 0.24,
      pixelMax: 0.72,
      crtMin: 0.56,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.96,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.92,
      edgeThreshold: 0.28,
    },
    crt: {
      bloomStrength: 0.68,
      scanlines: 0.4,
      chromaticAberration: 0.44,
      curvature: 0.05,
    },
  },
});
