import srcUrl from '../../input assets/8f70a00e66996095779d2b445e07b523.jpg?url';
import { createImageAssetDesign } from './lib/media-factory';

export default createImageAssetDesign({
  id: 'phosphor-melt',
  name: 'Phosphor Melt',
  description: 'Radioactive P31 acid-green bust dissolving down screen against a starry void.',
  order: 16,
  src: srcUrl,
  defaultSize: { width: 606, height: 1080 },
  baseContrast: 1.32,
  baseBrightness: 0.92,
  baseSaturate: 1.25,
  defaultSignalBoost: 1.22,
  defaultMotion: 0.55,
  defaultGlitch: 0.45,
  spec: {
    palette: {
      background: '#020803',
      cyan: '#1dff3c',
      mint: '#98ff6e',
      cobalt: '#0c4716',
      violet: '#3de85b',
      core: '#ecfff0',
      asciiLow: '#0d3d14',
      asciiHigh: '#75ff88',
    },
    routing: {
      asciiMin: 0.15,
      pixelMin: 0.28,
      pixelMax: 0.72,
      crtMin: 0.54,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.94,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.86,
      edgeThreshold: 0.26,
    },
    crt: {
      bloomStrength: 0.94,
      scanlines: 0.48,
      phosphorMask: 0.34,
      chromaticAberration: 0.4,
      curvature: 0.056,
    },
  },
});
