export const ATLAS_COLS = 16;
export const ATLAS_ROWS = 6;
export const FIRST_CHAR_CODE = 32;
export const LAST_CHAR_CODE = 126;
export const MAX_RAMP_LEN = 32;

export interface GridMetrics {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  canvasW: number;
  canvasH: number;
  cellWDevice: number;
  cellHDevice: number;
}

export interface FontAtlasResult {
  canvas: HTMLCanvasElement;
  glyphW: number;
  glyphH: number;
  glyphAspect: number;
}

/**
 * Maps a single character to its 0-based slot in the 16x6 printable ASCII atlas.
 * Non-printable characters fall back to space (index 0).
 */
export function charToAtlasIndex(ch: string): number {
  if (!ch || ch.length === 0) return 0;
  const code = ch.charCodeAt(0);
  if (code < FIRST_CHAR_CODE || code > LAST_CHAR_CODE) {
    return 0;
  }
  return code - FIRST_CHAR_CODE;
}

/**
 * Encodes a bright-to-dark ASCII luminance ramp string into atlas indices.
 */
export function encodeRampIndices(ramp: string): Int32Array<ArrayBuffer> {
  const out = new Int32Array(MAX_RAMP_LEN);
  const len = Math.min(ramp.length, MAX_RAMP_LEN);
  for (let i = 0; i < len; i++) {
    out[i] = charToAtlasIndex(ramp[i]);
  }
  return out;
}

/**
 * Forward barrel distortion matching crtComposite.frag.glsl:
 * maps display UV [0, 1]^2 (with either y-direction) -> source UV [0, 1]^2.
 */
export function warpBarrelUv(u: number, v: number, curvature: number): { u: number; v: number } {
  if (curvature <= 0) {
    return { u, v };
  }
  const px = u * 2 - 1;
  const py = v * 2 - 1;
  const r2 = px * px + py * py;
  const scale = 1 + curvature * r2;
  return {
    u: px * scale * 0.5 + 0.5,
    v: py * scale * 0.5 + 0.5,
  };
}

/**
 * Inverse barrel distortion solved via Newton-Raphson iteration:
 * maps source UV [0, 1]^2 -> display UV [0, 1]^2.
 */
export function unwarpBarrelUv(u: number, v: number, curvature: number): { u: number; v: number } {
  if (curvature <= 0) {
    return { u, v };
  }
  const tx = u * 2 - 1;
  const ty = v * 2 - 1;
  let px = tx;
  let py = ty;

  // Solve p * (1 + k * |p|^2) = t along radial direction
  const tLen = Math.hypot(tx, ty);
  if (tLen > 1e-8) {
    let r = tLen;
    for (let i = 0; i < 6; i++) {
      const f = r * (1 + curvature * r * r) - tLen;
      const df = 1 + 3 * curvature * r * r;
      r -= f / df;
    }
    const factor = r / tLen;
    px = tx * factor;
    py = ty * factor;
  }

  return {
    u: px * 0.5 + 0.5,
    v: py * 0.5 + 0.5,
  };
}

/**
 * Computes integer ASCII grid dimensions and CSS/device cell metrics.
 */
export function computeGridMetrics(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  cellHeightCss: number,
  glyphAspect = 0.6
): GridMetrics {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const safeDpr = Math.max(1, dpr);
  const safeCellH = Math.max(6, cellHeightCss);
  const safeAspect = Math.max(0.35, Math.min(1.2, glyphAspect));
  const targetCellW = safeCellH * safeAspect;

  const cols = Math.max(1, Math.round(safeW / targetCellW));
  const rows = Math.max(1, Math.round(safeH / safeCellH));
  const cellW = safeW / cols;
  const cellH = safeH / rows;
  const canvasW = Math.max(1, Math.round(safeW * safeDpr));
  const canvasH = Math.max(1, Math.round(safeH * safeDpr));

  return {
    cols,
    rows,
    cellW,
    cellH,
    canvasW,
    canvasH,
    cellWDevice: canvasW / cols,
    cellHDevice: canvasH / rows,
  };
}

/**
 * Maps CSS pointer coordinates (origin top-left) to ASCII grid cell coordinates,
 * accounting for active CRT barrel curvature.
 */
export function screenToCellCoords(
  xCss: number,
  yCss: number,
  cssWidth: number,
  cssHeight: number,
  metrics: Pick<GridMetrics, 'cols' | 'rows'>,
  activeCurvature: number
): { col: number; row: number } {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const uScreen = xCss / safeW;
  const vScreen = yCss / safeH;
  const { u, v } = warpBarrelUv(uScreen, vScreen, activeCurvature);
  const col = Math.max(0, Math.min(metrics.cols - 1, Math.floor(u * metrics.cols)));
  const row = Math.max(0, Math.min(metrics.rows - 1, Math.floor(v * metrics.rows)));
  return { col, row };
}

/**
 * Maps ASCII grid cell coordinates to the CSS pixel center of that cell on screen,
 * accounting for active CRT barrel curvature.
 */
export function cellToScreenCoords(
  col: number,
  row: number,
  cssWidth: number,
  cssHeight: number,
  metrics: Pick<GridMetrics, 'cols' | 'rows'>,
  activeCurvature: number
): { x: number; y: number } {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const uSrc = (col + 0.5) / metrics.cols;
  const vSrc = (row + 0.5) / metrics.rows;
  const { u, v } = unwarpBarrelUv(uSrc, vSrc, activeCurvature);
  return {
    x: u * safeW,
    y: v * safeH,
  };
}

/**
 * Rasterizes printable ASCII (32..126) into a 16x6 Canvas2D font atlas.
 * Glyphs are rendered white on transparent black at 2x oversampling for crisp CRT/ASCII sampling.
 */
export function createFontAtlasCanvas(
  fontFamily: string,
  cellHeightCss: number,
  dpr: number
): FontAtlasResult {
  const oversample = Math.max(2, Math.min(3, Math.ceil(dpr * 1.5)));
  const glyphH = Math.max(24, Math.round(cellHeightCss * oversample));

  const probeCanvas = document.createElement('canvas');
  const probeCtx = probeCanvas.getContext('2d');
  if (!probeCtx) {
    throw new Error('Failed to create 2D canvas context for font atlas');
  }

  const fontSize = Math.round(glyphH * 0.82);
  const fontDecl = `600 ${fontSize}px ${fontFamily}`;
  probeCtx.font = fontDecl;
  const measuredW = probeCtx.measureText('M').width;
  const glyphAspect = Math.max(0.45, Math.min(0.85, measuredW / glyphH));
  const glyphW = Math.max(14, Math.round(glyphH * glyphAspect));

  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * glyphW;
  canvas.height = ATLAS_ROWS * glyphH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for font atlas');
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = fontDecl;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let code = FIRST_CHAR_CODE; code <= LAST_CHAR_CODE; code++) {
    const idx = code - FIRST_CHAR_CODE;
    const col = idx % ATLAS_COLS;
    const row = Math.floor(idx / ATLAS_COLS);
    const cx = col * glyphW + glyphW * 0.5;
    const cy = row * glyphH + glyphH * 0.53;
    ctx.fillText(String.fromCharCode(code), cx, cy);
  }

  return {
    canvas,
    glyphW,
    glyphH,
    glyphAspect: glyphW / glyphH,
  };
}
