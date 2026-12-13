import type { PartialSceneSpec } from '../../engine/types';
import { titleFromPath } from '../../project/state';
import { type ArtboardItem, DEFAULT_EXTERNAL_PARAMS, type ExternalSourceSpec } from '../../project/types';
import type { CanvasRenderContext, DesignDefinition, DesignParamDef } from '../types';

const PLACEHOLDER_GLSL = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform vec3 u_bg;
void main() {
  fragColor = vec4(u_bg, 1.0);
}`;

const DEFAULT_EXTERNAL_SPEC: PartialSceneSpec = {
  ascii: { colorMix: 0.85 },
  crt: { bloomStrength: 0.72, scanlines: 0.34, chromaticAberration: 0.36, curvature: 0.045 },
};

const notifyMediaReady = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pixciirt:media-ready'));
};

const hashFloat = (seed: number) => {
  const s = Math.sin(seed * 127.1 + 31.7) * 43758.5453;
  return s - Math.floor(s);
};

function buildMediaParams(defaults: Readonly<Record<string, number>>): readonly DesignParamDef[] {
  return [
    { key: 'signalBoost', label: 'Contrast', min: 0.7, max: 1.8, step: 0.05, defaultValue: defaults.signalBoost ?? 1.12 },
    { key: 'motion', label: 'Motion', min: 0.0, max: 1.5, step: 0.05, defaultValue: defaults.motion ?? 0.35 },
    { key: 'glitch', label: 'CRT Glitch', min: 0.0, max: 1.5, step: 0.05, defaultValue: defaults.glitch ?? 0.2 },
  ];
}

interface DrawableDimensions {
  source: CanvasImageSource;
  natW: number;
  natH: number;
}

function drawGradedMediaFrame(
  drawable: DrawableDimensions | null,
  frame: CanvasRenderContext,
  defaults: Readonly<Record<string, number>>,
  baseSaturate: number
): void {
  const { ctx, width, height, time, pointer, params, palette } = frame;
  const signalBoost = params.signalBoost ?? defaults.signalBoost ?? 1.12;
  const motion = params.motion ?? defaults.motion ?? 0.35;
  const glitch = params.glitch ?? defaults.glitch ?? 0.2;

  ctx.clearRect(0, 0, width, height);
  if (!drawable || drawable.natW <= 0 || drawable.natH <= 0) return;

  const minDim = Math.min(width, height);
  const breathe = 1 + motion * (0.028 + 0.016 * Math.sin(time * 0.55));
  const scale = Math.max(width / drawable.natW, height / drawable.natH) * breathe;
  const drawW = drawable.natW * scale;
  const drawH = drawable.natH * scale;

  const dx = (width - drawW) * 0.5 + motion * (Math.sin(time * 0.42) * width * 0.008 + (pointer[2] > 0.5 ? (0.5 - pointer[0]) * width * 0.025 : 0));
  const dy = (height - drawH) * 0.5 + motion * (Math.cos(time * 0.35) * height * 0.008 + (pointer[2] > 0.5 ? (pointer[1] - 0.5) * height * 0.02 : 0));

  ctx.save();
  if ('filter' in ctx) {
    ctx.filter = `contrast(${(1.1 * signalBoost).toFixed(2)}) brightness(${(0.94 + 0.08 * signalBoost).toFixed(2)}) saturate(${baseSaturate.toFixed(2)})`;
  }
  ctx.drawImage(drawable.source, dx, dy, drawW, drawH);

  if (glitch > 0.02) {
    const burst = Math.pow(0.5 + 0.5 * Math.sin(time * 2.9 + Math.sin(time * 1.1)), 6);
    const activeGlitch = Math.max(0.14 * glitch, burst * glitch);
    if (activeGlitch > 0.08) {
      const tickBucket = Math.floor(time * 14);
      for (let i = 0; i < 3; i++) {
        const sliceH = Math.max(3, height * (0.01 + 0.025 * hashFloat(tickBucket + i)));
        const sliceScreenY = hashFloat(tickBucket * 7 + i * 13) * (height - sliceH);
        const shiftPx = (hashFloat(tickBucket * 11 + i * 19) * 2 - 1) * width * 0.045 * activeGlitch;
        const srcY = ((sliceScreenY - dy) / drawH) * drawable.natH;
        const srcH = (sliceH / drawH) * drawable.natH;
        if (srcY >= 0 && srcY + srcH <= drawable.natH) {
          ctx.drawImage(drawable.source, 0, srcY, drawable.natW, srcH, dx + shiftPx, sliceScreenY, drawW, sliceH);
        }
      }
    }
  }
  if ('filter' in ctx) ctx.filter = 'none';
  ctx.restore();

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

function createCrossOriginImage(src: string): HTMLImageElement {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.addEventListener('load', notifyMediaReady, { once: true });
  img.src = src;
  return img;
}

function makeMediaDesign(
  meta: { id: string; name: string; description: string; badge: 'IMG' | 'VID'; defaults: Readonly<Record<string, number>> },
  hooks: Pick<DesignDefinition, 'prepareForRender' | 'renderCanvas' | 'dispose'>
): DesignDefinition {
  return {
    id: meta.id, name: meta.name, description: meta.description, kind: 'canvas', badge: meta.badge,
    order: 900, defaultView: 'amalgamation', spec: DEFAULT_EXTERNAL_SPEC, params: buildMediaParams(meta.defaults),
    ...hooks,
  };
}

function createExternalImageDesign(id: string, name: string, filePath: string, src: string): DesignDefinition {
  const defaults = DEFAULT_EXTERNAL_PARAMS.image;
  let cachedImg: HTMLImageElement | null = null;
  let loadPromise: Promise<void> | null = null;

  const ensureImage = (): HTMLImageElement | null => {
    if (typeof Image === 'undefined') return null;
    if (!cachedImg) {
      const img = createCrossOriginImage(src);
      loadPromise = new Promise<void>((resolve, reject) => {
        const timer = typeof window !== 'undefined' ? window.setTimeout(() => reject(new Error(`Timed out loading image: ${src}`)), 15000) : 0;
        img.addEventListener('load', () => { if (timer) window.clearTimeout(timer); resolve(); }, { once: true });
        img.addEventListener('error', () => { if (timer) window.clearTimeout(timer); reject(new Error(`Failed to load image: ${src}`)); }, { once: true });
      });
      cachedImg = img;
    }
    return cachedImg;
  };

  return makeMediaDesign({ id, name, description: `External image: ${filePath}`, badge: 'IMG', defaults }, {
    prepareForRender: async () => {
      const img = ensureImage();
      if (img && !(img.complete && img.naturalWidth > 0) && loadPromise) await loadPromise;
    },
    renderCanvas: (frame) => {
      const img = ensureImage();
      const drawable = img && img.complete && img.naturalWidth > 0 ? { source: img, natW: img.naturalWidth, natH: img.naturalHeight } : null;
      drawGradedMediaFrame(drawable, frame, defaults, 1.08);
    },
    dispose: () => { cachedImg = null; loadPromise = null; },
  });
}

function createExternalVideoDesign(id: string, name: string, filePath: string, videoSrc: string, posterSrc: string): DesignDefinition {
  const defaults = DEFAULT_EXTERNAL_PARAMS.video;
  let cachedVideo: HTMLVideoElement | null = null;
  let cachedPoster: HTMLImageElement | null = null;
  let metadataPromise: Promise<void> | null = null;
  let deterministicMode = false;

  const ensureVideo = (): HTMLVideoElement | null => {
    if (typeof document === 'undefined') return null;
    if (!cachedPoster && posterSrc && typeof Image !== 'undefined') cachedPoster = createCrossOriginImage(posterSrc);
    if (!cachedVideo) {
      const vid = Object.assign(document.createElement('video'), {
        crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, preload: 'auto',
      });
      metadataPromise = new Promise<void>((resolve, reject) => {
        const timer = typeof window !== 'undefined' ? window.setTimeout(() => reject(new Error(`Timed out loading video: ${videoSrc}`)), 20000) : 0;
        const onReady = () => {
          if (vid.readyState < 1) return;
          if (timer) window.clearTimeout(timer);
          vid.removeEventListener('loadedmetadata', onReady);
          vid.removeEventListener('loadeddata', onReady);
          notifyMediaReady();
          if (!deterministicMode) void vid.play().catch(() => {});
          resolve();
        };
        vid.addEventListener('loadedmetadata', onReady);
        vid.addEventListener('loadeddata', onReady);
        vid.addEventListener('error', () => { if (timer) window.clearTimeout(timer); reject(new Error(`Failed to load video: ${videoSrc}`)); }, { once: true });
      });
      vid.src = videoSrc;
      cachedVideo = vid;
    }
    return cachedVideo;
  };

  return makeMediaDesign({ id, name, description: `External video: ${filePath}`, badge: 'VID', defaults }, {
    prepareForRender: async (timeSec, deterministic) => {
      deterministicMode = deterministic;
      const vid = ensureVideo();
      if (!vid) return;
      if (vid.readyState < 1 && metadataPromise) await metadataPromise;
      if (!deterministic) return;

      vid.pause();
      const dur = vid.duration;
      const target = Number.isFinite(dur) && dur > 0.01 ? Math.min(((timeSec % dur) + dur) % dur, Math.max(0, dur - 0.004)) : 0;
      if (Math.abs(vid.currentTime - target) > 0.002 || vid.readyState < 2) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            vid.removeEventListener('seeked', onReady);
            vid.removeEventListener('canplay', onReady);
            resolve();
          };
          const timer = typeof window !== 'undefined' ? window.setTimeout(finish, 3000) : 0;
          const onReady = () => {
            if (vid.seeking || vid.readyState < 2) return;
            if (timer) window.clearTimeout(timer);
            finish();
          };
          vid.addEventListener('seeked', onReady);
          vid.addEventListener('canplay', onReady);
          vid.currentTime = target;
          if (!vid.seeking && vid.readyState >= 2) { if (timer) window.clearTimeout(timer); finish(); }
        });
      }
    },
    renderCanvas: (frame) => {
      const vid = ensureVideo();
      if (vid && !deterministicMode && frame.dt > 0 && vid.paused && vid.readyState >= 2) void vid.play().catch(() => {});
      const drawable = vid && vid.readyState >= 2 && vid.videoWidth > 0
        ? { source: vid, natW: vid.videoWidth, natH: vid.videoHeight }
        : cachedPoster && cachedPoster.complete && cachedPoster.naturalWidth > 0
          ? { source: cachedPoster, natW: cachedPoster.naturalWidth, natH: cachedPoster.naturalHeight }
          : null;
      drawGradedMediaFrame(drawable, frame, defaults, 1.1);
    },
    dispose: () => {
      if (cachedVideo) { cachedVideo.pause(); cachedVideo.removeAttribute('src'); cachedVideo.load(); }
      cachedVideo = null;
      cachedPoster = null;
      metadataPromise = null;
    },
  });
}

export function externalMediaUrl(filePath: string, version?: number): string {
  const base = `/api/media?path=${encodeURIComponent(filePath)}`;
  return version !== undefined ? `${base}&v=${version}` : base;
}

function sourceCacheKey(itemId: string, source: ExternalSourceSpec): string {
  return source.kind === 'video'
    ? `${itemId}::video::${source.path}::${source.posterPath ?? ''}`
    : `${itemId}::${source.kind}::${source.path}`;
}

const designCache = new Map<string, DesignDefinition>();
const glslCodeCache = new Map<string, string>();
const glslInflight = new Map<string, Promise<string>>();
let glslEpoch = 1;

export function getExternalGlslEpoch(): number {
  return glslEpoch;
}

function deleteMatching<V>(map: Map<string, V>, pred: (k: string, v: V) => boolean): void {
  for (const [k, v] of Array.from(map.entries())) {
    if (pred(k, v)) map.delete(k);
  }
}

export function invalidateExternalGlslCache(changedPath?: string): void {
  glslEpoch++;
  if (!changedPath) {
    glslCodeCache.clear();
    glslInflight.clear();
    deleteMatching(designCache, (_k, def) => def.kind === 'glsl');
    return;
  }
  const norm = changedPath.replace(/\\/g, '/').toLowerCase();
  deleteMatching(glslCodeCache, (k) => k.replace(/\\/g, '/').toLowerCase() === norm);
  deleteMatching(glslInflight, (k) => k.replace(/\\/g, '/').toLowerCase() === norm);
  deleteMatching(designCache, (k, def) => def.kind === 'glsl' && k.replace(/\\/g, '/').toLowerCase().includes(norm));
}

export function pruneExternalDesigns(activeItems: readonly ArtboardItem[]): void {
  const activeKeys = new Set<string>();
  for (const item of activeItems) {
    if (item.externalSource) activeKeys.add(sourceCacheKey(item.id, item.externalSource));
  }
  for (const [k, def] of Array.from(designCache.entries())) {
    if (!activeKeys.has(k)) {
      def.dispose?.();
      designCache.delete(k);
    }
  }
}

async function fetchExternalGlslCode(filePath: string): Promise<string> {
  const cached = glslCodeCache.get(filePath);
  if (cached !== undefined) return cached;
  const existing = glslInflight.get(filePath);
  if (existing) return existing;

  const promise = (async () => {
    const res = await fetch(externalMediaUrl(filePath, glslEpoch), { cache: 'no-store' });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Failed to load GLSL "${filePath}" (HTTP ${res.status}): ${body || res.statusText}`);
    }
    const code = await res.text();
    if (!code.trim()) throw new Error(`External GLSL file "${filePath}" is empty`);
    glslCodeCache.set(filePath, code);
    notifyMediaReady();
    return code;
  })();

  glslInflight.set(filePath, promise);
  try {
    return await promise;
  } finally {
    if (glslInflight.get(filePath) === promise) glslInflight.delete(filePath);
  }
}

export function getExternalDesignForItem(item: ArtboardItem): DesignDefinition | null {
  const source = item.externalSource;
  if (!source) return null;

  const key = sourceCacheKey(item.id, source);
  const existing = designCache.get(key);
  if (existing) {
    if (source.kind === 'glsl') {
      const loaded = glslCodeCache.get(source.path);
      if (loaded !== undefined) existing.spec = { ...DEFAULT_EXTERNAL_SPEC, source: { type: 'glsl', fragmentShader: loaded } };
    }
    return existing;
  }

  const displayName = item.name || titleFromPath(source.path);
  let created: DesignDefinition;
  if (source.kind === 'image') {
    created = createExternalImageDesign(item.designId, displayName, source.path, externalMediaUrl(source.path));
  } else if (source.kind === 'video') {
    created = createExternalVideoDesign(
      item.designId,
      displayName,
      source.path,
      externalMediaUrl(source.path),
      source.posterPath ? externalMediaUrl(source.posterPath) : ''
    );
  } else {
    const initialCode = glslCodeCache.get(source.path);
    const glslDef: DesignDefinition = {
      id: item.designId,
      name: displayName,
      description: `External GLSL shader: ${source.path}`,
      kind: 'glsl',
      badge: 'GLSL',
      order: 900,
      defaultView: 'amalgamation',
      spec: { ...DEFAULT_EXTERNAL_SPEC, source: { type: 'glsl', fragmentShader: initialCode ?? PLACEHOLDER_GLSL } },
      prepareForRender: async () => {
        const code = await fetchExternalGlslCode(source.path);
        glslDef.spec = { ...DEFAULT_EXTERNAL_SPEC, source: { type: 'glsl', fragmentShader: code } };
      },
    };
    if (initialCode === undefined && typeof fetch === 'function') void fetchExternalGlslCode(source.path).catch(() => {});
    created = glslDef;
  }

  designCache.set(key, created);
  return created;
}
