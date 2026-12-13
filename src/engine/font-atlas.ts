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

export function charToAtlasIndex(ch: string): number {
  if (!ch) return 0;
  const code = ch.charCodeAt(0);
  return code < FIRST_CHAR_CODE || code > LAST_CHAR_CODE ? 0 : code - FIRST_CHAR_CODE;
}

export function encodeRampIndices(ramp: string): Int32Array<ArrayBuffer> {
  const out = new Int32Array(MAX_RAMP_LEN);
  const len = Math.min(ramp.length, MAX_RAMP_LEN);
  for (let i = 0; i < len; i++) out[i] = charToAtlasIndex(ramp[i]);
  return out;
}

export function warpBarrelUv(u: number, v: number, curvature: number): { u: number; v: number } {
  if (curvature <= 0) return { u, v };
  const px = u * 2 - 1;
  const py = v * 2 - 1;
  const scale = 1 + curvature * (px * px + py * py);
  return { u: px * scale * 0.5 + 0.5, v: py * scale * 0.5 + 0.5 };
}

export function unwarpBarrelUv(u: number, v: number, curvature: number): { u: number; v: number } {
  if (curvature <= 0) return { u, v };
  const tx = u * 2 - 1;
  const ty = v * 2 - 1;
  const tLen = Math.hypot(tx, ty);
  if (tLen <= 1e-8) return { u, v };
  let r = tLen;
  for (let i = 0; i < 6; i++) {
    r -= (r * (1 + curvature * r * r) - tLen) / (1 + 3 * curvature * r * r);
  }
  const factor = r / tLen;
  return { u: tx * factor * 0.5 + 0.5, v: ty * factor * 0.5 + 0.5 };
}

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
  const cols = Math.max(1, Math.round(safeW / (safeCellH * Math.max(0.35, Math.min(1.2, glyphAspect)))));
  const rows = Math.max(1, Math.round(safeH / safeCellH));
  const canvasW = Math.max(1, Math.round(safeW * safeDpr));
  const canvasH = Math.max(1, Math.round(safeH * safeDpr));
  return {
    cols,
    rows,
    cellW: safeW / cols,
    cellH: safeH / rows,
    canvasW,
    canvasH,
    cellWDevice: canvasW / cols,
    cellHDevice: canvasH / rows,
  };
}

export function screenToCellCoords(
  xCss: number,
  yCss: number,
  cssWidth: number,
  cssHeight: number,
  metrics: Pick<GridMetrics, 'cols' | 'rows'>,
  activeCurvature: number
): { col: number; row: number } {
  const { u, v } = warpBarrelUv(xCss / Math.max(1, cssWidth), yCss / Math.max(1, cssHeight), activeCurvature);
  return {
    col: Math.max(0, Math.min(metrics.cols - 1, Math.floor(u * metrics.cols))),
    row: Math.max(0, Math.min(metrics.rows - 1, Math.floor(v * metrics.rows))),
  };
}

export function cellToScreenCoords(
  col: number,
  row: number,
  cssWidth: number,
  cssHeight: number,
  metrics: Pick<GridMetrics, 'cols' | 'rows'>,
  activeCurvature: number
): { x: number; y: number } {
  const { u, v } = unwarpBarrelUv((col + 0.5) / metrics.cols, (row + 0.5) / metrics.rows, activeCurvature);
  return { x: u * Math.max(1, cssWidth), y: v * Math.max(1, cssHeight) };
}

export function createFontAtlasCanvas(fontFamily: string, cellHeightCss: number, dpr: number): FontAtlasResult {
  const glyphH = Math.max(24, Math.round(cellHeightCss * Math.max(2, Math.min(3, Math.ceil(dpr * 1.5)))));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas context for font atlas');

  const fontDecl = `600 ${Math.round(glyphH * 0.82)}px ${fontFamily}`;
  ctx.font = fontDecl;
  const glyphW = Math.max(14, Math.round(glyphH * Math.max(0.45, Math.min(0.85, ctx.measureText('M').width / glyphH))));

  canvas.width = ATLAS_COLS * glyphW;
  canvas.height = ATLAS_ROWS * glyphH;
  ctx.font = fontDecl;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let code = FIRST_CHAR_CODE; code <= LAST_CHAR_CODE; code++) {
    const idx = code - FIRST_CHAR_CODE;
    ctx.fillText(
      String.fromCharCode(code),
      (idx % ATLAS_COLS) * glyphW + glyphW * 0.5,
      Math.floor(idx / ATLAS_COLS) * glyphH + glyphH * 0.53
    );
  }

  return { canvas, glyphW, glyphH, glyphAspect: glyphW / glyphH };
}
