import {
  PluggableStyleId,
  REGISTERED_STYLE_IDS,
  getDefaultStyleParams,
  getDefaultStyleParamsMap,
  getStyleById,
} from '../styles/definitions';
import type { NumRule as StyleNumRule } from './types';

export type CoreViewMode = 'amalgamation' | 'ascii' | 'pixel' | 'crt';
export type ViewMode = CoreViewMode | PluggableStyleId;

export type PointerLensMode = 'off' | 'crt' | 'pixel' | 'ascii';

export type MediaElementSource = HTMLCanvasElement | ImageBitmap | HTMLVideoElement;

export type SourceInput =
  | { type: 'builtin'; preset: 'flowRibbons' }
  | {
      type: 'glsl';
      fragmentShader: string;
      uniforms?: Record<string, number | number[]>;
    }
  | {
      type: 'media';
      element: MediaElementSource;
      flipY?: boolean;
    };

export type SourceShorthand = SourceInput | 'flowRibbons' | MediaElementSource;

export type CellColorInput =
  | string
  | [number, number, number]
  | [number, number, number, number];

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
    const summary = issues
      .map((i) => `${i.path}: ${i.message} (expected ${i.expected})`)
      .join('; ');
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
  flow: {
    speed: 1.0,
    turbulence: 1.0,
    ribbonCount: 7,
    sparkDensity: 1.0,
    pointerStrength: 1.0,
  },
  palette: {
    background: '#03070c',
    cyan: '#1ee4ff',
    mint: '#42f5bc',
    cobalt: '#245cf2',
    violet: '#bf52ff',
    core: '#f0ffff',
    asciiLow: '#134a46',
    asciiHigh: '#7efae0',
  },
  routing: {
    asciiMin: 0.05,
    pixelMin: 0.24,
    pixelMax: 0.72,
    crtMin: 0.56,
    asciiStrength: 0.94,
    pixelStrength: 1.0,
    crtStrength: 0.96,
    lensMode: 'crt',
    lensRadius: 0.16,
  },
  pixel: {
    pixelSize: 6,
    ditherStrength: 0.92,
    ditherMatrix: 2,
    colorSteps: 6,
    sparkIntensity: 1.0,
  },
  ascii: {
    cellHeight: 11,
    fontFamily: '"JetBrains Mono", "Cascadia Mono", "Fira Code", Consolas, monospace',
    ramp: '@WMB8SX=-:.',
    edgeThreshold: 0.14,
    flickerRate: 9,
    flickerAmount: 0.18,
    dustAmount: 0.65,
    colorMix: 0.24,
  },
  crt: {
    bloomStrength: 0.76,
    bloomThreshold: 0.46,
    scanlines: 0.42,
    phosphorMask: 0.22,
    chromaticAberration: 0.38,
    curvature: 0.048,
    vignette: 0.48,
    bezel: 0.85,
    phosphorFloor: 0.042,
  },
  styles: getDefaultStyleParamsMap(),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMediaElement(value: unknown): value is MediaElementSource {
  if (typeof value !== 'object' || value === null) return false;
  if (typeof HTMLCanvasElement !== 'undefined' && value instanceof HTMLCanvasElement) return true;
  if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) return true;
  if (typeof HTMLVideoElement !== 'undefined' && value instanceof HTMLVideoElement) return true;
  return false;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function fail(path: string, message: string, expected: string, received: unknown): never {
  throw new SpecValidationError([{ path, message, expected, received }]);
}

export function parseHexColor(hex: string): [number, number, number] {
  if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex)) {
    fail('color', 'invalid hex color string', '#rgb or #rrggbb hex string', hex);
  }
  const raw = hex.slice(1);
  if (raw.length === 3) {
    return [
      parseInt(raw[0] + raw[0], 16),
      parseInt(raw[1] + raw[1], 16),
      parseInt(raw[2] + raw[2], 16),
    ];
  }
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

export function hexToRgbFloat(hex: string): [number, number, number] {
  const [r, g, b] = parseHexColor(hex);
  return [r / 255, g / 255, b / 255];
}

export function parseCellColor(color?: CellColorInput): [number, number, number, number] {
  if (color === undefined) {
    return [216, 255, 245, 255];
  }
  if (typeof color === 'string') {
    const [r, g, b] = parseHexColor(color);
    return [r, g, b, 255];
  }
  if (Array.isArray(color) && (color.length === 3 || color.length === 4)) {
    for (let i = 0; i < color.length; i++) {
      if (!isFiniteNumber(color[i])) {
        fail(
          `color[${i}]`,
          'color channel must be a finite number',
          'finite number in [0, 1] or [0, 255]',
          color[i]
        );
      }
    }
    const maxRgb = Math.max(color[0], color[1], color[2]);
    const useUnitScale = maxRgb <= 1 && color.every((c) => c >= 0 && c <= 1);
    const toByte = (v: number) =>
      Math.max(0, Math.min(255, Math.round(useUnitScale ? v * 255 : v)));
    const a =
      color.length === 4
        ? color[3] <= 1 && color[3] >= 0
          ? Math.round(color[3] * 255)
          : Math.max(0, Math.min(255, Math.round(color[3])))
        : 255;
    return [toByte(color[0]), toByte(color[1]), toByte(color[2]), a];
  }
  fail('color', 'invalid cell color', 'hex string or [r, g, b] / [r, g, b, a] tuple', color);
}

export function validateViewMode(view: unknown): ViewMode {
  if (typeof view === 'string' && (VIEW_MODES as readonly string[]).includes(view)) {
    return view as ViewMode;
  }
  fail('view', 'unsupported view mode', VIEW_MODES.join(' | '), view);
}

export function normalizeSourceInput(input: unknown): SourceInput {
  if (input === 'flowRibbons') {
    return { type: 'builtin', preset: 'flowRibbons' };
  }
  if (isMediaElement(input)) {
    return { type: 'media', element: input, flipY: true };
  }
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
    if (input.preset !== 'flowRibbons') {
      issues.push({
        path: 'source.preset',
        message: 'unknown built-in source preset',
        expected: '"flowRibbons"',
        received: input.preset,
      });
    }
    if (issues.length > 0) throw new SpecValidationError(issues);
    return { type: 'builtin', preset: 'flowRibbons' };
  }

  if (type === 'glsl') {
    checkAllowedKeys(input, ['type', 'fragmentShader', 'uniforms'], 'source', issues);
    if (typeof input.fragmentShader !== 'string' || input.fragmentShader.trim().length === 0) {
      issues.push({
        path: 'source.fragmentShader',
        message: 'fragmentShader must be a non-empty GLSL string',
        expected: 'non-empty string',
        received: input.fragmentShader,
      });
    }
    let clonedUniforms: Record<string, number | number[]> | undefined;
    if (input.uniforms !== undefined) {
      if (!isPlainObject(input.uniforms)) {
        issues.push({
          path: 'source.uniforms',
          message: 'uniforms must be a plain object mapping uniform names to number or number[]',
          expected: 'Record<string, number | number[]>',
          received: input.uniforms,
        });
      } else {
        clonedUniforms = {};
        for (const [k, v] of Object.entries(input.uniforms)) {
          if (isFiniteNumber(v)) {
            clonedUniforms[k] = v;
          } else if (
            Array.isArray(v) &&
            v.length >= 2 &&
            v.length <= 4 &&
            v.every(isFiniteNumber)
          ) {
            clonedUniforms[k] = [...v];
          } else {
            issues.push({
              path: `source.uniforms.${k}`,
              message: 'uniform value must be a finite number or vector of 2..4 finite numbers',
              expected: 'number | [number, ...]',
              received: v,
            });
          }
        }
      }
    }
    if (issues.length > 0) throw new SpecValidationError(issues);
    return {
      type: 'glsl',
      fragmentShader: input.fragmentShader as string,
      ...(clonedUniforms ? { uniforms: clonedUniforms } : {}),
    };
  }

  if (type === 'media') {
    checkAllowedKeys(input, ['type', 'element', 'flipY'], 'source', issues);
    if (!isMediaElement(input.element)) {
      issues.push({
        path: 'source.element',
        message: 'element must be an HTMLCanvasElement, ImageBitmap, or HTMLVideoElement',
        expected: 'HTMLCanvasElement | ImageBitmap | HTMLVideoElement',
        received: input.element,
      });
    }
    if (input.flipY !== undefined && typeof input.flipY !== 'boolean') {
      issues.push({
        path: 'source.flipY',
        message: 'flipY must be a boolean',
        expected: 'boolean',
        received: input.flipY,
      });
    }
    if (issues.length > 0) throw new SpecValidationError(issues);
    return {
      type: 'media',
      element: input.element as MediaElementSource,
      flipY: input.flipY === undefined ? true : Boolean(input.flipY),
    };
  }

  fail('source.type', 'unsupported source type', '"builtin" | "glsl" | "media"', type);
}

export type NumRule = readonly [min: number, max: number, integer?: boolean];

export const FLOW_NUM_RULES: Record<keyof FlowSpec, NumRule> = {
  speed: [0, 5],
  turbulence: [0, 3],
  ribbonCount: [1, 12, true],
  sparkDensity: [0, 3],
  pointerStrength: [0, 3],
};

export const PALETTE_KEYS: readonly (keyof PaletteSpec)[] = [
  'background',
  'cyan',
  'mint',
  'cobalt',
  'violet',
  'core',
  'asciiLow',
  'asciiHigh',
];

export const ROUTING_NUM_RULES: Record<Exclude<keyof RoutingSpec, 'lensMode'>, NumRule> = {
  asciiMin: [0, 0.9],
  pixelMin: [0, 0.95],
  pixelMax: [0.05, 1.5],
  crtMin: [0.1, 1.5],
  asciiStrength: [0, 2.5],
  pixelStrength: [0, 2.5],
  crtStrength: [0, 2.5],
  lensRadius: [0.02, 0.6],
};

export const PIXEL_NUM_RULES: Record<Exclude<keyof PixelSpec, 'ditherMatrix'>, NumRule> = {
  pixelSize: [2, 32],
  ditherStrength: [0, 1.5],
  colorSteps: [2, 16, true],
  sparkIntensity: [0, 2.5],
};

export const ASCII_NUM_RULES: Record<Exclude<keyof AsciiSpec, 'fontFamily' | 'ramp'>, NumRule> = {
  cellHeight: [6, 36],
  edgeThreshold: [0.02, 1],
  flickerRate: [0, 30],
  flickerAmount: [0, 1],
  dustAmount: [0, 1.5],
  colorMix: [0, 1],
};

export const CRT_NUM_RULES: Record<keyof CrtSpec, NumRule> = {
  bloomStrength: [0, 2.5],
  bloomThreshold: [0.05, 1.5],
  scanlines: [0, 1.5],
  phosphorMask: [0, 1],
  chromaticAberration: [0, 2],
  curvature: [0, 0.35],
  vignette: [0, 1.5],
  bezel: [0, 1.5],
  phosphorFloor: [0, 0.25],
};

const SPEC_KEYS = ['view', 'source', 'flow', 'palette', 'routing', 'pixel', 'ascii', 'crt', 'styles'] as const;
const FLOW_KEYS = Object.keys(FLOW_NUM_RULES);
const ROUTING_KEYS = [...Object.keys(ROUTING_NUM_RULES), 'lensMode'];
const PIXEL_KEYS = [...Object.keys(PIXEL_NUM_RULES), 'ditherMatrix'];
const ASCII_KEYS = [...Object.keys(ASCII_NUM_RULES), 'fontFamily', 'ramp'];
const CRT_KEYS = Object.keys(CRT_NUM_RULES);

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  prefix: string,
  issues: ValidationIssue[]
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      issues.push({
        path: `${prefix}.${key}`,
        message: 'unknown property',
        expected: `one of [${allowed.join(', ')}]`,
        received: key,
      });
    }
  }
}

function readNum(
  obj: Record<string, unknown>,
  key: string,
  fallback: number,
  [min, max, integer = false]: NumRule,
  prefix: string,
  issues: ValidationIssue[]
): number {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (!isFiniteNumber(val)) {
    issues.push({
      path: `${prefix}.${key}`,
      message: 'must be a finite number',
      expected: `number in [${min}, ${max}]`,
      received: val,
    });
    return fallback;
  }
  if (integer && !Number.isInteger(val)) {
    issues.push({
      path: `${prefix}.${key}`,
      message: 'must be an integer',
      expected: `integer in [${min}, ${max}]`,
      received: val,
    });
    return fallback;
  }
  if (val < min || val > max) {
    issues.push({
      path: `${prefix}.${key}`,
      message: `out of bounds (got ${val})`,
      expected: `number in [${min}, ${max}]`,
      received: val,
    });
    return fallback;
  }
  return val;
}

function readNumMap<K extends string>(
  raw: Record<string, unknown>,
  target: Record<K, number>,
  rules: Record<K, NumRule>,
  prefix: string,
  issues: ValidationIssue[]
): void {
  for (const key of Object.keys(rules) as K[]) {
    target[key] = readNum(raw, key, target[key], rules[key], prefix, issues);
  }
}

function validateSection<T extends object>(
  raw: unknown,
  base: T,
  section: string,
  expected: string,
  allowedKeys: readonly string[],
  issues: ValidationIssue[],
  apply: (obj: Record<string, unknown>, next: T) => void
): T {
  const next = { ...base };
  if (raw === undefined) return next;
  if (!isPlainObject(raw)) {
    issues.push({ path: section, message: 'must be a plain object', expected, received: raw });
    return next;
  }
  checkAllowedKeys(raw, allowedKeys, section, issues);
  apply(raw, next);
  return next;
}

function cloneSource(source: SourceInput): SourceInput {
  if (source.type === 'builtin') {
    return { type: 'builtin', preset: source.preset };
  }
  if (source.type === 'glsl') {
    return {
      type: 'glsl',
      fragmentShader: source.fragmentShader,
      ...(source.uniforms
        ? {
            uniforms: Object.fromEntries(
              Object.entries(source.uniforms).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])
            ),
          }
        : {}),
    };
  }
  return { type: 'media', element: source.element, flipY: source.flipY };
}

export function cloneSceneSpec(spec: SceneSpec): SceneSpec {
  const clonedStyles: Record<string, Record<string, number>> = {};
  for (const [styleId, map] of Object.entries(spec.styles)) {
    clonedStyles[styleId] = { ...map };
  }
  return {
    view: spec.view,
    source: cloneSource(spec.source),
    flow: { ...spec.flow },
    palette: { ...spec.palette },
    routing: { ...spec.routing },
    pixel: { ...spec.pixel },
    ascii: { ...spec.ascii },
    crt: { ...spec.crt },
    styles: clonedStyles,
  };
}

export function mergeAndValidateSpec(base: SceneSpec, partial?: unknown): SceneSpec {
  if (partial === undefined) {
    return cloneSceneSpec(base);
  }
  if (!isPlainObject(partial)) {
    fail('spec', 'scene specification must be a plain object', 'PartialSceneSpec object', partial);
  }

  const issues: ValidationIssue[] = [];
  checkAllowedKeys(partial, SPEC_KEYS, 'spec', issues);

  let nextView = base.view;
  if (partial.view !== undefined) {
    try {
      nextView = validateViewMode(partial.view);
    } catch (err) {
      if (err instanceof SpecValidationError) issues.push(...err.issues);
      else throw err;
    }
  }

  let nextSource = cloneSource(base.source);
  if (partial.source !== undefined) {
    try {
      nextSource = normalizeSourceInput(partial.source);
    } catch (err) {
      if (err instanceof SpecValidationError) issues.push(...err.issues);
      else throw err;
    }
  }

  const nextFlow = validateSection(
    partial.flow,
    base.flow,
    'flow',
    'Partial<FlowSpec>',
    FLOW_KEYS,
    issues,
    (obj, next) => readNumMap(obj, next, FLOW_NUM_RULES, 'flow', issues)
  );

  const nextPalette = validateSection(
    partial.palette,
    base.palette,
    'palette',
    'Partial<PaletteSpec>',
    PALETTE_KEYS,
    issues,
    (obj, next) => {
      for (const key of PALETTE_KEYS) {
        const val = obj[key];
        if (val === undefined) continue;
        if (typeof val !== 'string' || !HEX_COLOR_RE.test(val)) {
          issues.push({
            path: `palette.${key}`,
            message: 'invalid hex color',
            expected: '#rgb or #rrggbb',
            received: val,
          });
        } else {
          next[key] = val;
        }
      }
    }
  );

  const nextRouting = validateSection(
    partial.routing,
    base.routing,
    'routing',
    'Partial<RoutingSpec>',
    ROUTING_KEYS,
    issues,
    (obj, next) => {
      readNumMap(
        obj,
        next as unknown as Record<Exclude<keyof RoutingSpec, 'lensMode'>, number>,
        ROUTING_NUM_RULES,
        'routing',
        issues
      );
      if (obj.lensMode !== undefined) {
        if (
          typeof obj.lensMode === 'string' &&
          (LENS_MODES as readonly string[]).includes(obj.lensMode)
        ) {
          next.lensMode = obj.lensMode as PointerLensMode;
        } else {
          issues.push({
            path: 'routing.lensMode',
            message: 'unsupported pointer lens mode',
            expected: LENS_MODES.join(' | '),
            received: obj.lensMode,
          });
        }
      }
      if (next.pixelMin >= next.pixelMax) {
        issues.push({
          path: 'routing.pixelMin',
          message: 'pixelMin must be strictly less than pixelMax',
          expected: `< ${next.pixelMax}`,
          received: next.pixelMin,
        });
      }
    }
  );

  const nextPixel = validateSection(
    partial.pixel,
    base.pixel,
    'pixel',
    'Partial<PixelSpec>',
    PIXEL_KEYS,
    issues,
    (obj, next) => {
      readNumMap(
        obj,
        next as unknown as Record<Exclude<keyof PixelSpec, 'ditherMatrix'>, number>,
        PIXEL_NUM_RULES,
        'pixel',
        issues
      );
      if (obj.ditherMatrix !== undefined) {
        if (obj.ditherMatrix === 2 || obj.ditherMatrix === 4) {
          next.ditherMatrix = obj.ditherMatrix;
        } else {
          issues.push({
            path: 'pixel.ditherMatrix',
            message: 'ditherMatrix must be 2 or 4',
            expected: '2 | 4',
            received: obj.ditherMatrix,
          });
        }
      }
    }
  );

  const nextAscii = validateSection(
    partial.ascii,
    base.ascii,
    'ascii',
    'Partial<AsciiSpec>',
    ASCII_KEYS,
    issues,
    (obj, next) => {
      readNumMap(
        obj,
        next as unknown as Record<Exclude<keyof AsciiSpec, 'fontFamily' | 'ramp'>, number>,
        ASCII_NUM_RULES,
        'ascii',
        issues
      );
      if (obj.fontFamily !== undefined) {
        if (typeof obj.fontFamily !== 'string' || obj.fontFamily.trim().length === 0) {
          issues.push({
            path: 'ascii.fontFamily',
            message: 'fontFamily must be a non-empty string',
            expected: 'non-empty CSS font-family string',
            received: obj.fontFamily,
          });
        } else {
          next.fontFamily = obj.fontFamily;
        }
      }
      if (obj.ramp !== undefined) {
        if (typeof obj.ramp !== 'string' || obj.ramp.length < 2 || obj.ramp.length > 32) {
          issues.push({
            path: 'ascii.ramp',
            message: 'ramp must be 2..32 printable ASCII characters',
            expected: 'string of length 2..32',
            received: obj.ramp,
          });
        } else {
          let badChar = false;
          for (let i = 0; i < obj.ramp.length; i++) {
            const code = obj.ramp.charCodeAt(i);
            if (code < 32 || code > 126) {
              badChar = true;
              break;
            }
          }
          if (badChar) {
            issues.push({
              path: 'ascii.ramp',
              message: 'ramp characters must be printable ASCII (32..126)',
              expected: 'printable ASCII string',
              received: obj.ramp,
            });
          } else {
            next.ramp = obj.ramp;
          }
        }
      }
    }
  );

  const nextCrt = validateSection(
    partial.crt,
    base.crt,
    'crt',
    'Partial<CrtSpec>',
    CRT_KEYS,
    issues,
    (obj, next) => readNumMap(obj, next, CRT_NUM_RULES, 'crt', issues)
  );

  const nextStyles: Record<string, Record<string, number>> = {};
  const defaultsMap = getDefaultStyleParamsMap();
  for (const [styleId, defMap] of Object.entries(defaultsMap)) {
    nextStyles[styleId] = { ...defMap, ...(base.styles?.[styleId] ?? {}) };
  }

  if (partial.styles !== undefined) {
    if (!isPlainObject(partial.styles)) {
      issues.push({
        path: 'styles',
        message: 'must be a plain object mapping style ids to parameter overrides',
        expected: 'Record<string, Record<string, number>>',
        received: partial.styles,
      });
    } else {
      for (const [styleId, rawParams] of Object.entries(partial.styles)) {
        const styleDef = getStyleById(styleId);
        if (!styleDef) {
          issues.push({
            path: `styles.${styleId}`,
            message: 'unknown style pass',
            expected: `one of [${REGISTERED_STYLE_IDS.join(', ')}]`,
            received: styleId,
          });
          continue;
        }
        if (rawParams === undefined) continue;
        if (!isPlainObject(rawParams)) {
          issues.push({
            path: `styles.${styleId}`,
            message: 'style parameters must be a plain object',
            expected: `Partial<Record<string, number>>`,
            received: rawParams,
          });
          continue;
        }
        const allowedParamKeys = styleDef.params.map((p) => p.key);
        checkAllowedKeys(rawParams, allowedParamKeys, `styles.${styleId}`, issues);
        const rules: Record<string, StyleNumRule> = {};
        for (const p of styleDef.params) {
          rules[p.key] = [p.min, p.max, Boolean(p.integer)];
        }
        const targetMap = {
          ...getDefaultStyleParams(styleDef),
          ...(nextStyles[styleId] ?? {}),
        };
        readNumMap(rawParams, targetMap, rules, `styles.${styleId}`, issues);
        nextStyles[styleId] = targetMap;
      }
    }
  }

  if (issues.length > 0) {
    throw new SpecValidationError(issues);
  }

  return {
    view: nextView,
    source: nextSource,
    flow: nextFlow,
    palette: nextPalette,
    routing: nextRouting,
    pixel: nextPixel,
    ascii: nextAscii,
    crt: nextCrt,
    styles: nextStyles,
  };
}

export function validatePinnedCells(cells: unknown): NormalizedPinnedCell[] {
  if (!Array.isArray(cells)) {
    fail('cells', 'setCells expects an array of PinnedCell entries', 'PinnedCell[]', cells);
  }
  const issues: ValidationIssue[] = [];
  const normalized: NormalizedPinnedCell[] = [];

  for (let i = 0; i < cells.length; i++) {
    const item = cells[i];
    const prefix = `cells[${i}]`;
    if (!isPlainObject(item)) {
      issues.push({
        path: prefix,
        message: 'cell entry must be a plain object',
        expected: '{ col, row, ch, color? }',
        received: item,
      });
      continue;
    }
    checkAllowedKeys(item, ['col', 'row', 'ch', 'color'], prefix, issues);
    if (!isFiniteNumber(item.col) || !Number.isInteger(item.col)) {
      issues.push({
        path: `${prefix}.col`,
        message: 'col must be a finite integer',
        expected: 'integer',
        received: item.col,
      });
    }
    if (!isFiniteNumber(item.row) || !Number.isInteger(item.row)) {
      issues.push({
        path: `${prefix}.row`,
        message: 'row must be a finite integer',
        expected: 'integer',
        received: item.row,
      });
    }
    if (typeof item.ch !== 'string' || item.ch.length === 0) {
      issues.push({
        path: `${prefix}.ch`,
        message: 'ch must be a non-empty string',
        expected: 'single printable character',
        received: item.ch,
      });
    }
    let rgba: [number, number, number, number] = [216, 255, 245, 255];
    if (item.color !== undefined) {
      try {
        rgba = parseCellColor(item.color as CellColorInput);
      } catch (err) {
        if (err instanceof SpecValidationError) {
          for (const sub of err.issues) {
            issues.push({ ...sub, path: `${prefix}.${sub.path}` });
          }
        } else {
          throw err;
        }
      }
    }
    if (issues.length === 0) {
      normalized.push({
        col: item.col as number,
        row: item.row as number,
        ch: (item.ch as string)[0],
        rgba,
      });
    }
  }

  if (issues.length > 0) {
    throw new SpecValidationError(issues);
  }
  return normalized;
}

export function parseShaderInfoLog(rawLog: string, source?: string): ShaderDiagnostic[] {
  const trimmed = rawLog.trim();
  if (!trimmed) return [];
  const sourceLines = source ? source.split(/\r?\n/) : [];
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const diagnostics: ShaderDiagnostic[] = [];

  for (const lineText of lines) {
    // WebGL / ANGLE format: ERROR: 0:14: 'foo' : undeclared identifier
    // or WARNING: 0:14: ... or 0(14) : error ...
    const match =
      lineText.match(/^(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.+)$/i) ??
      lineText.match(/^\d+\((\d+)\)\s*:\s*(.+)$/);
    if (match) {
      const lineNum = Number.parseInt(match[1], 10);
      const msg = match[2].trim();
      const sourceLine =
        lineNum >= 1 && lineNum <= sourceLines.length ? sourceLines[lineNum - 1] : undefined;
      diagnostics.push({
        line: Number.isFinite(lineNum) ? lineNum : null,
        message: msg,
        ...(sourceLine !== undefined ? { sourceLine } : {}),
      });
    } else {
      diagnostics.push({
        line: null,
        message: lineText.trim(),
      });
    }
  }
  return diagnostics;
}
