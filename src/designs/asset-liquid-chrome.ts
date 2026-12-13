import srcUrl from '../../input assets/ec5a98cd9ed12a8d5d5a6c91e2016d76.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'liquid-chrome',
  name: 'Liquid Chrome',
  description: 'High-contrast liquid mercury ribbons quantized through Bayer dither and CRT bloom.',
  order: 17,
  src: srcUrl,
  defaultSize: { width: 608, height: 1080 },
  baseContrast: 1.24,
  baseBrightness: 0.96,
  baseSaturate: 0.2,
  defaultSignalBoost: 1.15,
  defaultMotion: 0.65,
  defaultGlitch: 0.3,
  spec: {
    palette: {
      background: '#030304',
      cyan: '#d8e0ea',
      mint: '#f4f8ff',
      cobalt: '#4a5568',
      violet: '#9aa8bd',
      core: '#ffffff',
      asciiLow: '#252930',
      asciiHigh: '#e6edf5',
    },
    routing: {
      asciiMin: 0.1,
      pixelMin: 0.24,
      pixelMax: 0.72,
      crtMin: 0.54,
    },
    pixel: {
      pixelSize: 6,
      ditherStrength: 0.96,
      ditherMatrix: 4,
      colorSteps: 5,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.8,
      edgeThreshold: 0.26,
    },
    crt: {
      bloomStrength: 0.74,
      scanlines: 0.38,
      curvature: 0.048,
    },
  },
});
