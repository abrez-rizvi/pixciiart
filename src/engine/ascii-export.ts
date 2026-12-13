import { hexToRgbFloat } from './types';

export interface AsciiTextOptions {
  ramp: string;
  edgeThreshold: number;
  flickerRate: number;
  flickerAmount: number;
  dustAmount: number;
  backgroundHex: string;
  time: number;
}

const DUST_CHARS = ['.', ',', ':', ';', "'", '*', '+'] as const;
const DUST_THRESHOLDS = [0.28, 0.48, 0.62, 0.74, 0.84, 0.93] as const;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const fract = (x: number) => x - Math.floor(x);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash21(x: number, y: number): number {
  const px = fract(x * 127.1);
  const py = fract(y * 311.7);
  const d = px * (px + 19.19) + py * (py + 19.19);
  return fract((px + d) * (py + d));
}

function pickDustChar(h: number): string {
  const r = fract(h * 17.31);
  for (let i = 0; i < DUST_THRESHOLDS.length; i++) {
    if (r < DUST_THRESHOLDS[i]) return DUST_CHARS[i];
  }
  return DUST_CHARS[6];
}

export function rgbaBufferToAsciiText(
  pixels: Uint8Array,
  cols: number,
  rows: number,
  options: AsciiTextOptions
): string {
  const safeCols = Math.max(1, Math.floor(cols));
  const safeRows = Math.max(1, Math.floor(rows));
  const [bgR, bgG, bgB] = hexToRgbFloat(options.backgroundHex);
  const ramp = options.ramp.length >= 2 ? options.ramp : '@WMB8SX=-:.';

  const lums = new Float32Array(safeCols * safeRows);
  for (let row = 0; row < safeRows; row++) {
    const glRow = safeRows - 1 - row;
    for (let col = 0; col < safeCols; col++) {
      const idx = (glRow * safeCols + col) * 4;
      const l =
        Math.max(0, (pixels[idx] ?? 0) / 255 - bgR) * 0.24 +
        Math.max(0, (pixels[idx + 1] ?? 0) / 255 - bgG) * 0.64 +
        Math.max(0, (pixels[idx + 2] ?? 0) / 255 - bgB) * 0.12;
      lums[row * safeCols + col] = clamp(Math.max(l * 0.92, ((pixels[idx + 3] ?? 0) / 255) * 0.95), 0, 1.25);
    }
  }

  const sampleLum = (c: number, r: number) => lums[clamp(r, 0, safeRows - 1) * safeCols + clamp(c, 0, safeCols - 1)];
  const tStep = options.flickerRate > 0.01 ? Math.floor(options.time * options.flickerRate) : 0;
  const flickerOffset = tStep * 0.13;
  const dustOffset = Math.floor(tStep * 0.4) * 0.37 + 19.4;
  const lines: string[] = new Array(safeRows);

  for (let row = 0; row < safeRows; row++) {
    let line = '';
    for (let col = 0; col < safeCols; col++) {
      const lumC = lums[row * safeCols + col];
      const gx = sampleLum(col + 1, row) - sampleLum(col - 1, row);
      const gy = sampleLum(col, row + 1) - sampleLum(col, row - 1);
      const gradMag = Math.hypot(gx, gy);
      const activeBody = smoothstep(0.055, 0.85, lumC);
      const density = clamp(
        activeBody + (hash21(col + flickerOffset, row + flickerOffset) - 0.5) * options.flickerAmount * smoothstep(0.05, 0.5, lumC),
        0,
        1
      );

      let ch = ' ';
      if (density < 0.065) {
        const dustProb = smoothstep(0.014, 0.075, lumC) * options.dustAmount * 0.34;
        const dustHash = hash21(col + dustOffset, row + dustOffset);
        if (dustHash < dustProb) ch = pickDustChar(dustHash * 31.7);
      } else if (gradMag > options.edgeThreshold && density < 0.64) {
        const ax = Math.abs(gy);
        const ay = Math.abs(gx);
        ch = ax > ay * 2.1 ? '-' : ay > ax * 2.1 ? '|' : -gy * gx < 0 ? '/' : '\\';
      } else {
        ch = ramp[clamp(Math.round((1 - density) * (ramp.length - 1)), 0, ramp.length - 1)];
      }
      line += ch;
    }
    lines[row] = line;
  }
  return lines.join('\n');
}
