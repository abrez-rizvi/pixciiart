import posterUrl from '../../input assets/wp4676582-4k-pc-wallpapers2.jpg?url';
import videoUrl from '../../input assets/firewatch-tower-wallpaperwaifu-com.mp4?url';
import { createVideoAssetDesign } from './lib/media-factory';

export default createVideoAssetDesign({
  id: 'firewatch-live',
  name: 'Firewatch Live',
  description: '60fps twilight lookout tower video with 4K poster fallback across twilight CRT strata.',
  order: 18,
  videoSrc: videoUrl,
  posterSrc: posterUrl,
  baseContrast: 1.14,
  baseBrightness: 0.98,
  baseSaturate: 1.16,
  defaultSignalBoost: 1.08,
  defaultMotion: 0.25,
  defaultGlitch: 0.15,
  spec: {
    palette: {
      background: '#040310',
      cyan: '#19c8ff',
      mint: '#ffbe3b',
      cobalt: '#2244a8',
      violet: '#a8289e',
      core: '#fff4d1',
      asciiLow: '#231642',
      asciiHigh: '#70e2ff',
    },
    routing: {
      asciiMin: 0.1,
      pixelMin: 0.24,
      pixelMax: 0.72,
      crtMin: 0.54,
    },
    pixel: {
      pixelSize: 5,
      ditherStrength: 0.9,
    },
    ascii: {
      cellHeight: 10,
      colorMix: 0.95,
      edgeThreshold: 0.3,
    },
    crt: {
      bloomStrength: 0.8,
      scanlines: 0.34,
      chromaticAberration: 0.36,
      curvature: 0.045,
    },
  },
});
