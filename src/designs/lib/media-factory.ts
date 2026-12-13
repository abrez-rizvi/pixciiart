import type { PartialSceneSpec } from '../../engine/index';
import type { CanvasRenderContext, DesignDefinition, DesignParamDef } from '../types';

export interface MediaAssetBaseConfig {
  id: string;
  name: string;
  description: string;
  order: number;
  defaultSize?: { width: number; height: number };
  spec: PartialSceneSpec;
  baseContrast?: number;
  baseBrightness?: number;
  baseSaturate?: number;
  defaultSignalBoost?: number;
  defaultMotion?: number;
  defaultGlitch?: number;
}

export interface ImageAssetConfig extends MediaAssetBaseConfig {
  src: string;
}

export interface VideoAssetConfig extends MediaAssetBaseConfig {
  videoSrc: string;
  posterSrc: string;
}

function notifyMediaReady(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pixciirt:media-ready'));
  }
}

function buildMediaParams(cfg: MediaAssetBaseConfig): readonly DesignParamDef[] {
  return [
    {
      key: 'signalBoost',
      label: 'Contrast',
      min: 0.7,
      max: 1.8,
      step: 0.05,
      defaultValue: cfg.defaultSignalBoost ?? 1.15,
    },
    {
      key: 'motion',
      label: 'Motion',
      min: 0.0,
      max: 1.5,
      step: 0.05,
      defaultValue: cfg.defaultMotion ?? 0.5,
    },
    {
      key: 'glitch',
      label: 'CRT Glitch',
      min: 0.0,
      max: 1.5,
      step: 0.05,
      defaultValue: cfg.defaultGlitch ?? 0.35,
    },
  ];
}

function hashFloat(seed: number): number {
  const s = Math.sin(seed * 127.1 + 31.7) * 43758.5453;
  return s - Math.floor(s);
}

interface DrawableDimensions {
  source: CanvasImageSource;
  natW: number;
  natH: number;
}

function drawGradedMediaFrame(
  drawable: DrawableDimensions | null,
  frame: CanvasRenderContext,
  cfg: MediaAssetBaseConfig
): void {
  const { ctx, width, height, time, pointer, params, palette } = frame;
  const signalBoost = params.signalBoost ?? cfg.defaultSignalBoost ?? 1.15;
  const motion = params.motion ?? cfg.defaultMotion ?? 0.5;
  const glitch = params.glitch ?? cfg.defaultGlitch ?? 0.35;

  ctx.clearRect(0, 0, width, height);
  if (!drawable || drawable.natW <= 0 || drawable.natH <= 0) {
    return;
  }

  const minDim = Math.min(width, height);
  const scaleCover = Math.max(width / drawable.natW, height / drawable.natH);
  const breathe = 1 + motion * (0.028 + 0.016 * Math.sin(time * 0.55));
  const drawW = drawable.natW * scaleCover * breathe;
  const drawH = drawable.natH * scaleCover * breathe;

  const driftX = motion * (Math.sin(time * 0.42) * width * 0.008 + (pointer[2] > 0.5 ? (0.5 - pointer[0]) * width * 0.025 : 0));
  const driftY = motion * (Math.cos(time * 0.35) * height * 0.008 + (pointer[2] > 0.5 ? (pointer[1] - 0.5) * height * 0.02 : 0));
  const dx = (width - drawW) * 0.5 + driftX;
  const dy = (height - drawH) * 0.5 + driftY;

  const contrast = (cfg.baseContrast ?? 1.1) * signalBoost;
  const brightness = (cfg.baseBrightness ?? 1.0) * (0.94 + 0.08 * signalBoost);
  const saturate = cfg.baseSaturate ?? 1.08;

  ctx.save();
  if ('filter' in ctx) {
    ctx.filter = `contrast(${contrast.toFixed(2)}) brightness(${brightness.toFixed(2)}) saturate(${saturate.toFixed(2)})`;
  }
  ctx.drawImage(drawable.source, dx, dy, drawW, drawH);

  // Subtle horizontal glitch slice tears during periodic CRT sync pulses
  if (glitch > 0.02) {
    const burst = Math.pow(0.5 + 0.5 * Math.sin(time * 2.9 + Math.sin(time * 1.1)), 6);
    const activeGlitch = Math.max(0.14 * glitch, burst * glitch);
    if (activeGlitch > 0.08) {
      const sliceCount = 3;
      const tickBucket = Math.floor(time * 14);
      for (let i = 0; i < sliceCount; i++) {
        const randY = hashFloat(tickBucket * 7 + i * 13);
        const randX = hashFloat(tickBucket * 11 + i * 19) * 2 - 1;
        const sliceH = Math.max(3, height * (0.01 + 0.025 * hashFloat(tickBucket + i)));
        const sliceScreenY = randY * (height - sliceH);
        const shiftPx = randX * width * 0.045 * activeGlitch;

        const srcY = ((sliceScreenY - dy) / drawH) * drawable.natH;
        const srcH = (sliceH / drawH) * drawable.natH;
        if (srcY >= 0 && srcY + srcH <= drawable.natH) {
          ctx.drawImage(
            drawable.source,
            0,
            srcY,
            drawable.natW,
            srcH,
            dx + shiftPx,
            sliceScreenY,
            drawW,
            sliceH
          );
        }
      }
    }
  }
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }
  ctx.restore();

  // Gentle traveling CRT phosphor scanbar (subtle energy nudge without washing dark floor)
  if (motion > 0.02) {
    const scanY = (((time * (0.14 + 0.1 * motion)) % 1.3) - 0.15) * height;
    const bandH = height * 0.14;
    const scanGrad = ctx.createLinearGradient(0, scanY - bandH * 0.5, 0, scanY + bandH * 0.5);
    scanGrad.addColorStop(0, 'rgba(255,255,255,0)');
    scanGrad.addColorStop(0.5, `rgba(255,255,255,${(0.055 * motion).toFixed(3)})`);
    scanGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = scanGrad;
    ctx.fillRect(0, scanY - bandH * 0.5, width, bandH);
  }

  // Interactive pointer phosphor hotspot
  if (pointer[2] > 0.5) {
    const px = pointer[0] * width;
    const py = (1 - pointer[1]) * height;
    const glowR = minDim * 0.18;
    const grad = ctx.createRadialGradient(px, py, 0, px, py, glowR);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.07)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, glowR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = palette.core;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, minDim * 0.0025);
    const arm = Math.max(8, minDim * 0.022);
    ctx.beginPath();
    ctx.moveTo(px - arm, py);
    ctx.lineTo(px + arm, py);
    ctx.moveTo(px, py - arm);
    ctx.lineTo(px, py + arm);
    ctx.stroke();
    ctx.restore();
  }
}

export function createImageAssetDesign(cfg: ImageAssetConfig): DesignDefinition {
  let cachedImg: HTMLImageElement | null = null;

  const getDrawable = (): DrawableDimensions | null => {
    if (typeof Image === 'undefined') return null;
    if (!cachedImg) {
      cachedImg = new Image();
      cachedImg.decoding = 'async';
      cachedImg.addEventListener('load', notifyMediaReady);
      cachedImg.src = cfg.src;
    }
    if (!cachedImg.complete || cachedImg.naturalWidth <= 0) return null;
    return { source: cachedImg, natW: cachedImg.naturalWidth, natH: cachedImg.naturalHeight };
  };

  return {
    id: cfg.id,
    name: cfg.name,
    description: cfg.description,
    kind: 'canvas',
    badge: 'IMG',
    order: cfg.order,
    defaultView: 'amalgamation',
    ...(cfg.defaultSize ? { defaultSize: cfg.defaultSize } : {}),
    spec: cfg.spec,
    params: buildMediaParams(cfg),
    renderCanvas: (frame) => drawGradedMediaFrame(getDrawable(), frame, cfg),
  };
}

export function createVideoAssetDesign(cfg: VideoAssetConfig): DesignDefinition {
  let cachedVideo: HTMLVideoElement | null = null;
  let cachedPoster: HTMLImageElement | null = null;

  const getDrawable = (dt: number): DrawableDimensions | null => {
    if (typeof document === 'undefined') return null;

    if (!cachedPoster && typeof Image !== 'undefined') {
      cachedPoster = new Image();
      cachedPoster.decoding = 'async';
      cachedPoster.addEventListener('load', notifyMediaReady);
      cachedPoster.src = cfg.posterSrc;
    }

    if (!cachedVideo) {
      cachedVideo = document.createElement('video');
      cachedVideo.muted = true;
      cachedVideo.loop = true;
      cachedVideo.playsInline = true;
      cachedVideo.preload = 'auto';
      cachedVideo.addEventListener('loadeddata', () => {
        notifyMediaReady();
        void cachedVideo?.play().catch(() => {});
      });
      cachedVideo.src = cfg.videoSrc;
    }

    if (dt > 0 && cachedVideo.paused && cachedVideo.readyState >= 2) {
      void cachedVideo.play().catch(() => {});
    }

    if (cachedVideo.readyState >= 2 && cachedVideo.videoWidth > 0) {
      return { source: cachedVideo, natW: cachedVideo.videoWidth, natH: cachedVideo.videoHeight };
    }
    if (cachedPoster && cachedPoster.complete && cachedPoster.naturalWidth > 0) {
      return { source: cachedPoster, natW: cachedPoster.naturalWidth, natH: cachedPoster.naturalHeight };
    }
    return null;
  };

  return {
    id: cfg.id,
    name: cfg.name,
    description: cfg.description,
    kind: 'canvas',
    badge: 'VID',
    order: cfg.order,
    defaultView: 'amalgamation',
    ...(cfg.defaultSize ? { defaultSize: cfg.defaultSize } : {}),
    spec: cfg.spec,
    params: buildMediaParams(cfg),
    renderCanvas: (frame) => drawGradedMediaFrame(getDrawable(frame.dt), frame, cfg),
  };
}
