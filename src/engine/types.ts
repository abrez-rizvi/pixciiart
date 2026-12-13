export type ViewMode = 'amalgamation' | 'ascii' | 'pixel' | 'crt';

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

export const VIEW_MODES: readonly ViewMode[] = ['amalgamation', 'ascii', 'pixel', 'crt'];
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

export function parseHexColor(hex: string): [number, number, number] {
  if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex)) {
    throw new SpecValidationError([
      {
        path: 'color',
        message: 'invalid hex color string',
        expected: '#rgb or #rrggbb hex string',
        received: hex,
      },
    ]);
  }
  const raw = hex.slice(1);
  if (raw.length === 3) {
    const r = parseInt(raw[0] + raw[0], 16);
    const g = parseInt(raw[1] + raw[1], 16);
    const b = parseInt(raw[2] + raw[2], 16);
    return [r, g, b];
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
        throw new SpecValidationError([
          {
            path: `color[${i}]`,
            message: 'color channel must be a finite number',
            expected: 'finite number in [0, 1] or [0, 255]',
            received: color[i],
          },
        ]);
      }
    }
    const maxRgb = Math.max(color[0], color[1], color[2]);
    const useUnitScale = maxRgb <= 1 && color.every((c) => c >= 0 && c <= 1);
    const toByte = (v: number) => {
      const scaled = useUnitScale ? v * 255 : v;
      return Math.max(0, Math.min(255, Math.round(scaled)));
    };
    const r = toByte(color[0]);
    const g = toByte(color[1]);
    const b = toByte(color[2]);
    const a =
      color.length === 4
        ? color[3] <= 1 && color[3] >= 0
          ? Math.round(color[3] * 255)
          : Math.max(0, Math.min(255, Math.round(color[3])))
        : 255;
    return [r, g, b, a];
  }
  throw new SpecValidationError([
    {
      path: 'color',
      message: 'invalid cell color',
      expected: 'hex string or [r, g, b] / [r, g, b, a] tuple',
      received: color,
    },
  ]);
}

export function validateViewMode(view: unknown): ViewMode {
  if (typeof view === 'string' && (VIEW_MODES as readonly string[]).includes(view)) {
    return view as ViewMode;
  }
  throw new SpecValidationError([
    {
      path: 'view',
      message: 'unsupported view mode',
      expected: VIEW_MODES.join(' | '),
      received: view,
    },
  ]);
}

export function normalizeSourceInput(input: unknown): SourceInput {
  if (input === 'flowRibbons') {
    return { type: 'builtin', preset: 'flowRibbons' };
  }
  if (isMediaElement(input)) {
    return { type: 'media', element: input, flipY: true };
  }
  if (!isPlainObject(input)) {
    throw new SpecValidationError([
      {
        path: 'source',
        message: 'source must be a SourceInput object, "flowRibbons", or media element',
        expected: 'SourceInput | "flowRibbons" | HTMLCanvasElement | ImageBitmap | HTMLVideoElement',
        received: input,
      },
    ]);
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

  throw new SpecValidationError([
    {
      path: 'source.type',
      message: 'unsupported source type',
      expected: '"builtin" | "glsl" | "media"',
      received: type,
    },
  ]);
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  prefix: string,
  issues: ValidationIssue[]
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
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
  min: number,
  max: number,
  prefix: string,
  issues: ValidationIssue[],
  integer = false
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

function readHex(
  obj: Record<string, unknown>,
  key: string,
  fallback: string,
  prefix: string,
  issues: ValidationIssue[]
): string {
  const val = obj[key];
  if (val === undefined) return fallback;
  if (typeof val !== 'string' || !HEX_COLOR_RE.test(val)) {
    issues.push({
      path: `${prefix}.${key}`,
      message: 'invalid hex color',
      expected: '#rgb or #rrggbb',
      received: val,
    });
    return fallback;
  }
  return val;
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
  return {
    type: 'media',
    element: source.element,
    flipY: source.flipY,
  };
}

export function cloneSceneSpec(spec: SceneSpec): SceneSpec {
  return {
    view: spec.view,
    source: cloneSource(spec.source),
    flow: { ...spec.flow },
    palette: { ...spec.palette },
    routing: { ...spec.routing },
    pixel: { ...spec.pixel },
    ascii: { ...spec.ascii },
    crt: { ...spec.crt },
  };
}

export function mergeAndValidateSpec(base: SceneSpec, partial?: unknown): SceneSpec {
  if (partial === undefined) {
    return cloneSceneSpec(base);
  }
  if (!isPlainObject(partial)) {
    throw new SpecValidationError([
      {
        path: 'spec',
        message: 'scene specification must be a plain object',
        expected: 'PartialSceneSpec object',
        received: partial,
      },
    ]);
  }

  const issues: ValidationIssue[] = [];
  checkAllowedKeys(
    partial,
    ['view', 'source', 'flow', 'palette', 'routing', 'pixel', 'ascii', 'crt'],
    'spec',
    issues
  );

  let nextView = base.view;
  if (partial.view !== undefined) {
    try {
      nextView = validateViewMode(partial.view);
    } catch (err) {
      if (err instanceof SpecValidationError) issues.push(...err.issues);
    }
  }

  let nextSource = cloneSource(base.source);
  if (partial.source !== undefined) {
    try {
      nextSource = normalizeSourceInput(partial.source);
    } catch (err) {
      if (err instanceof SpecValidationError) issues.push(...err.issues);
    }
  }

  // Flow
  const nextFlow: FlowSpec = { ...base.flow };
  if (partial.flow !== undefined) {
    if (!isPlainObject(partial.flow)) {
      issues.push({
        path: 'flow',
        message: 'must be a plain object',
        expected: 'Partial<FlowSpec>',
        received: partial.flow,
      });
    } else {
      checkAllowedKeys(
        partial.flow,
        ['speed', 'turbulence', 'ribbonCount', 'sparkDensity', 'pointerStrength'],
        'flow',
        issues
      );
      nextFlow.speed = readNum(partial.flow, 'speed', base.flow.speed, 0, 5, 'flow', issues);
      nextFlow.turbulence = readNum(
        partial.flow,
        'turbulence',
        base.flow.turbulence,
        0,
        3,
        'flow',
        issues
      );
      nextFlow.ribbonCount = readNum(
        partial.flow,
        'ribbonCount',
        base.flow.ribbonCount,
        1,
        12,
        'flow',
        issues,
        true
      );
      nextFlow.sparkDensity = readNum(
        partial.flow,
        'sparkDensity',
        base.flow.sparkDensity,
        0,
        3,
        'flow',
        issues
      );
      nextFlow.pointerStrength = readNum(
        partial.flow,
        'pointerStrength',
        base.flow.pointerStrength,
        0,
        3,
        'flow',
        issues
      );
    }
  }

  // Palette
  const nextPalette: PaletteSpec = { ...base.palette };
  if (partial.palette !== undefined) {
    if (!isPlainObject(partial.palette)) {
      issues.push({
        path: 'palette',
        message: 'must be a plain object',
        expected: 'Partial<PaletteSpec>',
        received: partial.palette,
      });
    } else {
      checkAllowedKeys(
        partial.palette,
        ['background', 'cyan', 'mint', 'cobalt', 'violet', 'core', 'asciiLow', 'asciiHigh'],
        'palette',
        issues
      );
      nextPalette.background = readHex(
        partial.palette,
        'background',
        base.palette.background,
        'palette',
        issues
      );
      nextPalette.cyan = readHex(partial.palette, 'cyan', base.palette.cyan, 'palette', issues);
      nextPalette.mint = readHex(partial.palette, 'mint', base.palette.mint, 'palette', issues);
      nextPalette.cobalt = readHex(
        partial.palette,
        'cobalt',
        base.palette.cobalt,
        'palette',
        issues
      );
      nextPalette.violet = readHex(
        partial.palette,
        'violet',
        base.palette.violet,
        'palette',
        issues
      );
      nextPalette.core = readHex(partial.palette, 'core', base.palette.core, 'palette', issues);
      nextPalette.asciiLow = readHex(
        partial.palette,
        'asciiLow',
        base.palette.asciiLow,
        'palette',
        issues
      );
      nextPalette.asciiHigh = readHex(
        partial.palette,
        'asciiHigh',
        base.palette.asciiHigh,
        'palette',
        issues
      );
    }
  }

  // Routing
  const nextRouting: RoutingSpec = { ...base.routing };
  if (partial.routing !== undefined) {
    if (!isPlainObject(partial.routing)) {
      issues.push({
        path: 'routing',
        message: 'must be a plain object',
        expected: 'Partial<RoutingSpec>',
        received: partial.routing,
      });
    } else {
      checkAllowedKeys(
        partial.routing,
        [
          'asciiMin',
          'pixelMin',
          'pixelMax',
          'crtMin',
          'asciiStrength',
          'pixelStrength',
          'crtStrength',
          'lensMode',
          'lensRadius',
        ],
        'routing',
        issues
      );
      nextRouting.asciiMin = readNum(
        partial.routing,
        'asciiMin',
        base.routing.asciiMin,
        0,
        0.9,
        'routing',
        issues
      );
      nextRouting.pixelMin = readNum(
        partial.routing,
        'pixelMin',
        base.routing.pixelMin,
        0,
        0.95,
        'routing',
        issues
      );
      nextRouting.pixelMax = readNum(
        partial.routing,
        'pixelMax',
        base.routing.pixelMax,
        0.05,
        1.5,
        'routing',
        issues
      );
      nextRouting.crtMin = readNum(
        partial.routing,
        'crtMin',
        base.routing.crtMin,
        0.1,
        1.5,
        'routing',
        issues
      );
      nextRouting.asciiStrength = readNum(
        partial.routing,
        'asciiStrength',
        base.routing.asciiStrength,
        0,
        2.5,
        'routing',
        issues
      );
      nextRouting.pixelStrength = readNum(
        partial.routing,
        'pixelStrength',
        base.routing.pixelStrength,
        0,
        2.5,
        'routing',
        issues
      );
      nextRouting.crtStrength = readNum(
        partial.routing,
        'crtStrength',
        base.routing.crtStrength,
        0,
        2.5,
        'routing',
        issues
      );
      if (partial.routing.lensMode !== undefined) {
        if (
          typeof partial.routing.lensMode === 'string' &&
          (LENS_MODES as readonly string[]).includes(partial.routing.lensMode)
        ) {
          nextRouting.lensMode = partial.routing.lensMode as PointerLensMode;
        } else {
          issues.push({
            path: 'routing.lensMode',
            message: 'unsupported pointer lens mode',
            expected: LENS_MODES.join(' | '),
            received: partial.routing.lensMode,
          });
        }
      }
      nextRouting.lensRadius = readNum(
        partial.routing,
        'lensRadius',
        base.routing.lensRadius,
        0.02,
        0.6,
        'routing',
        issues
      );
      if (nextRouting.pixelMin >= nextRouting.pixelMax) {
        issues.push({
          path: 'routing.pixelMin',
          message: 'pixelMin must be strictly less than pixelMax',
          expected: `< ${nextRouting.pixelMax}`,
          received: nextRouting.pixelMin,
        });
      }
    }
  }

  // Pixel
  const nextPixel: PixelSpec = { ...base.pixel };
  if (partial.pixel !== undefined) {
    if (!isPlainObject(partial.pixel)) {
      issues.push({
        path: 'pixel',
        message: 'must be a plain object',
        expected: 'Partial<PixelSpec>',
        received: partial.pixel,
      });
    } else {
      checkAllowedKeys(
        partial.pixel,
        ['pixelSize', 'ditherStrength', 'ditherMatrix', 'colorSteps', 'sparkIntensity'],
        'pixel',
        issues
      );
      nextPixel.pixelSize = readNum(
        partial.pixel,
        'pixelSize',
        base.pixel.pixelSize,
        2,
        32,
        'pixel',
        issues
      );
      nextPixel.ditherStrength = readNum(
        partial.pixel,
        'ditherStrength',
        base.pixel.ditherStrength,
        0,
        1.5,
        'pixel',
        issues
      );
      if (partial.pixel.ditherMatrix !== undefined) {
        if (partial.pixel.ditherMatrix === 2 || partial.pixel.ditherMatrix === 4) {
          nextPixel.ditherMatrix = partial.pixel.ditherMatrix;
        } else {
          issues.push({
            path: 'pixel.ditherMatrix',
            message: 'ditherMatrix must be 2 or 4',
            expected: '2 | 4',
            received: partial.pixel.ditherMatrix,
          });
        }
      }
      nextPixel.colorSteps = readNum(
        partial.pixel,
        'colorSteps',
        base.pixel.colorSteps,
        2,
        16,
        'pixel',
        issues,
        true
      );
      nextPixel.sparkIntensity = readNum(
        partial.pixel,
        'sparkIntensity',
        base.pixel.sparkIntensity,
        0,
        2.5,
        'pixel',
        issues
      );
    }
  }

  // Ascii
  const nextAscii: AsciiSpec = { ...base.ascii };
  if (partial.ascii !== undefined) {
    if (!isPlainObject(partial.ascii)) {
      issues.push({
        path: 'ascii',
        message: 'must be a plain object',
        expected: 'Partial<AsciiSpec>',
        received: partial.ascii,
      });
    } else {
      checkAllowedKeys(
        partial.ascii,
        [
          'cellHeight',
          'fontFamily',
          'ramp',
          'edgeThreshold',
          'flickerRate',
          'flickerAmount',
          'dustAmount',
          'colorMix',
        ],
        'ascii',
        issues
      );
      nextAscii.cellHeight = readNum(
        partial.ascii,
        'cellHeight',
        base.ascii.cellHeight,
        6,
        36,
        'ascii',
        issues
      );
      if (partial.ascii.fontFamily !== undefined) {
        if (
          typeof partial.ascii.fontFamily !== 'string' ||
          partial.ascii.fontFamily.trim().length === 0
        ) {
          issues.push({
            path: 'ascii.fontFamily',
            message: 'fontFamily must be a non-empty string',
            expected: 'non-empty CSS font-family string',
            received: partial.ascii.fontFamily,
          });
        } else {
          nextAscii.fontFamily = partial.ascii.fontFamily;
        }
      }
      if (partial.ascii.ramp !== undefined) {
        if (
          typeof partial.ascii.ramp !== 'string' ||
          partial.ascii.ramp.length < 2 ||
          partial.ascii.ramp.length > 32
        ) {
          issues.push({
            path: 'ascii.ramp',
            message: 'ramp must be 2..32 printable ASCII characters',
            expected: 'string of length 2..32',
            received: partial.ascii.ramp,
          });
        } else {
          let badChar = false;
          for (let i = 0; i < partial.ascii.ramp.length; i++) {
            const code = partial.ascii.ramp.charCodeAt(i);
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
              received: partial.ascii.ramp,
            });
          } else {
            nextAscii.ramp = partial.ascii.ramp;
          }
        }
      }
      nextAscii.edgeThreshold = readNum(
        partial.ascii,
        'edgeThreshold',
        base.ascii.edgeThreshold,
        0.02,
        1,
        'ascii',
        issues
      );
      nextAscii.flickerRate = readNum(
        partial.ascii,
        'flickerRate',
        base.ascii.flickerRate,
        0,
        30,
        'ascii',
        issues
      );
      nextAscii.flickerAmount = readNum(
        partial.ascii,
        'flickerAmount',
        base.ascii.flickerAmount,
        0,
        1,
        'ascii',
        issues
      );
      nextAscii.dustAmount = readNum(
        partial.ascii,
        'dustAmount',
        base.ascii.dustAmount,
        0,
        1.5,
        'ascii',
        issues
      );
      nextAscii.colorMix = readNum(
        partial.ascii,
        'colorMix',
        base.ascii.colorMix,
        0,
        1,
        'ascii',
        issues
      );
    }
  }

  // CRT
  const nextCrt: CrtSpec = { ...base.crt };
  if (partial.crt !== undefined) {
    if (!isPlainObject(partial.crt)) {
      issues.push({
        path: 'crt',
        message: 'must be a plain object',
        expected: 'Partial<CrtSpec>',
        received: partial.crt,
      });
    } else {
      checkAllowedKeys(
        partial.crt,
        [
          'bloomStrength',
          'bloomThreshold',
          'scanlines',
          'phosphorMask',
          'chromaticAberration',
          'curvature',
          'vignette',
          'bezel',
          'phosphorFloor',
        ],
        'crt',
        issues
      );
      nextCrt.bloomStrength = readNum(
        partial.crt,
        'bloomStrength',
        base.crt.bloomStrength,
        0,
        2.5,
        'crt',
        issues
      );
      nextCrt.bloomThreshold = readNum(
        partial.crt,
        'bloomThreshold',
        base.crt.bloomThreshold,
        0.05,
        1.5,
        'crt',
        issues
      );
      nextCrt.scanlines = readNum(
        partial.crt,
        'scanlines',
        base.crt.scanlines,
        0,
        1.5,
        'crt',
        issues
      );
      nextCrt.phosphorMask = readNum(
        partial.crt,
        'phosphorMask',
        base.crt.phosphorMask,
        0,
        1,
        'crt',
        issues
      );
      nextCrt.chromaticAberration = readNum(
        partial.crt,
        'chromaticAberration',
        base.crt.chromaticAberration,
        0,
        2,
        'crt',
        issues
      );
      nextCrt.curvature = readNum(
        partial.crt,
        'curvature',
        base.crt.curvature,
        0,
        0.35,
        'crt',
        issues
      );
      nextCrt.vignette = readNum(
        partial.crt,
        'vignette',
        base.crt.vignette,
        0,
        1.5,
        'crt',
        issues
      );
      nextCrt.bezel = readNum(partial.crt, 'bezel', base.crt.bezel, 0, 1.5, 'crt', issues);
      nextCrt.phosphorFloor = readNum(
        partial.crt,
        'phosphorFloor',
        base.crt.phosphorFloor,
        0,
        0.25,
        'crt',
        issues
      );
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
  };
}

export function validatePinnedCells(cells: unknown): NormalizedPinnedCell[] {
  if (!Array.isArray(cells)) {
    throw new SpecValidationError([
      {
        path: 'cells',
        message: 'setCells expects an array of PinnedCell entries',
        expected: 'PinnedCell[]',
        received: cells,
      },
    ]);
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
