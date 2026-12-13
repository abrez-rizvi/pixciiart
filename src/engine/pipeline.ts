import fullscreenVertSrc from './shaders/fullscreen.vert.glsl?raw';
import flowRibbonsFragSrc from './shaders/flowRibbons.frag.glsl?raw';
import textureSourceFragSrc from './shaders/textureSource.frag.glsl?raw';
import pixelDitherFragSrc from './shaders/pixelDither.frag.glsl?raw';
import asciiMapFragSrc from './shaders/asciiMap.frag.glsl?raw';
import amalgamationMixFragSrc from './shaders/amalgamationMix.frag.glsl?raw';
import bloomExtractFragSrc from './shaders/bloomExtract.frag.glsl?raw';
import bloomBlurFragSrc from './shaders/bloomBlur.frag.glsl?raw';
import copyFragSrc from './shaders/copy.frag.glsl?raw';
import crtCompositeFragSrc from './shaders/crtComposite.frag.glsl?raw';
import { getStyleById, quantizeStyleTime } from '../styles/definitions';
import { getStyleFragmentShader } from '../styles/shaders';
import type { StyleDefinition } from '../styles/types';
import { rgbaBufferToAsciiText } from './ascii-export';

import {
  GridMetrics,
  MAX_RAMP_LEN,
  cellToScreenCoords,
  charToAtlasIndex,
  computeGridMetrics,
  createFontAtlasCanvas,
  encodeRampIndices,
  screenToCellCoords,
} from './font-atlas';
import {
  CoreViewMode,
  EngineMetrics,
  MediaElementSource,
  NormalizedPinnedCell,
  PaletteSpec,
  SceneSpec,
  ShaderCompileError,
  WebGLInitError,
  hexToRgbFloat,
  parseShaderInfoLog,
} from './types';

interface FramebufferTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

interface PipelineFbos {
  source: FramebufferTarget;
  pixel: FramebufferTarget;
  ascii: FramebufferTarget;
  preCrt: FramebufferTarget;
  bloomHalfA: FramebufferTarget;
  bloomHalfB: FramebufferTarget;
  bloomQuarterA: FramebufferTarget;
  bloomQuarterB: FramebufferTarget;
}

type PaletteRgb = Record<keyof PaletteSpec, [number, number, number]>;

interface CompiledProgram {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation>;
  uniformTypes: Map<string, number>;
}

interface RippleState {
  u: number;
  v: number;
  age: number;
  strength: number;
}

export interface BeforeRenderInfo {
  time: number;
  dt: number;
  width: number;
  height: number;
  pointer: readonly [number, number, number, number];
}

export interface ExternalRipple {
  u: number;
  v: number;
  age: number;
  strength: number;
}

export interface ExternalPointerState {
  u: number;
  v: number;
  active: boolean;
  down: boolean;
  velU: number;
  velV: number;
  ripples: readonly ExternalRipple[];
}

export interface PipelineOptions {
  fixedSize?: { width: number; height: number; dpr?: number };
  preserveDrawingBuffer?: boolean;
  initialTime?: number;
  releaseContextOnDestroy?: boolean;
  attachPointerListeners?: boolean;
  onBeforeRender?: (info: BeforeRenderInfo) => void;
}

const VIEW_TO_INT: Record<CoreViewMode, number> = {
  amalgamation: 0,
  ascii: 1,
  pixel: 2,
  crt: 3,
};

const LENS_TO_INT: Record<SceneSpec['routing']['lensMode'], number> = {
  off: 0,
  crt: 1,
  pixel: 2,
  ascii: 3,
};

export class AmalgamationPipeline {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;
  private readonly useFloatColor: boolean;
  private readonly maxTextureSize: number;

  private readonly vertShader: WebGLShader;
  private readonly flowProgram: CompiledProgram;
  private readonly textureSourceProgram: CompiledProgram;
  private readonly pixelProgram: CompiledProgram;
  private readonly asciiProgram: CompiledProgram;
  private readonly mixProgram: CompiledProgram;
  private readonly bloomExtractProgram: CompiledProgram;
  private readonly bloomBlurProgram: CompiledProgram;
  private readonly copyProgram: CompiledProgram;
  private readonly crtProgram: CompiledProgram;
  private fixedSize?: { width: number; height: number; dpr?: number };
  private readonly releaseContextOnDestroy: boolean;
  private onBeforeRender?: (info: BeforeRenderInfo) => void;
  private customGlslProgram: CompiledProgram | null = null;
  private customGlslSource = '';

  private fbos: PipelineFbos | null = null;
  private readonly fboCache = new Map<string, PipelineFbos>();
  private readonly customGlslCache = new Map<string, CompiledProgram>();
  private readonly styleProgramCache = new Map<string, CompiledProgram>();
  private readonly fontAtlasCache = new Map<string, { tex: WebGLTexture; glyphAspect: number }>();

  private fontAtlasTex: WebGLTexture | null = null;
  private mediaTex: WebGLTexture;
  private pinnedCharTex: WebGLTexture;
  private pinnedColorTex: WebGLTexture;

  private glyphAspect = 0.6;
  private atlasFontFamily = '';
  private atlasCellHeight = 0;
  private atlasDpr = 0;

  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private gridMetrics: GridMetrics;

  private spec: SceneSpec;
  private paletteRgb!: PaletteRgb;
  private pinnedCells: NormalizedPinnedCell[] = [];
  private pinnedDirty = true;
  private pinnedTexCols = 0;
  private pinnedTexRows = 0;
  private pinnedCharBuf: Uint8Array | null = null;
  private pinnedColorBuf: Uint8Array | null = null;

  private rampIndices = new Int32Array(MAX_RAMP_LEN);
  private rampLen = 0;

  private simTime = 0;
  private pointerU = 0.5;
  private pointerV = 0.5;
  private pointerActive = false;
  private pointerDown = false;
  private pointerVelU = 0;
  private pointerVelV = 0;
  private lastPointerMoveDist = 0;
  private ripples: RippleState[] = [
    { u: 0, v: 0, age: 0, strength: 0 },
    { u: 0, v: 0, age: 0, strength: 0 },
    { u: 0, v: 0, age: 0, strength: 0 },
    { u: 0, v: 0, age: 0, strength: 0 },
  ];
  private readonly rippleBuf = new Float32Array(16);
  private nextRippleIdx = 0;

  private fpsSmoothed = 60;
  private frameMsSmoothed = 16.67;
  private destroyed = false;

  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;
  private readonly onPointerLeaveBound: () => void;

  constructor(canvas: HTMLCanvasElement, initialSpec: SceneSpec, options?: PipelineOptions) {
    this.canvas = canvas;
    this.spec = initialSpec;
    this.fixedSize = options?.fixedSize;
    this.releaseContextOnDestroy = Boolean(options?.releaseContextOnDestroy);
    this.onBeforeRender = options?.onBeforeRender;
    if (options?.initialTime !== undefined && Number.isFinite(options.initialTime)) {
      this.simTime = Math.max(0, options.initialTime);
    }

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: Boolean(options?.preserveDrawingBuffer),
    });
    if (!gl) {
      throw new WebGLInitError('WebGL2 context is unavailable in this browser/environment');
    }
    this.gl = gl;

    const vao = gl.createVertexArray();
    if (!vao) {
      throw new WebGLInitError('Failed to allocate WebGL2 VertexArrayObject');
    }
    this.vao = vao;

    const extColorFloat = gl.getExtension('EXT_color_buffer_float');
    const extFloatLinear = gl.getExtension('OES_texture_float_linear');
    this.useFloatColor = Boolean(extColorFloat && extFloatLinear);
    const glMaxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
    this.maxTextureSize = Math.max(1024, Math.min(4096, glMaxTex));

    // Compile shared fullscreen vertex shader, validate custom GLSL early, then compile built-in passes
    this.vertShader = this.compileShader(gl.VERTEX_SHADER, fullscreenVertSrc, 'fullscreen.vert');
    try {
      this.syncSourceProgram(this.spec);
    } catch (err) {
      gl.deleteShader(this.vertShader);
      gl.deleteVertexArray(this.vao);
      if (this.releaseContextOnDestroy) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      throw err;
    }
    this.flowProgram = this.linkFragmentProgram(flowRibbonsFragSrc, 'flowRibbons.frag');
    this.textureSourceProgram = this.linkFragmentProgram(
      textureSourceFragSrc,
      'textureSource.frag'
    );
    this.pixelProgram = this.linkFragmentProgram(pixelDitherFragSrc, 'pixelDither.frag');
    this.asciiProgram = this.linkFragmentProgram(asciiMapFragSrc, 'asciiMap.frag');
    this.mixProgram = this.linkFragmentProgram(amalgamationMixFragSrc, 'amalgamationMix.frag');
    this.bloomExtractProgram = this.linkFragmentProgram(bloomExtractFragSrc, 'bloomExtract.frag');
    this.bloomBlurProgram = this.linkFragmentProgram(bloomBlurFragSrc, 'bloomBlur.frag');
    this.copyProgram = this.linkFragmentProgram(copyFragSrc, 'copy.frag');
    this.crtProgram = this.linkFragmentProgram(crtCompositeFragSrc, 'crtComposite.frag');

    this.mediaTex = this.createTexture(gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.pinnedCharTex = this.createTexture(gl.NEAREST, gl.CLAMP_TO_EDGE);
    this.pinnedColorTex = this.createTexture(gl.NEAREST, gl.CLAMP_TO_EDGE);

    // Initialize default 1x1 media texture
    gl.bindTexture(gl.TEXTURE_2D, this.mediaTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255])
    );

    this.gridMetrics = computeGridMetrics(640, 360, 1, this.spec.ascii.cellHeight, this.glyphAspect);
    this.syncPaletteRgb();
    this.syncAsciiRamp();
    this.resizeIfNeeded();

    // Pointer listeners
    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerUpBound = () => {
      this.pointerDown = false;
    };
    this.onPointerLeaveBound = () => {
      this.pointerActive = false;
      this.pointerDown = false;
    };

    if (options?.attachPointerListeners !== false) {
      canvas.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
      canvas.addEventListener('pointerdown', this.onPointerDownBound, { passive: true });
      window.addEventListener('pointerup', this.onPointerUpBound, { passive: true });
      canvas.addEventListener('pointerleave', this.onPointerLeaveBound, { passive: true });
    }
  }

  private compileShader(type: number, source: string, name: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) {
      throw new WebGLInitError(`Failed to create WebGLShader for "${name}"`);
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const rawLog = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
      gl.deleteShader(shader);
      throw new ShaderCompileError({
        stage: type === gl.VERTEX_SHADER ? 'vertex' : 'fragment',
        shaderName: name,
        rawLog,
        diagnostics: parseShaderInfoLog(rawLog, source),
      });
    }
    return shader;
  }

  private linkFragmentProgram(fragSource: string, name: string): CompiledProgram {
    const gl = this.gl;
    const fragShader = this.compileShader(gl.FRAGMENT_SHADER, fragSource, name);
    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(fragShader);
      throw new WebGLInitError(`Failed to create WebGLProgram for "${name}"`);
    }
    gl.attachShader(program, this.vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);
    gl.deleteShader(fragShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const rawLog = gl.getProgramInfoLog(program) ?? 'Unknown program link error';
      gl.deleteProgram(program);
      throw new ShaderCompileError({
        stage: 'link',
        shaderName: name,
        rawLog,
        diagnostics: parseShaderInfoLog(rawLog, fragSource),
      });
    }

    const uniforms = new Map<string, WebGLUniformLocation>();
    const uniformTypes = new Map<string, number>();
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      // Strip trailing [0] on array uniforms if present
      const cleanName = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(program, cleanName);
      if (loc) {
        uniforms.set(cleanName, loc);
        uniformTypes.set(cleanName, info.type);
      }
    }

    return { program, uniforms, uniformTypes };
  }

  private createTexture(filter: number, wrap: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) {
      throw new WebGLInitError('Failed to create WebGLTexture');
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return tex;
  }

  private createFramebuffer(
    width: number,
    height: number,
    floatPreferred: boolean,
    filter: number
  ): FramebufferTarget {
    const gl = this.gl;
    const w = Math.max(1, width);
    const h = Math.max(1, height);

    const attempt = (useFloat: boolean): FramebufferTarget | null => {
      const tex = this.createTexture(filter, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      if (!fbo) {
        gl.deleteTexture(tex);
        throw new WebGLInitError('Failed to allocate WebGLFramebuffer');
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (useFloat) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return null;
      }
      return { fbo, tex, width: w, height: h };
    };

    if (floatPreferred && this.useFloatColor) {
      const res = attempt(true);
      if (res) return res;
    }
    const fallback = attempt(false);
    if (!fallback) {
      throw new WebGLInitError('Failed to initialize RGBA8 WebGLFramebuffer');
    }
    return fallback;
  }

  private destroyFramebuffer(target: FramebufferTarget | null): null {
    if (target) {
      this.gl.deleteFramebuffer(target.fbo);
      this.gl.deleteTexture(target.tex);
    }
    return null;
  }

  private destroyFboSet(targetSet: PipelineFbos): void {
    for (const target of Object.values(targetSet)) {
      this.destroyFramebuffer(target);
    }
  }

  private destroyFbos(): void {
    for (const targetSet of this.fboCache.values()) {
      this.destroyFboSet(targetSet);
    }
    this.fboCache.clear();
    this.fbos = null;
  }

  private syncPaletteRgb(): void {
    const pal = this.spec.palette;
    this.paletteRgb = {
      background: hexToRgbFloat(pal.background),
      cyan: hexToRgbFloat(pal.cyan),
      mint: hexToRgbFloat(pal.mint),
      cobalt: hexToRgbFloat(pal.cobalt),
      violet: hexToRgbFloat(pal.violet),
      core: hexToRgbFloat(pal.core),
      asciiLow: hexToRgbFloat(pal.asciiLow),
      asciiHigh: hexToRgbFloat(pal.asciiHigh),
    };
  }

  private rebuildFontAtlasIfNeeded(): void {
    const { fontFamily, cellHeight } = this.spec.ascii;
    if (
      this.fontAtlasTex &&
      this.atlasFontFamily === fontFamily &&
      this.atlasCellHeight === cellHeight &&
      Math.abs(this.atlasDpr - this.dpr) < 0.05
    ) {
      return;
    }

    const key = `${fontFamily}|${cellHeight}|${this.dpr.toFixed(2)}`;
    const cached = this.fontAtlasCache.get(key);
    if (cached) {
      this.fontAtlasCache.delete(key);
      this.fontAtlasCache.set(key, cached);
      this.fontAtlasTex = cached.tex;
      this.glyphAspect = cached.glyphAspect;
      this.atlasFontFamily = fontFamily;
      this.atlasCellHeight = cellHeight;
      this.atlasDpr = this.dpr;
      return;
    }

    const atlas = createFontAtlasCanvas(fontFamily, cellHeight, this.dpr);
    this.glyphAspect = atlas.glyphAspect;
    this.atlasFontFamily = fontFamily;
    this.atlasCellHeight = cellHeight;
    this.atlasDpr = this.dpr;

    const gl = this.gl;
    const tex = this.createTexture(gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.fontAtlasCache.set(key, { tex, glyphAspect: atlas.glyphAspect });
    this.fontAtlasTex = tex;

    if (this.fontAtlasCache.size > 16) {
      const oldestKey = this.fontAtlasCache.keys().next().value as string | undefined;
      if (oldestKey !== undefined && oldestKey !== key) {
        const oldest = this.fontAtlasCache.get(oldestKey);
        this.fontAtlasCache.delete(oldestKey);
        if (oldest) gl.deleteTexture(oldest.tex);
      }
    }
  }

  private syncAsciiRamp(): void {
    this.rampIndices = encodeRampIndices(this.spec.ascii.ramp);
    this.rampLen = Math.min(MAX_RAMP_LEN, this.spec.ascii.ramp.length);
  }

  private syncSourceProgram(nextSpec: SceneSpec): void {
    if (nextSpec.source.type !== 'glsl') {
      return;
    }
    const srcCode = nextSpec.source.fragmentShader;
    if (this.customGlslProgram && this.customGlslSource === srcCode) {
      return;
    }
    const cached = this.customGlslCache.get(srcCode);
    if (cached) {
      this.customGlslCache.delete(srcCode);
      this.customGlslCache.set(srcCode, cached);
      this.customGlslProgram = cached;
      this.customGlslSource = srcCode;
      return;
    }

    const nextProg = this.linkFragmentProgram(srcCode, 'customSource.frag');
    this.customGlslCache.set(srcCode, nextProg);
    this.customGlslProgram = nextProg;
    this.customGlslSource = srcCode;

    if (this.customGlslCache.size > 24) {
      const oldestKey = this.customGlslCache.keys().next().value as string | undefined;
      if (oldestKey !== undefined && oldestKey !== srcCode) {
        const oldest = this.customGlslCache.get(oldestKey);
        this.customGlslCache.delete(oldestKey);
        if (oldest) this.gl.deleteProgram(oldest.program);
      }
    }
  }

  setFixedSize(width: number, height: number, dpr = 1): void {
    this.assertAlive();
    this.fixedSize = { width, height, dpr };
  }

  setBeforeRender(fn?: (info: BeforeRenderInfo) => void): void {
    this.assertAlive();
    this.onBeforeRender = fn;
  }

  setPointerState(state: ExternalPointerState): void {
    this.assertAlive();
    this.pointerU = state.u;
    this.pointerV = state.v;
    this.pointerActive = state.active;
    this.pointerDown = state.down;
    this.pointerVelU = state.velU;
    this.pointerVelV = state.velV;
    for (let i = 0; i < this.ripples.length; i++) {
      const src = state.ripples[i];
      const dst = this.ripples[i];
      if (src) {
        dst.u = src.u;
        dst.v = src.v;
        dst.age = src.age;
        dst.strength = src.strength;
      } else {
        dst.strength = 0;
      }
    }
  }

  renderAt(simTime: number, dtSeconds: number, frameDurationMs?: number): void {
    this.assertAlive();
    const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtSeconds) ? dtSeconds : 0));
    this.simTime = Math.max(0, Number.isFinite(simTime) ? simTime : 0);

    const sampleMs =
      frameDurationMs !== undefined && frameDurationMs > 0
        ? frameDurationMs
        : dt > 0
          ? dt * 1000
          : 0;
    if (sampleMs > 0) {
      this.frameMsSmoothed = this.frameMsSmoothed * 0.9 + sampleMs * 0.1;
      this.fpsSmoothed = 1000 / Math.max(0.5, this.frameMsSmoothed);
    }

    this.resizeIfNeeded();
    const effectiveTime = this.getEffectiveTime();
    this.onBeforeRender?.({
      time: effectiveTime,
      dt,
      width: this.gridMetrics.canvasW,
      height: this.gridMetrics.canvasH,
      pointer: [
        this.pointerU,
        this.pointerV,
        this.pointerActive ? 1 : 0,
        this.pointerDown ? 1 : 0,
      ],
    });
    this.syncPinnedCellTextures();
    this.renderPasses();
  }

  getCacheStats(): { fboSets: number; glslPrograms: number; fontAtlases: number } {
    return {
      fboSets: this.fboCache.size,
      glslPrograms: this.customGlslCache.size,
      fontAtlases: this.fontAtlasCache.size,
    };
  }

  updateSpec(nextSpec: SceneSpec): void {
    this.assertAlive();
    // Compile custom GLSL BEFORE mutating active state so failures remain atomic
    this.syncSourceProgram(nextSpec);

    const prevCellH = this.spec.ascii.cellHeight;
    const prevFont = this.spec.ascii.fontFamily;
    const prevRamp = this.spec.ascii.ramp;

    this.spec = nextSpec;
    this.syncPaletteRgb();
    if (nextSpec.ascii.ramp !== prevRamp) {
      this.syncAsciiRamp();
    }
    if (nextSpec.ascii.cellHeight !== prevCellH || nextSpec.ascii.fontFamily !== prevFont) {
      this.rebuildFontAtlasIfNeeded();
      this.updateGridMetrics();
      this.pinnedDirty = true;
    }
  }

  setPinnedCells(cells: NormalizedPinnedCell[]): void {
    this.assertAlive();
    if (cells.length === 0 && this.pinnedCells.length === 0) {
      return;
    }
    this.pinnedCells = cells;
    this.pinnedDirty = true;
  }

  resizeIfNeeded(): boolean {
    let cssW: number;
    let cssH: number;
    let dpr: number;
    if (this.fixedSize) {
      cssW = Math.max(1, Math.round(this.fixedSize.width));
      cssH = Math.max(1, Math.round(this.fixedSize.height));
      dpr = Math.max(0.5, this.fixedSize.dpr ?? 1);
    } else {
      const layoutW = this.canvas.clientWidth;
      const layoutH = this.canvas.clientHeight;
      const rect = layoutW > 0 && layoutH > 0 ? null : this.canvas.getBoundingClientRect();
      cssW = Math.max(1, Math.round(layoutW || rect?.width || 640));
      cssH = Math.max(1, Math.round(layoutH || rect?.height || 360));
      dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    }
    const maxDim = Math.max(cssW, cssH) * dpr;
    if (maxDim > this.maxTextureSize) {
      dpr = Math.max(0.5, this.maxTextureSize / Math.max(cssW, cssH));
    }

    const prevW = this.canvas.width;
    const prevH = this.canvas.height;

    const nextMetrics = computeGridMetrics(
      cssW,
      cssH,
      dpr,
      this.spec.ascii.cellHeight,
      this.glyphAspect
    );

    const sizeChanged =
      prevW !== nextMetrics.canvasW ||
      prevH !== nextMetrics.canvasH ||
      cssW !== this.cssWidth ||
      cssH !== this.cssHeight ||
      Math.abs(dpr - this.dpr) > 0.01;

    if (!sizeChanged && this.fbos) {
      return false;
    }

    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.dpr = dpr;

    this.rebuildFontAtlasIfNeeded();
    this.updateGridMetrics();
    this.canvas.width = this.gridMetrics.canvasW;
    this.canvas.height = this.gridMetrics.canvasH;

    this.reallocateFbos(this.gridMetrics.canvasW, this.gridMetrics.canvasH);
    this.pinnedDirty = true;
    return true;
  }

  private updateGridMetrics(): void {
    this.gridMetrics = computeGridMetrics(
      this.cssWidth,
      this.cssHeight,
      this.dpr,
      this.spec.ascii.cellHeight,
      this.glyphAspect
    );
  }

  private reallocateFbos(w: number, h: number): void {
    const key = `${w}x${h}`;
    const cached = this.fboCache.get(key);
    if (cached) {
      this.fboCache.delete(key);
      this.fboCache.set(key, cached);
      this.fbos = cached;
      return;
    }

    const gl = this.gl;
    const hw = Math.max(1, Math.floor(w * 0.5));
    const hh = Math.max(1, Math.floor(h * 0.5));
    const qw = Math.max(1, Math.floor(w * 0.25));
    const qh = Math.max(1, Math.floor(h * 0.25));

    const nextFbos: PipelineFbos = {
      source: this.createFramebuffer(w, h, true, gl.LINEAR),
      pixel: this.createFramebuffer(w, h, false, gl.NEAREST),
      ascii: this.createFramebuffer(w, h, false, gl.LINEAR),
      preCrt: this.createFramebuffer(w, h, true, gl.LINEAR),
      bloomHalfA: this.createFramebuffer(hw, hh, true, gl.LINEAR),
      bloomHalfB: this.createFramebuffer(hw, hh, true, gl.LINEAR),
      bloomQuarterA: this.createFramebuffer(qw, qh, true, gl.LINEAR),
      bloomQuarterB: this.createFramebuffer(qw, qh, true, gl.LINEAR),
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.fboCache.set(key, nextFbos);
    this.fbos = nextFbos;
    if (this.fboCache.size > 12) {
      const oldestKey = this.fboCache.keys().next().value as string | undefined;
      if (oldestKey !== undefined && oldestKey !== key) {
        const oldest = this.fboCache.get(oldestKey);
        this.fboCache.delete(oldestKey);
        if (oldest) this.destroyFboSet(oldest);
      }
    }
  }

  private syncPinnedCellTextures(): void {
    const { cols, rows } = this.gridMetrics;
    if (!this.pinnedDirty && this.pinnedTexCols === cols && this.pinnedTexRows === rows) {
      return;
    }

    const sizeChanged = this.pinnedTexCols !== cols || this.pinnedTexRows !== rows;
    const total = cols * rows * 4;
    if (sizeChanged || !this.pinnedCharBuf || !this.pinnedColorBuf) {
      this.pinnedCharBuf = new Uint8Array(total);
      this.pinnedColorBuf = new Uint8Array(total);
    } else {
      this.pinnedCharBuf.fill(0);
      this.pinnedColorBuf.fill(0);
    }
    const charData = this.pinnedCharBuf;
    const colorData = this.pinnedColorBuf;

    for (const cell of this.pinnedCells) {
      if (cell.col < 0 || cell.col >= cols || cell.row < 0 || cell.row >= rows) {
        continue;
      }
      const idx = (cell.row * cols + cell.col) * 4;
      charData[idx] = charToAtlasIndex(cell.ch);
      charData[idx + 1] = 0;
      charData[idx + 2] = 0;
      charData[idx + 3] = 255;

      colorData[idx] = cell.rgba[0];
      colorData[idx + 1] = cell.rgba[1];
      colorData[idx + 2] = cell.rgba[2];
      colorData[idx + 3] = cell.rgba[3];
    }

    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const upload = (tex: WebGLTexture, data: Uint8Array) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (sizeChanged) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, data);
      }
    };
    upload(this.pinnedCharTex, charData);
    upload(this.pinnedColorTex, colorData);

    this.pinnedTexCols = cols;
    this.pinnedTexRows = rows;
    this.pinnedDirty = false;
  }

  private getMediaDimensions(el: MediaElementSource): { w: number; h: number; ready: boolean } {
    if (typeof HTMLVideoElement !== 'undefined' && el instanceof HTMLVideoElement) {
      return {
        w: el.videoWidth,
        h: el.videoHeight,
        ready: el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0,
      };
    }
    return {
      w: el.width,
      h: el.height,
      ready: el.width > 0 && el.height > 0,
    };
  }

  step(dtSeconds: number, frameDurationMs?: number): void {
    this.assertAlive();
    const dt = Math.max(0, Math.min(0.1, Number.isFinite(dtSeconds) ? dtSeconds : 0));
    this.simTime += dt;

    // Decay pointer velocity and ripples deterministically
    const decay = Math.exp(-dt * 8.0);
    this.pointerVelU *= decay;
    this.pointerVelV *= decay;
    for (const r of this.ripples) {
      if (r.strength > 0.001) {
        r.age += dt;
        r.strength *= Math.exp(-dt * 2.1);
        if (r.strength < 0.002) {
          r.strength = 0;
        }
      }
    }

    const sampleMs =
      frameDurationMs !== undefined && frameDurationMs > 0
        ? frameDurationMs
        : dt > 0
          ? dt * 1000
          : 0;
    if (sampleMs > 0) {
      this.frameMsSmoothed = this.frameMsSmoothed * 0.9 + sampleMs * 0.1;
      this.fpsSmoothed = 1000 / Math.max(0.5, this.frameMsSmoothed);
    }

    this.resizeIfNeeded();
    const effectiveTime = this.getEffectiveTime();
    this.onBeforeRender?.({
      time: effectiveTime,
      dt,
      width: this.gridMetrics.canvasW,
      height: this.gridMetrics.canvasH,
      pointer: [
        this.pointerU,
        this.pointerV,
        this.pointerActive ? 1 : 0,
        this.pointerDown ? 1 : 0,
      ],
    });
    this.syncPinnedCellTextures();
    this.renderPasses();
  }

  private getEffectiveTime(): number {
    const activeStyle = getStyleById(this.spec.view);
    if (activeStyle) {
      return quantizeStyleTime(this.simTime, activeStyle, this.spec.styles[activeStyle.id]);
    }
    return this.simTime;
  }

  private getOrCompileStyleProgram(styleId: string): CompiledProgram {
    const cached = this.styleProgramCache.get(styleId);
    if (cached) return cached;
    const fragSrc = getStyleFragmentShader(styleId);
    if (!fragSrc) {
      throw new WebGLInitError(`Missing fragment shader for pluggable style "${styleId}"`);
    }
    const prog = this.linkFragmentProgram(fragSrc, `style-${styleId}.frag`);
    this.styleProgramCache.set(styleId, prog);
    return prog;
  }

  private getEffectiveBloomStrength(): number {
    const activeStyle = getStyleById(this.spec.view);
    if (activeStyle) {
      return this.spec.crt.bloomStrength * activeStyle.bloomMultiplier;
    }
    const isCrtView = this.spec.view === 'amalgamation' || this.spec.view === 'crt';
    const bloomMult = isCrtView ? 1.0 : this.spec.view === 'ascii' ? 0.72 : 0.2;
    return this.spec.crt.bloomStrength * bloomMult;
  }

  private renderPasses(): void {
    const gl = this.gl;
    const fbos = this.fbos;
    if (!fbos) {
      return;
    }

    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    const w = this.gridMetrics.canvasW;
    const h = this.gridMetrics.canvasH;
    const renderTime = this.getEffectiveTime();
    const activeStyle = getStyleById(this.spec.view);

    // 1. Source Pass
    this.renderSourcePass(fbos, w, h, renderTime);

    if (activeStyle) {
      // Pluggable Style Pass (writes stylized output into fbos.pixel)
      this.renderStylePass(activeStyle, fbos, w, h, renderTime);
    } else {
      // 2. Macro-Pixel & Dither Pass
      if (this.spec.view === 'amalgamation' || this.spec.view === 'pixel') {
        this.renderPixelPass(fbos, w, h, renderTime);
      }

      // 3. Dense ASCII Pass
      if (this.spec.view === 'amalgamation' || this.spec.view === 'ascii') {
        this.renderAsciiPass(fbos, w, h, renderTime);
      }
    }

    // 4a. Amalgamation / View Mix + Pinned Cell Pass
    this.renderMixPass(fbos, w, h, Boolean(activeStyle));

    // 4b. Multi-scale Bloom Pass
    const effectiveBloom = this.getEffectiveBloomStrength();
    if (effectiveBloom > 0.001) {
      this.renderBloomPasses(fbos, activeStyle);
    }

    // 4c. Final CRT / Display Composite Pass
    this.renderCrtPass(fbos, w, h, effectiveBloom, activeStyle);

    gl.bindVertexArray(null);
  }

  private renderSourcePass(fbos: PipelineFbos, w: number, h: number, renderTime: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.source.fbo);
    gl.viewport(0, 0, w, h);

    const src = this.spec.source;
    if (src.type === 'builtin') {
      const p = this.flowProgram;
      gl.useProgram(p.program);
      this.set1f(p, 'u_time', renderTime);
      this.set2f(p, 'u_resolution', w, h);
      this.set4f(
        p,
        'u_pointer',
        this.pointerU,
        this.pointerV,
        this.pointerActive ? 1 : 0,
        this.pointerDown ? 1 : 0
      );
      this.set2f(p, 'u_pointerVel', this.pointerVelU, this.pointerVelV);
      this.bindRipples(p);

      this.set1f(p, 'u_speed', this.spec.flow.speed);
      this.set1f(p, 'u_turbulence', this.spec.flow.turbulence);
      this.set1i(p, 'u_ribbonCount', this.spec.flow.ribbonCount);
      this.set1f(p, 'u_sparkDensity', this.spec.flow.sparkDensity);
      this.set1f(p, 'u_pointerStrength', this.spec.flow.pointerStrength);

      this.bindPalette(p);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    if (src.type === 'glsl' && this.customGlslProgram) {
      const p = this.customGlslProgram;
      gl.useProgram(p.program);
      this.set1f(p, 'u_time', renderTime);
      this.set2f(p, 'u_resolution', w, h);
      this.set2f(p, 'u_pointerVel', this.pointerVelU, this.pointerVelV);
      this.bindAdaptivePointer(p);
      this.bindRipples(p);
      this.bindPalette(p);

      if (src.uniforms) {
        for (const [key, val] of Object.entries(src.uniforms)) {
          const loc = p.uniforms.get(key);
          if (!loc) continue;
          if (typeof val === 'number') {
            gl.uniform1f(loc, val);
          } else if (val.length === 2) {
            gl.uniform2f(loc, val[0], val[1]);
          } else if (val.length === 3) {
            gl.uniform3f(loc, val[0], val[1], val[2]);
          } else if (val.length === 4) {
            gl.uniform4f(loc, val[0], val[1], val[2], val[3]);
          }
        }
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    if (src.type === 'media') {
      const media = this.getMediaDimensions(src.element);
      if (media.ready) {
        gl.bindTexture(gl.TEXTURE_2D, this.mediaTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.element);
      }
      const p = this.textureSourceProgram;
      gl.useProgram(p.program);
      this.bindTex(p, 'u_mediaTex', 0, this.mediaTex);
      this.set2f(p, 'u_resolution', w, h);
      this.set2f(p, 'u_mediaResolution', Math.max(1, media.w), Math.max(1, media.h));
      this.set1f(p, 'u_flipY', src.flipY === false ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  private bindRipples(p: CompiledProgram): void {
    const ripLoc = p.uniforms.get('u_ripples');
    if (!ripLoc) return;
    for (let i = 0; i < 4; i++) {
      const r = this.ripples[i];
      const base = i * 4;
      this.rippleBuf[base] = r.u;
      this.rippleBuf[base + 1] = r.v;
      this.rippleBuf[base + 2] = r.age;
      this.rippleBuf[base + 3] = r.strength;
    }
    this.gl.uniform4fv(ripLoc, this.rippleBuf);
  }

  private bindPalette(p: CompiledProgram): void {
    this.set3f(p, 'u_bg', this.paletteRgb.background);
    this.set3f(p, 'u_cyan', this.paletteRgb.cyan);
    this.set3f(p, 'u_mint', this.paletteRgb.mint);
    this.set3f(p, 'u_cobalt', this.paletteRgb.cobalt);
    this.set3f(p, 'u_violet', this.paletteRgb.violet);
    this.set3f(p, 'u_core', this.paletteRgb.core);
    this.set3f(p, 'u_asciiLow', this.paletteRgb.asciiLow);
    this.set3f(p, 'u_asciiHigh', this.paletteRgb.asciiHigh);
  }

  private bindAdaptivePointer(p: CompiledProgram): void {
    const gl = this.gl;
    const loc = p.uniforms.get('u_pointer');
    if (!loc) return;
    const type = p.uniformTypes.get('u_pointer');
    if (type === gl.FLOAT_VEC2) {
      gl.uniform2f(loc, this.pointerU, this.pointerV);
    } else if (type === gl.FLOAT_VEC3) {
      gl.uniform3f(loc, this.pointerU, this.pointerV, this.pointerActive ? 1 : 0);
    } else {
      gl.uniform4f(
        loc,
        this.pointerU,
        this.pointerV,
        this.pointerActive ? 1 : 0,
        this.pointerDown ? 1 : 0
      );
    }
  }

  private renderStylePass(
    style: StyleDefinition,
    fbos: PipelineFbos,
    w: number,
    h: number,
    renderTime: number
  ): void {
    const gl = this.gl;
    const p = this.getOrCompileStyleProgram(style.id);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.pixel.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.program);

    this.bindTex(p, 'u_sourceTex', 0, fbos.source.tex);
    this.set2f(p, 'u_resolution', w, h);
    this.set1f(p, 'u_dpr', this.dpr);
    this.set1f(p, 'u_time', renderTime);
    this.set4f(
      p,
      'u_pointer',
      this.pointerU,
      this.pointerV,
      this.pointerActive ? 1 : 0,
      this.pointerDown ? 1 : 0
    );
    this.bindRipples(p);
    this.bindPalette(p);

    const styleValues = this.spec.styles[style.id] ?? {};
    for (const paramDef of style.params) {
      const raw = styleValues[paramDef.key];
      const val = typeof raw === 'number' && Number.isFinite(raw) ? raw : paramDef.defaultValue;
      this.set1f(p, paramDef.uniform, val);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private renderPixelPass(fbos: PipelineFbos, w: number, h: number, renderTime: number): void {
    const gl = this.gl;
    const p = this.pixelProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.pixel.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.program);

    this.bindTex(p, 'u_sourceTex', 0, fbos.source.tex);
    this.set2f(p, 'u_resolution', w, h);
    this.set1f(p, 'u_dpr', this.dpr);
    this.set1f(p, 'u_time', renderTime);

    this.set1f(p, 'u_pixelSize', this.spec.pixel.pixelSize);
    this.set1f(p, 'u_ditherStrength', this.spec.pixel.ditherStrength);
    this.set1i(p, 'u_ditherMatrix', this.spec.pixel.ditherMatrix);
    this.set1i(p, 'u_colorSteps', this.spec.pixel.colorSteps);
    this.set1f(p, 'u_sparkIntensity', this.spec.pixel.sparkIntensity);

    this.set3f(p, 'u_bg', this.paletteRgb.background);
    this.set3f(p, 'u_core', this.paletteRgb.core);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private renderAsciiPass(fbos: PipelineFbos, w: number, h: number, renderTime: number): void {
    const gl = this.gl;
    const p = this.asciiProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.ascii.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.program);

    this.bindTex(p, 'u_sourceTex', 0, fbos.source.tex);
    if (this.fontAtlasTex) {
      this.bindTex(p, 'u_fontAtlasTex', 1, this.fontAtlasTex);
    }

    this.set1f(p, 'u_cols', this.gridMetrics.cols);
    this.set1f(p, 'u_rows', this.gridMetrics.rows);
    this.set1f(p, 'u_time', renderTime);

    const rampLoc = p.uniforms.get('u_rampChars');
    if (rampLoc) {
      gl.uniform1iv(rampLoc, this.rampIndices);
    }
    this.set1i(p, 'u_rampLen', this.rampLen);
    this.set1f(p, 'u_edgeThreshold', this.spec.ascii.edgeThreshold);
    this.set1f(p, 'u_flickerRate', this.spec.ascii.flickerRate);
    this.set1f(p, 'u_flickerAmount', this.spec.ascii.flickerAmount);
    this.set1f(p, 'u_dustAmount', this.spec.ascii.dustAmount);
    this.set1f(p, 'u_colorMix', this.spec.ascii.colorMix);

    this.set3f(p, 'u_bg', this.paletteRgb.background);
    this.set3f(p, 'u_asciiLow', this.paletteRgb.asciiLow);
    this.set3f(p, 'u_asciiHigh', this.paletteRgb.asciiHigh);
    this.set3f(p, 'u_core', this.paletteRgb.core);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private renderMixPass(
    fbos: PipelineFbos,
    w: number,
    h: number,
    usePluggableStyle: boolean
  ): void {
    const gl = this.gl;
    const p = this.mixProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.preCrt.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.program);

    this.bindTex(p, 'u_sourceTex', 0, fbos.source.tex);
    this.bindTex(p, 'u_pixelTex', 1, fbos.pixel.tex);
    this.bindTex(p, 'u_asciiTex', 2, fbos.ascii.tex);
    if (this.fontAtlasTex) {
      this.bindTex(p, 'u_fontAtlasTex', 3, this.fontAtlasTex);
    }
    this.bindTex(p, 'u_pinnedCharTex', 4, this.pinnedCharTex);
    this.bindTex(p, 'u_pinnedColorTex', 5, this.pinnedColorTex);

    const viewInt = usePluggableStyle
      ? VIEW_TO_INT.pixel
      : VIEW_TO_INT[this.spec.view as CoreViewMode];
    this.set1i(p, 'u_view', viewInt);
    this.set2f(p, 'u_resolution', w, h);
    this.set1f(p, 'u_cols', this.gridMetrics.cols);
    this.set1f(p, 'u_rows', this.gridMetrics.rows);

    this.set1f(p, 'u_asciiMin', this.spec.routing.asciiMin);
    this.set1f(p, 'u_pixelMin', this.spec.routing.pixelMin);
    this.set1f(p, 'u_pixelMax', this.spec.routing.pixelMax);
    this.set1f(p, 'u_crtMin', this.spec.routing.crtMin);
    this.set1f(p, 'u_asciiStrength', this.spec.routing.asciiStrength);
    this.set1f(p, 'u_pixelStrength', this.spec.routing.pixelStrength);
    this.set1f(p, 'u_crtStrength', this.spec.routing.crtStrength);

    this.set1i(p, 'u_lensMode', LENS_TO_INT[this.spec.routing.lensMode]);
    this.set1f(p, 'u_lensRadius', this.spec.routing.lensRadius);
    this.set4f(
      p,
      'u_pointer',
      this.pointerU,
      this.pointerV,
      this.pointerActive ? 1 : 0,
      this.pointerDown ? 1 : 0
    );
    this.set3f(p, 'u_bg', this.paletteRgb.background);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private renderBloomPasses(fbos: PipelineFbos, activeStyle?: StyleDefinition): void {
    const gl = this.gl;
    const halfA = fbos.bloomHalfA;
    const halfB = fbos.bloomHalfB;
    const qA = fbos.bloomQuarterA;
    const qB = fbos.bloomQuarterB;

    // Extract bright regions into halfA
    const ext = this.bloomExtractProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, halfA.fbo);
    gl.viewport(0, 0, halfA.width, halfA.height);
    gl.useProgram(ext.program);
    this.bindTex(ext, 'u_inputTex', 0, fbos.preCrt.tex);
    const bloomThreshold = activeStyle
      ? Math.max(0.14, this.spec.crt.bloomThreshold * (activeStyle.bloomThresholdScale ?? 1.0))
      : this.spec.view === 'ascii'
        ? Math.max(0.14, this.spec.crt.bloomThreshold * 0.58)
        : this.spec.crt.bloomThreshold;
    this.set1f(ext, 'u_threshold', bloomThreshold);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Separable Gaussian blur on half-res (tight bloom -> halfA)
    const blur = this.bloomBlurProgram;
    gl.useProgram(blur.program);

    gl.bindFramebuffer(gl.FRAMEBUFFER, halfB.fbo);
    gl.viewport(0, 0, halfB.width, halfB.height);
    this.bindTex(blur, 'u_inputTex', 0, halfA.tex);
    this.set2f(blur, 'u_texelSize', 1 / halfA.width, 1 / halfA.height);
    this.set2f(blur, 'u_direction', 1.2, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, halfA.fbo);
    gl.viewport(0, 0, halfA.width, halfA.height);
    this.bindTex(blur, 'u_inputTex', 0, halfB.tex);
    this.set2f(blur, 'u_texelSize', 1 / halfB.width, 1 / halfB.height);
    this.set2f(blur, 'u_direction', 0, 1.2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Wide halation blur on quarter-res (wide bloom -> qA)
    gl.bindFramebuffer(gl.FRAMEBUFFER, qB.fbo);
    gl.viewport(0, 0, qB.width, qB.height);
    this.bindTex(blur, 'u_inputTex', 0, halfA.tex);
    this.set2f(blur, 'u_texelSize', 1 / qA.width, 1 / qA.height);
    this.set2f(blur, 'u_direction', 1.75, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, qA.fbo);
    gl.viewport(0, 0, qA.width, qA.height);
    this.bindTex(blur, 'u_inputTex', 0, qB.tex);
    this.set2f(blur, 'u_texelSize', 1 / qB.width, 1 / qB.height);
    this.set2f(blur, 'u_direction', 0, 1.75);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private renderCrtPass(
    fbos: PipelineFbos,
    w: number,
    h: number,
    effectiveBloom: number,
    activeStyle?: StyleDefinition
  ): void {
    const gl = this.gl;
    const p = this.crtProgram;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.program);

    this.bindTex(p, 'u_preCrtTex', 0, fbos.preCrt.tex);
    this.bindTex(p, 'u_bloomTightTex', 1, fbos.bloomHalfA.tex);
    this.bindTex(p, 'u_bloomWideTex', 2, fbos.bloomQuarterA.tex);

    const isCrtView = this.spec.view === 'amalgamation' || this.spec.view === 'crt';
    const vignetteScale = activeStyle
      ? (activeStyle.vignetteScale ?? 0.2)
      : isCrtView
        ? 1.0
        : 0.2;

    this.set2f(p, 'u_resolution', w, h);
    this.set1f(p, 'u_bloomStrength', effectiveBloom);
    this.set1f(p, 'u_scanlines', isCrtView ? this.spec.crt.scanlines : 0);
    this.set1f(p, 'u_phosphorMask', isCrtView ? this.spec.crt.phosphorMask : 0);
    this.set1f(p, 'u_chromaticAberration', isCrtView ? this.spec.crt.chromaticAberration : 0);
    this.set1f(p, 'u_curvature', this.getActiveCurvature());
    this.set1f(p, 'u_vignette', this.spec.crt.vignette * vignetteScale);
    this.set1f(p, 'u_bezel', isCrtView ? this.spec.crt.bezel : 0);
    this.set1f(p, 'u_phosphorFloor', isCrtView ? this.spec.crt.phosphorFloor : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  getActiveCurvature(): number {
    return this.spec.view === 'amalgamation' || this.spec.view === 'crt'
      ? this.spec.crt.curvature
      : 0;
  }

  getTime(): number {
    return this.simTime;
  }

  captureAsciiText(): string {
    this.assertAlive();
    this.resizeIfNeeded();
    const fbos = this.fbos;
    if (!fbos) {
      throw new WebGLInitError('Framebuffers are not initialized');
    }

    const w = this.gridMetrics.canvasW;
    const h = this.gridMetrics.canvasH;
    const cols = Math.max(1, this.gridMetrics.cols);
    const rows = Math.max(1, this.gridMetrics.rows);
    const gl = this.gl;

    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.renderSourcePass(fbos, w, h, this.simTime);

    const readbackTarget = this.createFramebuffer(cols, rows, false, gl.LINEAR);
    const pixels = new Uint8Array(cols * rows * 4);
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, readbackTarget.fbo);
      gl.viewport(0, 0, cols, rows);
      gl.useProgram(this.copyProgram.program);
      this.bindTex(this.copyProgram, 'u_inputTex', 0, fbos.source.tex);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      this.destroyFramebuffer(readbackTarget);
    }

    return rgbaBufferToAsciiText(pixels, cols, rows, {
      ramp: this.spec.ascii.ramp,
      edgeThreshold: this.spec.ascii.edgeThreshold,
      flickerRate: this.spec.ascii.flickerRate,
      flickerAmount: this.spec.ascii.flickerAmount,
      dustAmount: this.spec.ascii.dustAmount,
      backgroundHex: this.spec.palette.background,
      time: this.simTime,
    });
  }

  getMetrics(): EngineMetrics {
    return {
      cols: this.gridMetrics.cols,
      rows: this.gridMetrics.rows,
      cellW: this.gridMetrics.cellW,
      cellH: this.gridMetrics.cellH,
      fps: Math.round(this.fpsSmoothed * 10) / 10,
      frameMs: Math.round(this.frameMsSmoothed * 100) / 100,
    };
  }

  screenToCell(xCss: number, yCss: number): { col: number; row: number } {
    return screenToCellCoords(
      xCss,
      yCss,
      this.cssWidth,
      this.cssHeight,
      this.gridMetrics,
      this.getActiveCurvature()
    );
  }

  cellToScreen(col: number, row: number): { x: number; y: number } {
    return cellToScreenCoords(
      col,
      row,
      this.cssWidth,
      this.cssHeight,
      this.gridMetrics,
      this.getActiveCurvature()
    );
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const du = u - this.pointerU;
    const dv = v - this.pointerV;
    this.pointerVelU = Math.max(-2, Math.min(2, du * 24));
    this.pointerVelV = Math.max(-2, Math.min(2, dv * 24));
    this.pointerU = u;
    this.pointerV = v;
    this.pointerActive = true;

    this.lastPointerMoveDist += Math.hypot(du, dv);
    if (this.lastPointerMoveDist > 0.14) {
      this.lastPointerMoveDist = 0;
      this.spawnRipple(u, v, 0.42);
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.handlePointerMove(e);
    this.pointerDown = true;
    this.spawnRipple(this.pointerU, this.pointerV, 0.95);
  }

  private spawnRipple(u: number, v: number, strength: number): void {
    const slot = this.ripples[this.nextRippleIdx];
    slot.u = u;
    slot.v = v;
    slot.age = 0;
    slot.strength = strength;
    this.nextRippleIdx = (this.nextRippleIdx + 1) % this.ripples.length;
  }

  private bindTex(p: CompiledProgram, name: string, unit: number, tex: WebGLTexture): void {
    const loc = p.uniforms.get(name);
    if (!loc) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  private set1f(p: CompiledProgram, name: string, v: number): void {
    const loc = p.uniforms.get(name);
    if (loc) this.gl.uniform1f(loc, v);
  }

  private set2f(p: CompiledProgram, name: string, x: number, y: number): void {
    const loc = p.uniforms.get(name);
    if (loc) this.gl.uniform2f(loc, x, y);
  }

  private set4f(p: CompiledProgram, name: string, x: number, y: number, z: number, w: number): void {
    const loc = p.uniforms.get(name);
    if (loc) this.gl.uniform4f(loc, x, y, z, w);
  }

  private set1i(p: CompiledProgram, name: string, v: number): void {
    const loc = p.uniforms.get(name);
    if (loc) this.gl.uniform1i(loc, v);
  }

  private set3f(p: CompiledProgram, name: string, rgb: readonly [number, number, number]): void {
    const loc = p.uniforms.get(name);
    if (loc) this.gl.uniform3f(loc, rgb[0], rgb[1], rgb[2]);
  }

  private assertAlive(): void {
    if (this.destroyed) {
      throw new Error('AmalgamationEngine has been destroyed');
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.canvas.removeEventListener('pointermove', this.onPointerMoveBound);
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeaveBound);

    const gl = this.gl;
    this.destroyFbos();

    for (const entry of this.fontAtlasCache.values()) {
      gl.deleteTexture(entry.tex);
    }
    this.fontAtlasCache.clear();
    this.fontAtlasTex = null;

    gl.deleteTexture(this.mediaTex);
    gl.deleteTexture(this.pinnedCharTex);
    gl.deleteTexture(this.pinnedColorTex);

    for (const compiled of [
      this.flowProgram,
      this.textureSourceProgram,
      this.pixelProgram,
      this.asciiProgram,
      this.mixProgram,
      this.bloomExtractProgram,
      this.bloomBlurProgram,
      this.copyProgram,
      this.crtProgram,
    ]) {
      gl.deleteProgram(compiled.program);
    }
    for (const cachedProg of this.customGlslCache.values()) {
      gl.deleteProgram(cachedProg.program);
    }
    this.customGlslCache.clear();
    for (const styleProg of this.styleProgramCache.values()) {
      gl.deleteProgram(styleProg.program);
    }
    this.styleProgramCache.clear();
    this.customGlslProgram = null;
    gl.deleteShader(this.vertShader);
    gl.deleteVertexArray(this.vao);
    if (this.releaseContextOnDestroy) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
