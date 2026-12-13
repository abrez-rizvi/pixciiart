import {
  DEFAULT_SCENE_SPEC,
  EngineMetrics,
  PaletteSpec,
  PartialSceneSpec,
  PinnedCell,
  SceneSpec,
  ViewMode,
  VIEW_MODES,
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
}

const DESIGN_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const MIN_DEFAULT_SIZE = 160;
const MAX_DEFAULT_SIZE = 2400;

export function validateDesignDefinition(def: DesignDefinition): void {
  if (!def || typeof def !== 'object') {
    throw new Error('Design definition must be a non-null object');
  }
  if (typeof def.id !== 'string' || !DESIGN_ID_RE.test(def.id)) {
    throw new Error(
      `Invalid design id "${String(def.id)}": expected lowercase alphanumeric slug matching /^[a-z0-9][a-z0-9-]*$/`
    );
  }
  if (typeof def.name !== 'string' || def.name.trim().length === 0) {
    throw new Error(`Design "${def.id}": name must be a non-empty string`);
  }
  if (typeof def.description !== 'string' || def.description.trim().length === 0) {
    throw new Error(`Design "${def.id}": description must be a non-empty string`);
  }
  if (def.kind !== 'flow' && def.kind !== 'glsl' && def.kind !== 'canvas') {
    throw new Error(`Design "${def.id}": invalid kind "${String(def.kind)}"`);
  }
  if (def.defaultView !== undefined && !VIEW_MODES.includes(def.defaultView)) {
    throw new Error(`Design "${def.id}": invalid defaultView "${String(def.defaultView)}"`);
  }

  if (def.defaultSize !== undefined) {
    const { width, height } = def.defaultSize;
    const validW =
      typeof width === 'number' &&
      Number.isInteger(width) &&
      width >= MIN_DEFAULT_SIZE &&
      width <= MAX_DEFAULT_SIZE;
    const validH =
      typeof height === 'number' &&
      Number.isInteger(height) &&
      height >= MIN_DEFAULT_SIZE &&
      height <= MAX_DEFAULT_SIZE;
    if (!validW || !validH) {
      throw new Error(
        `Design "${def.id}": defaultSize width/height must be integers in [${MIN_DEFAULT_SIZE}, ${MAX_DEFAULT_SIZE}]`
      );
    }
  }

  if (def.kind === 'canvas') {
    if (typeof def.renderCanvas !== 'function') {
      throw new Error(`Design "${def.id}": canvas design requires a renderCanvas function`);
    }
  } else if (def.renderCanvas !== undefined) {
    throw new Error(`Design "${def.id}": renderCanvas is only valid when kind === "canvas"`);
  }

  if (def.kind === 'glsl') {
    const src = def.spec?.source;
    if (
      !src ||
      typeof src !== 'object' ||
      !('type' in src) ||
      src.type !== 'glsl' ||
      typeof src.fragmentShader !== 'string' ||
      src.fragmentShader.trim().length === 0
    ) {
      throw new Error(
        `Design "${def.id}": glsl design requires spec.source = { type: "glsl", fragmentShader }`
      );
    }
  }

  if (def.params !== undefined) {
    const seenKeys = new Set<string>();
    for (const param of def.params) {
      if (typeof param.key !== 'string' || param.key.trim().length === 0) {
        throw new Error(`Design "${def.id}": param key must be a non-empty string`);
      }
      if (seenKeys.has(param.key)) {
        throw new Error(`Design "${def.id}": duplicate param key "${param.key}"`);
      }
      seenKeys.add(param.key);
      if (typeof param.label !== 'string' || param.label.trim().length === 0) {
        throw new Error(`Design "${def.id}" param "${param.key}": label must be non-empty`);
      }
      if (
        !Number.isFinite(param.min) ||
        !Number.isFinite(param.max) ||
        !Number.isFinite(param.step) ||
        !Number.isFinite(param.defaultValue)
      ) {
        throw new Error(
          `Design "${def.id}" param "${param.key}": min/max/step/defaultValue must be finite numbers`
        );
      }
      if (param.min >= param.max) {
        throw new Error(`Design "${def.id}" param "${param.key}": min must be < max`);
      }
      if (param.step <= 0) {
        throw new Error(`Design "${def.id}" param "${param.key}": step must be > 0`);
      }
      if (param.defaultValue < param.min || param.defaultValue > param.max) {
        throw new Error(
          `Design "${def.id}" param "${param.key}": defaultValue (${param.defaultValue}) out of [${param.min}, ${param.max}]`
        );
      }
    }
  }

  // Validate spec (for canvas designs, omit runtime HTMLCanvasElement so Node tests remain DOM-free)
  if (!def.spec || typeof def.spec !== 'object') {
    throw new Error(`Design "${def.id}": spec must be an object`);
  }
  const specForValidation: PartialSceneSpec =
    def.kind === 'canvas' ? { ...def.spec, source: undefined } : def.spec;
  mergeAndValidateSpec(DEFAULT_SCENE_SPEC, specForValidation);
}

export function getDefaultParamValues(design: DesignDefinition): Record<string, number> {
  const out: Record<string, number> = {};
  if (!design.params) return out;
  for (const param of design.params) {
    out[param.key] = param.defaultValue;
  }
  return out;
}

export function clampParamValues(
  design: DesignDefinition,
  overrides?: Readonly<Record<string, number>>
): Record<string, number> {
  const out = getDefaultParamValues(design);
  if (!design.params || !overrides) return out;
  for (const param of design.params) {
    const raw = overrides[param.key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      out[param.key] = Math.max(param.min, Math.min(param.max, raw));
    }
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
    if (baseSource.type !== 'glsl') {
      throw new Error(`Design "${design.id}": expected glsl source`);
    }
    const extraUniforms: Record<string, number> = {};
    if (!design.params || design.params.length === 0) {
      for (const [k, v] of Object.entries(paramValues)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          extraUniforms[k] = v;
        }
      }
    }
    nextSource = {
      type: 'glsl',
      fragmentShader: baseSource.fragmentShader,
      uniforms: {
        ...(baseSource.uniforms ?? {}),
        ...extraUniforms,
        ...clampedParams,
      },
    };
  } else if (design.kind === 'canvas') {
    if (!options?.mediaCanvas) {
      throw new Error(`Design "${design.id}": mediaCanvas is required to build a canvas design spec`);
    }
    nextSource = {
      type: 'media',
      element: options.mediaCanvas,
      flipY: true,
    };
  }

  const baseSpec = mergeAndValidateSpec(DEFAULT_SCENE_SPEC, {
    ...design.spec,
    view: targetView,
    ...(nextSource !== undefined ? { source: nextSource } : {}),
  });
  return options?.specOverrides ? mergeAndValidateSpec(baseSpec, options.specOverrides) : baseSpec;
}
