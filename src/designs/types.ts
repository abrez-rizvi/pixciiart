import {
  DEFAULT_SCENE_SPEC,
  EngineMetrics,
  PaletteSpec,
  PartialSceneSpec,
  PinnedCell,
  SceneSpec,
  VIEW_MODES,
  ViewMode,
  mergeAndValidateSpec,
  normalizeSourceInput,
} from '../engine/types';

export type DesignKind = 'flow' | 'glsl' | 'canvas';

export interface DesignParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  format?: (value: number) => string;
}

export interface CanvasRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  dt: number;
  pointer: readonly [number, number, number, number];
  params: Readonly<Record<string, number>>;
  palette: Readonly<PaletteSpec>;
}

export interface DesignDefinition {
  id: string;
  name: string;
  description: string;
  kind: DesignKind;
  badge?: string;
  order?: number;
  defaultView?: ViewMode;
  defaultSize?: { width: number; height: number };
  spec: PartialSceneSpec;
  params?: readonly DesignParamDef[];
  renderCanvas?: (frame: CanvasRenderContext) => void;
  prepareForRender?: (timeSec: number, deterministic: boolean) => Promise<void>;
  pinnedCells?: (metrics: EngineMetrics, spec: SceneSpec) => PinnedCell[];
  dispose?: () => void;
}

const DESIGN_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function validateDesignDefinition(def: DesignDefinition): void {
  if (!def || typeof def !== 'object') throw new Error('Design definition must be a non-null object');
  if (typeof def.id !== 'string' || !DESIGN_ID_RE.test(def.id)) {
    throw new Error(`Invalid design id "${String(def.id)}": expected lowercase alphanumeric slug matching /^[a-z0-9][a-z0-9-]*$/`);
  }
  if (typeof def.name !== 'string' || !def.name.trim()) throw new Error(`Design "${def.id}": name must be a non-empty string`);
  if (typeof def.description !== 'string' || !def.description.trim()) throw new Error(`Design "${def.id}": description must be a non-empty string`);
  if (def.kind !== 'flow' && def.kind !== 'glsl' && def.kind !== 'canvas') throw new Error(`Design "${def.id}": invalid kind "${String(def.kind)}"`);
  if (def.defaultView !== undefined && !VIEW_MODES.includes(def.defaultView)) throw new Error(`Design "${def.id}": invalid defaultView "${String(def.defaultView)}"`);

  if (def.defaultSize !== undefined) {
    const { width, height } = def.defaultSize;
    const valid = (n: number) => typeof n === 'number' && Number.isInteger(n) && n >= 160 && n <= 2400;
    if (!valid(width) || !valid(height)) throw new Error(`Design "${def.id}": defaultSize width/height must be integers in [160, 2400]`);
  }

  if (def.kind === 'canvas' && typeof def.renderCanvas !== 'function') {
    throw new Error(`Design "${def.id}": canvas design requires a renderCanvas function`);
  }
  if (def.kind !== 'canvas' && def.renderCanvas !== undefined) {
    throw new Error(`Design "${def.id}": renderCanvas is only valid when kind === "canvas"`);
  }

  if (def.kind === 'glsl') {
    const src = def.spec?.source;
    if (!src || typeof src !== 'object' || !('type' in src) || src.type !== 'glsl' || typeof src.fragmentShader !== 'string' || !src.fragmentShader.trim()) {
      throw new Error(`Design "${def.id}": glsl design requires spec.source = { type: "glsl", fragmentShader }`);
    }
  }

  if (def.params !== undefined) {
    const seenKeys = new Set<string>();
    for (const p of def.params) {
      if (typeof p.key !== 'string' || !p.key.trim()) throw new Error(`Design "${def.id}": param key must be a non-empty string`);
      if (seenKeys.has(p.key)) throw new Error(`Design "${def.id}": duplicate param key "${p.key}"`);
      seenKeys.add(p.key);
      if (typeof p.label !== 'string' || !p.label.trim()) throw new Error(`Design "${def.id}" param "${p.key}": label must be non-empty`);
      if (![p.min, p.max, p.step, p.defaultValue].every(Number.isFinite)) {
        throw new Error(`Design "${def.id}" param "${p.key}": min/max/step/defaultValue must be finite numbers`);
      }
      if (p.min >= p.max) throw new Error(`Design "${def.id}" param "${p.key}": min must be < max`);
      if (p.step <= 0) throw new Error(`Design "${def.id}" param "${p.key}": step must be > 0`);
      if (p.defaultValue < p.min || p.defaultValue > p.max) {
        throw new Error(`Design "${def.id}" param "${p.key}": defaultValue (${p.defaultValue}) out of [${p.min}, ${p.max}]`);
      }
    }
  }

  if (!def.spec || typeof def.spec !== 'object') throw new Error(`Design "${def.id}": spec must be an object`);
  mergeAndValidateSpec(DEFAULT_SCENE_SPEC, def.kind === 'canvas' ? { ...def.spec, source: undefined } : def.spec);
}

export function getDefaultParamValues(design: DesignDefinition): Record<string, number> {
  const out: Record<string, number> = {};
  for (const param of design.params ?? []) out[param.key] = param.defaultValue;
  return out;
}

export function clampParamValues(design: DesignDefinition, overrides?: Readonly<Record<string, number>>): Record<string, number> {
  const out = getDefaultParamValues(design);
  if (!design.params || !overrides) return out;
  for (const p of design.params) {
    const raw = overrides[p.key];
    if (typeof raw === 'number' && Number.isFinite(raw)) out[p.key] = Math.max(p.min, Math.min(p.max, raw));
  }
  return out;
}

export interface BuildDesignSpecOptions {
  viewOverride?: ViewMode;
  mediaCanvas?: HTMLCanvasElement;
  specOverrides?: PartialSceneSpec;
}

export function buildDesignSpec(
  design: DesignDefinition,
  paramValues: Readonly<Record<string, number>>,
  options?: BuildDesignSpecOptions
): SceneSpec {
  const targetView = options?.viewOverride ?? design.defaultView ?? design.spec.view ?? DEFAULT_SCENE_SPEC.view;
  const clampedParams = clampParamValues(design, paramValues);

  let nextSource = design.spec.source;
  if (design.kind === 'glsl') {
    const baseSource = normalizeSourceInput(design.spec.source);
    if (baseSource.type !== 'glsl') throw new Error(`Design "${design.id}": expected glsl source`);
    const extraUniforms: Record<string, number> = {};
    if (!design.params?.length) {
      for (const [k, v] of Object.entries(paramValues)) {
        if (typeof v === 'number' && Number.isFinite(v)) extraUniforms[k] = v;
      }
    }
    nextSource = {
      type: 'glsl',
      fragmentShader: baseSource.fragmentShader,
      uniforms: { ...(baseSource.uniforms ?? {}), ...extraUniforms, ...clampedParams },
    };
  } else if (design.kind === 'canvas') {
    if (!options?.mediaCanvas) throw new Error(`Design "${design.id}": mediaCanvas is required to build a canvas design spec`);
    nextSource = { type: 'media', element: options.mediaCanvas, flipY: true };
  }

  const baseSpec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
    ...design.spec,
    view: targetView,
    ...(nextSource !== undefined ? { source: nextSource } : {}),
  });
  return options?.specOverrides ? mergeAndValidateSpec(baseSpec, options.specOverrides) : baseSpec;
}
