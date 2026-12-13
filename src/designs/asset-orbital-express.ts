import srcUrl from '../../input assets/722837e4c0b1110eef30f3903ce3301d.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'orbital-express',
  name: 'Orbital Express',
  description: 'Surreal commuter train 150128P hovering along an orbital planetary platform.',
  order: 15,
  src: srcUrl,
  defaultSize: { width: 608, height: 1080 },
  baseContrast: 1.16,
  baseBrightness: 0.98,
  baseSaturate: 1.12,
  defaultSignalBoost: 1.1,
  defaultMotion: 0.4,
  defaultGlitch: 0.2,
  spec: {
    palette: {
      background: '#04080a',
      cyan: '#56b8cc',
      mint: '#e8c468',
      cobalt: '#22596e',
      violet: '#8ad4d8',
      core: '#f5f0dc',
      asciiLow: '#19333a',
      asciiHigh: '#9ad8e0',
    },
    routing: {
      asciiMin: 0.12,
      pixelMin: 0.26,
      pixelMax: 0.7,
      crtMin: 0.5,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.88,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.94,
      edgeThreshold: 0.3,
    },
    crt: {
      bloomStrength: 0.72,
      scanlines: 0.36,
      chromaticAberration: 0.34,
      curvature: 0.044,
    },
  },
});
