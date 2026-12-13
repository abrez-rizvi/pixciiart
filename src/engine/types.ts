import {
  PluggableStyleId,
  REGISTERED_STYLE_IDS,
  getDefaultStyleParams,
  getDefaultStyleParamsMap,
  getStyleById,
} from '../styles/index';

export type CoreViewMode = 'amalgamation' | 'ascii' | 'pixel' | 'crt';
export type ViewMode = CoreViewMode | PluggableStyleId;
export type PointerLensMode = 'off' | 'crt' | 'pixel' | 'ascii';
export type MediaElementSource = HTMLCanvasElement | ImageBitmap | HTMLVideoElement;

export type SourceInput =
  | { type: 'builtin'; preset: 'flowRibbons' }
  | { type: 'glsl'; fragmentShader: string; uniforms?: Record<string, number | number[]> }
  | { type: 'media'; element: MediaElementSource; flipY?: boolean };

export type SourceShorthand = SourceInput | 'flowRibbons' | MediaElementSource;
export type CellColorInput = string | [number, number, number] | [number, number, number, number];

export interface PinnedCell {
  col: number;
  row: number;
  ch: string;
  color?: CellColorInput;
}

export interface NormalizedPinnedCell {
  col: number;
  row: number;
  ch: string;
  rgba: [number, number, number, number];
}

export interface EngineMetrics {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  fps: number;
  frameMs: number;
}

export interface FlowSpec {
  speed: number;
  turbulence: number;
  ribbonCount: number;
  sparkDensity: number;
  pointerStrength: number;
}

export interface PaletteSpec {
  background: string;
  cyan: string;
  mint: string;
  cobalt: string;
  violet: string;
  core: string;
  asciiLow: string;
  asciiHigh: string;
}

export interface RoutingSpec {
  asciiMin: number;
  pixelMin: number;
  pixelMax: number;
  crtMin: number;
  asciiStrength: number;
  pixelStrength: number;
  crtStrength: number;
  lensMode: PointerLensMode;
  lensRadius: number;
}

export interface PixelSpec {
  pixelSize: number;
  ditherStrength: number;
  ditherMatrix: 2 | 4;
  colorSteps: number;
  sparkIntensity: number;
}

export interface AsciiSpec {
  cellHeight: number;
  fontFamily: string;
  ramp: string;
  edgeThreshold: number;
  flickerRate: number;
  flickerAmount: number;
  dustAmount: number;
  colorMix: number;
}

export interface CrtSpec {
  bloomStrength: number;
  bloomThreshold: number;
  scanlines: number;
  phosphorMask: number;
  chromaticAberration: number;
  curvature: number;
  vignette: number;
  bezel: number;
  phosphorFloor: number;
}

export interface SceneSpec {
  view: ViewMode;
  source: SourceInput;
  flow: FlowSpec;
  palette: PaletteSpec;
  routing: RoutingSpec;
  pixel: PixelSpec;
  ascii: AsciiSpec;
  crt: CrtSpec;
  styles: Record<string, Record<string, number>>;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends SourceInput
    ? SourceShorthand
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export type PartialSceneSpec = DeepPartial<SceneSpec>;

export interface ValidationIssue {
  path: string;
  message: string;
  expected: string;
  received: unknown;
}

export class SpecValidationError extends Error {
  readonly issues: ValidationIssue[];

  constructor(issues: ValidationIssue[], message?: string) {
    const summary = issues.map((i) => `${i.path}: ${i.message} (expected ${i.expected})`).join('; ');
    super(message ?? `Invalid scene specification: ${summary}`);
    this.name = 'SpecValidationError';
    this.issues = issues;
  }
}

export interface ShaderDiagnostic {
  line: number | null;
  message: string;
  sourceLine?: string;
}

export interface ShaderErrorDetails {
  stage: 'vertex' | 'fragment' | 'link';
  shaderName: string;
  rawLog: string;
  diagnostics: ShaderDiagnostic[];
}

export class ShaderCompileError extends Error {
  readonly stage: 'vertex' | 'fragment' | 'link';
  readonly shaderName: string;
  readonly rawLog: string;
  readonly diagnostics: ShaderDiagnostic[];

  constructor(details: ShaderErrorDetails) {
    const first = details.diagnostics[0];
    const lineInfo = first?.line != null ? ` line ${first.line}` : '';
    const detailText = first ? `${lineInfo}: ${first.message}` : `: ${details.rawLog}`;
    super(`WebGL2 ${details.stage} error in "${details.shaderName}"${detailText}`);
    this.name = 'ShaderCompileError';
    this.stage = details.stage;
    this.shaderName = details.shaderName;
    this.rawLog = details.rawLog;
    this.diagnostics = details.diagnostics;
  }
}

export class WebGLInitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebGLInitError';
  }
}

export const CORE_VIEW_MODES: readonly CoreViewMode[] = ['amalgamation', 'ascii', 'pixel', 'crt'];
export const VIEW_MODES: readonly ViewMode[] = [...CORE_VIEW_MODES, ...REGISTERED_STYLE_IDS];
export const LENS_MODES: readonly PointerLensMode[] = ['off', 'crt', 'pixel', 'ascii'];

export const DEFAULT_SCENE_SPEC: SceneSpec = {
  view: 'amalgamation',
  source: { type: 'builtin', preset: 'flowRibbons' },
  flow: { speed: 1.0, turbulence: 1.0, ribbonCount: 7, sparkDensity: 1.0, pointerStrength: 1.0 },
  palette: {
    background: '#03070c', cyan: '#1ee4ff', mint: '#42f5bc', cobalt: '#245cf2',
    violet: '#bf52ff', core: '#f0ffff', asciiLow: '#134a46', asciiHigh: '#7efae0',
  },
  routing: {
    asciiMin: 0.05, pixelMin: 0.24, pixelMax: 0.72, crtMin: 0.56,
    asciiStrength: 0.94, pixelStrength: 1.0, crtStrength: 0.96, lensMode: 'crt', lensRadius: 0.16,
  },
  pixel: { pixelSize: 6, ditherStrength: 0.92, ditherMatrix: 2, colorSteps: 6, sparkIntensity: 1.0 },
  ascii: {
    cellHeight: 11, fontFamily: '"JetBrains Mono", "Cascadia Mono", "Fira Code", Consolas, monospace',
    ramp: '@WMB8SX=-:.', edgeThreshold: 0.14, flickerRate: 9, flickerAmount: 0.18, dustAmount: 0.65, colorMix: 0.24,
  },
  crt: {
    bloomStrength: 0.76, bloomThreshold: 0.46, scanlines: 0.42, phosphorMask: 0.22,
    chromaticAberration: 0.38, curvature: 0.048, vignette: 0.48, bezel: 0.85, phosphorFloor: 0.042,
  },
  styles: getDefaultStyleParamsMap(),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function isMediaElement(value: unknown): value is MediaElementSource {
  if (typeof value !== 'object' || value === null) return false;
  return (
    (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) ||
    (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) ||
    (typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement)
  );
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const pushIssue = (issues: ValidationIssue[], path: string, message: string, expected: string, received: unknown) =>
  issues.push({ path, message, expected, received });
function fail(path: string, message: string, expected: string, received: unknown): never {
  throw new SpecValidationError([{ path, message, expected, received }]);
}

function collectIssues(issues: ValidationIssue[], fn: () => void, pathPrefix?: string): void {
  try {
    fn();
  } catch (err) {
    if (err instanceof SpecValidationError) {
      issues.push(...(pathPrefix ? err.issues.map((sub) => ({ ...sub, path: `${pathPrefix}.${sub.path}` })) : err.issues));
    } else throw err;
  }
}

export function parseHexColor(hex: string): [number, number, number] {
  if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex)) {
    fail('color', 'invalid hex color string', '#rgb or #rrggbb hex string', hex);
  }
  const raw = hex.slice(1);
  if (raw.length === 3) {
    return [parseInt(raw[0] + raw[0], 16), parseInt(raw[1] + raw[1], 16), parseInt(raw[2] + raw[2], 16)];
  }
  return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)];
}

export function hexToRgbFloat(hex: string): [number, number, number] {
  const [r, g, b] = parseHexColor(hex);
  return [r / 255, g / 255, b / 255];
}

export function parseCellColor(color?: CellColorInput): [number, number, number, number] {
  if (color === undefined) return [216, 255, 245, 255];
  if (typeof color === 'string') return [...parseHexColor(color), 255];
  if (Array.isArray(color) && (color.length === 3 || color.length === 4)) {
    for (let i = 0; i < color.length; i++) {
      if (!isFiniteNumber(color[i])) {
        fail(`color[${i}]`, 'color channel must be a finite number', 'finite number in [0, 1] or [0, 255]', color[i]);
      }
    }
    const useUnit = Math.max(color[0], color[1], color[2]) <= 1 && color.every((c) => c >= 0 && c <= 1);
    const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(useUnit ? v * 255 : v)));
    const a = color.length === 4
      ? color[3] <= 1 && color[3] >= 0 ? Math.round(color[3] * 255) : Math.max(0, Math.min(255, Math.round(color[3])))
      : 255;
    return [toByte(color[0]), toByte(color[1]), toByte(color[2]), a];
  }
  fail('color', 'invalid cell color', 'hex string or [r, g, b] / [r, g, b, a] tuple', color);
}

export function validateViewMode(view: unknown): ViewMode {
  if (typeof view === 'string' && (VIEW_MODES as readonly string[]).includes(view)) return view as ViewMode;
  fail('view', 'unsupported view mode', VIEW_MODES.join(' | '), view);
}

export function normalizeSourceInput(input: unknown): SourceInput {
  if (input === 'flowRibbons') return { type: 'builtin', preset: 'flowRibbons' };
  if (isMediaElement(input)) return { type: 'media', element: input, flipY: true };
  if (!isPlainObject(input)) {
    fail(
      'source',
      'source must be a SourceInput object, "flowRibbons", or media element',
      'SourceInput | "flowRibbons" | HTMLCanvasElement | ImageBitmap | HTMLVideoElement',
      input
    );
  }

  const issues: ValidationIssue[] = [];
  const type = input.type;
  if (type === 'builtin') {
    checkAllowedKeys(input, ['type', 'preset'], 'source', issues);
    if (input.preset !== 'flowRibbons') pushIssue(issues, 'source.preset', 'unknown built-in source preset', '"flowRibbons"', input.preset);
    if (issues.length > 0) throw new SpecValidationError(issues);
    return { type: 'builtin', preset: 'flowRibbons' };
  }

  if (type === 'glsl') {
    checkAllowedKeys(input, ['type', 'fragmentShader', 'uniforms'], 'source', issues);
    if (typeof input.fragmentShader !== 'string' || !input.fragmentShader.trim()) {
      pushIssue(issues, 'source.fragmentShader', 'fragmentShader must be a non-empty GLSL string', 'non-empty string', input.fragmentShader);
    }
    let clonedUniforms: Record<string, number | number[]> | undefined;
    if (input.uniforms !== undefined) {
      if (!isPlainObject(input.uniforms)) {
        pushIssue(issues, 'source.uniforms', 'uniforms must be a plain object mapping uniform names to number or number[]', 'Record<string, number | number[]>', input.uniforms);
      } else {
        clonedUniforms = {};
        for (const [k, v] of Object.entries(input.uniforms)) {
          if (isFiniteNumber(v)) clonedUniforms[k] = v;
          else if (Array.isArray(v) && v.length >= 2 && v.length <= 4 && v.every(isFiniteNumber)) clonedUniforms[k] = [...v];
          else pushIssue(issues, `source.uniforms.${k}`, 'uniform value must be a finite number or vector of 2..4 finite numbers', 'number | [number, ...]', v);
        }
      }
    }
    if (issues.length > 0) throw new SpecValidationError(issues);
    return { type: 'glsl', fragmentShader: input.fragmentShader as string, ...(clonedUniforms ? { uniforms: clonedUniforms } : {}) };
  }

  if (type === 'media') {
    checkAllowedKeys(input, ['type', 'element', 'flipY'], 'source', issues);
    if (!isMediaElement(input.element)) {
      pushIssue(issues, 'source.element', 'element must be an HTMLCanvasElement, ImageBitmap, or HTMLVideoElement', 'HTMLCanvasElement | ImageBitmap | HTMLVideoElement', input.element);
    }
    if (input.flipY !== undefined && typeof input.flipY !== 'boolean') {
      pushIssue(issues, 'source.flipY', 'flipY must be a boolean', 'boolean', input.flipY);
    }
    if (issues.length > 0) throw new SpecValidationError(issues);
    return { type: 'media', element: input.element as MediaElementSource, flipY: input.flipY === undefined ? true : Boolean(input.flipY) };
  }

  fail('source.type', 'unsupported source type', '"builtin" | "glsl" | "media"', type);
}

export type NumRule = readonly [min: number, max: number, integer?: boolean];

export const FLOW_NUM_RULES: Record<keyof FlowSpec, NumRule> = {
  speed: [0, 5], turbulence: [0, 3], ribbonCount: [1, 12, true], sparkDensity: [0, 3], pointerStrength: [0, 3],
};
export const PALETTE_KEYS: readonly (keyof PaletteSpec)[] = [
  'background', 'cyan', 'mint', 'cobalt', 'violet', 'core', 'asciiLow', 'asciiHigh',
];
export const ROUTING_NUM_RULES: Record<Exclude<keyof RoutingSpec, 'lensMode'>, NumRule> = {
  asciiMin: [0, 0.9], pixelMin: [0, 0.95], pixelMax: [0.05, 1.5], crtMin: [0.1, 1.5],
  asciiStrength: [0, 2.5], pixelStrength: [0, 2.5], crtStrength: [0, 2.5], lensRadius: [0.02, 0.6],
};
export const PIXEL_NUM_RULES: Record<Exclude<keyof PixelSpec, 'ditherMatrix'>, NumRule> = {
  pixelSize: [2, 32], ditherStrength: [0, 1.5], colorSteps: [2, 16, true], sparkIntensity: [0, 2.5],
};
export const ASCII_NUM_RULES: Record<Exclude<keyof AsciiSpec, 'fontFamily' | 'ramp'>, NumRule> = {
  cellHeight: [6, 36], edgeThreshold: [0.02, 1], flickerRate: [0, 30], flickerAmount: [0, 1], dustAmount: [0, 1.5], colorMix: [0, 1],
};
export const CRT_NUM_RULES: Record<keyof CrtSpec, NumRule> = {
  bloomStrength: [0, 2.5], bloomThreshold: [0.05, 1.5], scanlines: [0, 1.5], phosphorMask: [0, 1],
  chromaticAberration: [0, 2], curvature: [0, 0.35], vignette: [0, 1.5], bezel: [0, 1.5], phosphorFloor: [0, 0.25],
};

const SPEC_KEYS = ['view', 'source', 'flow', 'palette', 'routing', 'pixel', 'ascii', 'crt', 'styles'] as const;
const FLOW_KEYS = Object.keys(FLOW_NUM_RULES);
const ROUTING_KEYS = [...Object.keys(ROUTING_NUM_RULES), 'lensMode'];
const PIXEL_KEYS = [...Object.keys(PIXEL_NUM_RULES), 'ditherMatrix'];
const ASCII_KEYS = [...Object.keys(ASCII_NUM_RULES), 'fontFamily', 'ramp'];
const CRT_KEYS = Object.keys(CRT_NUM_RULES);

function checkAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[], prefix: string, issues: ValidationIssue[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) pushIssue(issues, `${prefix}.${key}`, 'unknown property', `one of [${allowed.join(', ')}]`, key);
  }
}

function readNum(
  obj: Record<string, unknown>, key: string, fallback: number,
  [min, max, integer = false]: NumRule, prefix: string, issues: ValidationIssue[]
): number {
  const val = obj[key];
  if (val === undefined) return fallback;
  const expected = `${integer ? 'integer' : 'number'} in [${min}, ${max}]`;
  if (!isFiniteNumber(val)) return pushIssue(issues, `${prefix}.${key}`, 'must be a finite number', expected, val), fallback;
  if (integer && !Number.isInteger(val)) return pushIssue(issues, `${prefix}.${key}`, 'must be an integer', expected, val), fallback;
  if (val < min || val > max) return pushIssue(issues, `${prefix}.${key}`, `out of bounds (got ${val})`, expected, val), fallback;
  return val;
}

function readNumMap<K extends string>(
  raw: Record<string, unknown>, target: Record<K, number>, rules: Record<K, NumRule>, prefix: string, issues: ValidationIssue[]
): void {
  for (const key of Object.keys(rules) as K[]) target[key] = readNum(raw, key, target[key], rules[key], prefix, issues);
}

function readEnum<T>(
  obj: Record<string, unknown>, key: string, fallback: T, allowed: readonly T[],
  prefix: string, message: string, issues: ValidationIssue[]
): T {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (allowed.includes(val as T)) return val as T;
  pushIssue(issues, `${prefix}.${key}`, message, allowed.join(' | '), val);
  return fallback;
}

function readNonEmptyString(
  obj: Record<string, unknown>, key: string, fallback: string, prefix: string, expected: string, issues: ValidationIssue[]
): string {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (typeof val === 'string' && val.trim().length > 0) return val;
  pushIssue(issues, `${prefix}.${key}`, `${key} must be a non-empty string`, expected, val);
  return fallback;
}

function validateSection<T extends object>(
  raw: unknown, base: T, section: string, expected: string, allowedKeys: readonly string[],
  issues: ValidationIssue[], apply: (obj: Record<string, unknown>, next: T) => void
): T {
  const next = { ...base };
  if (raw === undefined) return next;
  if (!isPlainObject(raw)) {
    pushIssue(issues, section, 'must be a plain object', expected, raw);
    return next;
  }
  checkAllowedKeys(raw, allowedKeys, section, issues);
  apply(raw, next);
  return next;
}

function cloneSource(source: SourceInput): SourceInput {
  if (source.type === 'builtin') return { type: 'builtin', preset: source.preset };
  if (source.type === 'glsl') {
    return {
      type: 'glsl',
      fragmentShader: source.fragmentShader,
      ...(source.uniforms
        ? { uniforms: Object.fromEntries(Object.entries(source.uniforms).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])) }
        : {}),
    };
  }
  return { type: 'media', element: source.element, flipY: source.flipY };
}

export function cloneSceneSpec(spec: SceneSpec): SceneSpec {
  const styles: Record<string, Record<string, number>> = {};
  for (const [id, map] of Object.entries(spec.styles)) styles[id] = { ...map };
  return {
    view: spec.view, source: cloneSource(spec.source), flow: { ...spec.flow }, palette: { ...spec.palette },
    routing: { ...spec.routing }, pixel: { ...spec.pixel }, ascii: { ...spec.ascii }, crt: { ...spec.crt }, styles,
  };
}

export function mergeAndValidateSpec(base: SceneSpec, partial?: unknown): SceneSpec {
  if (partial === undefined) return cloneSceneSpec(base);
  if (!isPlainObject(partial)) fail('spec', 'scene specification must be a plain object', 'PartialSceneSpec object', partial);

  const issues: ValidationIssue[] = [];
  checkAllowedKeys(partial, SPEC_KEYS, 'spec', issues);

  let nextView = base.view;
  if (partial.view !== undefined) collectIssues(issues, () => { nextView = validateViewMode(partial.view); });

  let nextSource = cloneSource(base.source);
  if (partial.source !== undefined) collectIssues(issues, () => { nextSource = normalizeSourceInput(partial.source); });

  const nextFlow = validateSection(partial.flow, base.flow, 'flow', 'Partial<FlowSpec>', FLOW_KEYS, issues, (obj, next) =>
    readNumMap(obj, next, FLOW_NUM_RULES, 'flow', issues)
  );
  const nextPalette = validateSection(partial.palette, base.palette, 'palette', 'Partial<PaletteSpec>', PALETTE_KEYS, issues, (obj, next) => {
    for (const key of PALETTE_KEYS) {
      const val = obj[key];
      if (val === undefined) continue;
      if (typeof val !== 'string' || !HEX_COLOR_RE.test(val)) pushIssue(issues, `palette.${key}`, 'invalid hex color', '#rgb or #rrggbb', val);
      else next[key] = val;
    }
  });
  const nextRouting = validateSection(partial.routing, base.routing, 'routing', 'Partial<RoutingSpec>', ROUTING_KEYS, issues, (obj, next) => {
    readNumMap(obj, next as unknown as Record<Exclude<keyof RoutingSpec, 'lensMode'>, number>, ROUTING_NUM_RULES, 'routing', issues);
    next.lensMode = readEnum(obj, 'lensMode', next.lensMode, LENS_MODES, 'routing', 'unsupported pointer lens mode', issues);
    if (next.pixelMin >= next.pixelMax) pushIssue(issues, 'routing.pixelMin', 'pixelMin must be strictly less than pixelMax', `< ${next.pixelMax}`, next.pixelMin);
  });
  const nextPixel = validateSection(partial.pixel, base.pixel, 'pixel', 'Partial<PixelSpec>', PIXEL_KEYS, issues, (obj, next) => {
    readNumMap(obj, next as unknown as Record<Exclude<keyof PixelSpec, 'ditherMatrix'>, number>, PIXEL_NUM_RULES, 'pixel', issues);
    next.ditherMatrix = readEnum(obj, 'ditherMatrix', next.ditherMatrix, [2, 4] as const, 'pixel', 'ditherMatrix must be 2 or 4', issues);
  });
  const nextAscii = validateSection(partial.ascii, base.ascii, 'ascii', 'Partial<AsciiSpec>', ASCII_KEYS, issues, (obj, next) => {
    readNumMap(obj, next as unknown as Record<Exclude<keyof AsciiSpec, 'fontFamily' | 'ramp'>, number>, ASCII_NUM_RULES, 'ascii', issues);
    next.fontFamily = readNonEmptyString(obj, 'fontFamily', next.fontFamily, 'ascii', 'non-empty CSS font-family string', issues);
    if (obj.ramp !== undefined) {
      if (typeof obj.ramp !== 'string' || obj.ramp.length < 2 || obj.ramp.length > 32) {
        pushIssue(issues, 'ascii.ramp', 'ramp must be 2..32 printable ASCII characters', 'string of length 2..32', obj.ramp);
      } else if ([...obj.ramp].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) > 126)) {
        pushIssue(issues, 'ascii.ramp', 'ramp characters must be printable ASCII (32..126)', 'printable ASCII string', obj.ramp);
      } else next.ramp = obj.ramp;
    }
  });
  const nextCrt = validateSection(partial.crt, base.crt, 'crt', 'Partial<CrtSpec>', CRT_KEYS, issues, (obj, next) =>
    readNumMap(obj, next, CRT_NUM_RULES, 'crt', issues)
  );

  const nextStyles: Record<string, Record<string, number>> = {};
  for (const [styleId, defMap] of Object.entries(getDefaultStyleParamsMap())) {
    nextStyles[styleId] = { ...defMap, ...(base.styles?.[styleId] ?? {}) };
  }
  if (partial.styles !== undefined) {
    if (!isPlainObject(partial.styles)) {
      pushIssue(issues, 'styles', 'must be a plain object mapping style ids to parameter overrides', 'Record<string, Record<string, number>>', partial.styles);
    } else {
      for (const [styleId, rawParams] of Object.entries(partial.styles)) {
        const styleDef = getStyleById(styleId);
        if (!styleDef) { pushIssue(issues, `styles.${styleId}`, 'unknown style pass', `one of [${REGISTERED_STYLE_IDS.join(', ')}]`, styleId); continue; }
        if (rawParams === undefined) continue;
        if (!isPlainObject(rawParams)) { pushIssue(issues, `styles.${styleId}`, 'style parameters must be a plain object', 'Partial<Record<string, number>>', rawParams); continue; }
        checkAllowedKeys(rawParams, styleDef.params.map((p) => p.key), `styles.${styleId}`, issues);
        const rules: Record<string, NumRule> = Object.fromEntries(styleDef.params.map((p) => [p.key, [p.min, p.max, Boolean(p.integer)]]));
        const targetMap = { ...getDefaultStyleParams(styleDef), ...(nextStyles[styleId] ?? {}) };
        readNumMap(rawParams, targetMap, rules, `styles.${styleId}`, issues);
        nextStyles[styleId] = targetMap;
      }
    }
  }

  if (issues.length > 0) throw new SpecValidationError(issues);
  return { view: nextView, source: nextSource, flow: nextFlow, palette: nextPalette, routing: nextRouting, pixel: nextPixel, ascii: nextAscii, crt: nextCrt, styles: nextStyles };
}

export function validatePinnedCells(cells: unknown): NormalizedPinnedCell[] {
  if (!Array.isArray(cells)) fail('cells', 'setCells expects an array of PinnedCell entries', 'PinnedCell[]', cells);
  const issues: ValidationIssue[] = [];
  const normalized: NormalizedPinnedCell[] = [];

  for (let i = 0; i < cells.length; i++) {
    const item = cells[i];
    const prefix = `cells[${i}]`;
    if (!isPlainObject(item)) { pushIssue(issues, prefix, 'cell entry must be a plain object', '{ col, row, ch, color? }', item); continue; }
    checkAllowedKeys(item, ['col', 'row', 'ch', 'color'], prefix, issues);
    if (!isFiniteNumber(item.col) || !Number.isInteger(item.col)) pushIssue(issues, `${prefix}.col`, 'col must be a finite integer', 'integer', item.col);
    if (!isFiniteNumber(item.row) || !Number.isInteger(item.row)) pushIssue(issues, `${prefix}.row`, 'row must be a finite integer', 'integer', item.row);
    if (typeof item.ch !== 'string' || item.ch.length === 0) pushIssue(issues, `${prefix}.ch`, 'ch must be a non-empty string', 'single printable character', item.ch);
    let rgba: [number, number, number, number] = [216, 255, 245, 255];
    if (item.color !== undefined) collectIssues(issues, () => { rgba = parseCellColor(item.color as CellColorInput); }, prefix);
    if (issues.length === 0) normalized.push({ col: item.col as number, row: item.row as number, ch: (item.ch as string)[0], rgba });
  }

  if (issues.length > 0) throw new SpecValidationError(issues);
  return normalized;
}

export function parseShaderInfoLog(rawLog: string, source?: string): ShaderDiagnostic[] {
  const trimmed = rawLog.trim();
  if (!trimmed) return [];
  const sourceLines = source ? source.split(/\r?\n/) : [];
  return trimmed
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((lineText) => {
      const match =
        lineText.match(/^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.+)$/i) ??
        lineText.match(/^\d+\((\d+)\)\s*:\s*(.+)$/);
      if (!match) return { line: null, message: lineText.trim() };
      const lineNum = Number.parseInt(match[1], 10);
      const sourceLine = lineNum >= 1 && lineNum <= sourceLines.length ? sourceLines[lineNum - 1] : undefined;
      return {
        line: Number.isFinite(lineNum) ? lineNum : null,
        message: match[2].trim(),
        ...(sourceLine !== undefined ? { sourceLine } : {}),
      };
    });
}
