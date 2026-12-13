import type { PartialSceneSpec } from '../../engine/types';
import { titleFromPath } from '../../project/state';
import type { ArtboardItem, ExternalSourceSpec } from '../../project/types';
import type { DesignDefinition } from '../types';
import { createImageAssetDesign, createVideoAssetDesign } from './media-factory';

const PLACEHOLDER_GLSL = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform vec3 u_bg;
void main() {
  fragColor = vec4(u_bg, 1.0);
}`;

const DEFAULT_EXTERNAL_SPEC: PartialSceneSpec = {
  ascii: {
    colorMix: 0.85,
  },
  crt: {
    bloomStrength: 0.72,
    scanlines: 0.34,
    chromaticAberration: 0.36,
    curvature: 0.045,
  },
};

export function externalMediaUrl(filePath: string, version?: number): string {
  const base = `/api/media?path=${encodeURIComponent(filePath)}`;
  return version !== undefined ? `${base}&v=${version}` : base;
}

function sourceCacheKey(itemId: string, source: ExternalSourceSpec): string {
  if (source.kind === 'video') {
    return `${itemId}::video::${source.path}::${source.posterPath ?? ''}`;
  }
  return `${itemId}::${source.kind}::${source.path}`;
}

const designCache = new Map<string, DesignDefinition>();
const glslCodeCache = new Map<string, string>();
const glslInflight = new Map<string, Promise<string>>();
let glslEpoch = 1;

export function invalidateExternalGlslCache(changedPath?: string): void {
  glslEpoch++;
  if (!changedPath) {
    glslCodeCache.clear();
    glslInflight.clear();
    for (const [k, def] of designCache) {
      if (def.kind === 'glsl') designCache.delete(k);
    }
    return;
  }
  const normalizedTarget = changedPath.replace(/\\/g, '/').toLowerCase();
  for (const k of Array.from(glslCodeCache.keys())) {
    if (k.replace(/\\/g, '/').toLowerCase() === normalizedTarget) {
      glslCodeCache.delete(k);
    }
  }
  for (const k of Array.from(glslInflight.keys())) {
    if (k.replace(/\\/g, '/').toLowerCase() === normalizedTarget) {
      glslInflight.delete(k);
    }
  }
  for (const [k, def] of Array.from(designCache.entries())) {
    if (def.kind === 'glsl' && k.replace(/\\/g, '/').toLowerCase().includes(normalizedTarget)) {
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
      throw new Error(
        `Failed to load GLSL "${filePath}" (HTTP ${res.status}): ${body || res.statusText}`
      );
    }
    const code = await res.text();
    if (!code.trim()) {
      throw new Error(`External GLSL file "${filePath}" is empty`);
    }
    glslCodeCache.set(filePath, code);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pixciirt:media-ready'));
    }
    return code;
  })();

  glslInflight.set(filePath, promise);
  try {
    return await promise;
  } finally {
    if (glslInflight.get(filePath) === promise) {
      glslInflight.delete(filePath);
    }
  }
}

export function getExternalDesignForItem(item: ArtboardItem): DesignDefinition | null {
  const source = item.externalSource;
  if (!source) return null;

  const key = sourceCacheKey(item.id, source);
  const existing = designCache.get(key);
  if (existing) {
    if (source.kind === 'glsl') {
      const loadedCode = glslCodeCache.get(source.path);
      if (loadedCode !== undefined) {
        existing.spec = {
          ...DEFAULT_EXTERNAL_SPEC,
          source: { type: 'glsl', fragmentShader: loadedCode },
        };
      }
    }
    return existing;
  }

  let created: DesignDefinition;
  const displayName = item.name || titleFromPath(source.path);

  if (source.kind === 'image') {
    created = createImageAssetDesign({
      id: item.designId,
      name: displayName,
      description: `External image: ${source.path}`,
      order: 900,
      src: externalMediaUrl(source.path),
      baseContrast: 1.1,
      baseBrightness: 1.0,
      baseSaturate: 1.08,
      defaultSignalBoost: 1.12,
      defaultMotion: 0.35,
      defaultGlitch: 0.2,
      spec: DEFAULT_EXTERNAL_SPEC,
    });
  } else if (source.kind === 'video') {
    created = createVideoAssetDesign({
      id: item.designId,
      name: displayName,
      description: `External video: ${source.path}`,
      order: 900,
      videoSrc: externalMediaUrl(source.path),
      posterSrc: source.posterPath ? externalMediaUrl(source.posterPath) : '',
      baseContrast: 1.1,
      baseBrightness: 1.0,
      baseSaturate: 1.1,
      defaultSignalBoost: 1.08,
      defaultMotion: 0.25,
      defaultGlitch: 0.15,
      spec: DEFAULT_EXTERNAL_SPEC,
    });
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
      spec: {
        ...DEFAULT_EXTERNAL_SPEC,
        source: {
          type: 'glsl',
          fragmentShader: initialCode ?? PLACEHOLDER_GLSL,
        },
      },
      prepareForRender: async () => {
        const code = await fetchExternalGlslCode(source.path);
        glslDef.spec = {
          ...DEFAULT_EXTERNAL_SPEC,
          source: { type: 'glsl', fragmentShader: code },
        };
      },
    };
    if (initialCode === undefined && typeof fetch === 'function') {
      void fetchExternalGlslCode(source.path).catch(() => {});
    }
    created = glslDef;
  }

  designCache.set(key, created);
  return created;
}
