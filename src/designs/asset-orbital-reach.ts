import srcUrl from '../assets/orbital-reach.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'orbital-reach',
  name: 'Orbital Reach',
  description: 'Monochrome manga astronaut reaching into orbital light rings over planetary horizon.',
  order: 14,
  src: srcUrl,
  defaultSize: { width: 540, height: 1140 },
  baseContrast: 1.18,
  baseBrightness: 0.96,
  baseSaturate: 0.65,
  defaultSignalBoost: 1.12,
  defaultMotion: 0.45,
  defaultGlitch: 0.25,
  spec: {
    palette: {
      background: '#030406',
      cyan: '#c4d8e8',
      mint: '#eef6ff',
      cobalt: '#4b6584',
      violet: '#9cb8d8',
      core: '#ffffff',
      asciiLow: '#26303d',
      asciiHigh: '#e4f0ff',
    },
    routing: {
      asciiMin: 0.11,
      pixelMin: 0.26,
      pixelMax: 0.74,
      crtMin: 0.58,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.92,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.82,
      edgeThreshold: 0.26,
    },
    crt: {
      bloomStrength: 0.74,
      scanlines: 0.34,
      chromaticAberration: 0.32,
      curvature: 0.045,
    },
  },
});
