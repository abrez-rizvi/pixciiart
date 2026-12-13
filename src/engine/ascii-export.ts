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

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash21(x: number, y: number): number {
  const px = fract(x * 127.1);
  const py = fract(y * 311.7);
  const d = px * (px + 19.19) + py * (py + 19.19);
  return fract((px + d) * (py + d));
}

function pickDustChar(h: number): string {
  const r = fract(h * 17.31);
  if (r < 0.28) return DUST_CHARS[0];
  if (r < 0.48) return DUST_CHARS[1];
  if (r < 0.62) return DUST_CHARS[2];
  if (r < 0.74) return DUST_CHARS[3];
  if (r < 0.84) return DUST_CHARS[4];
  if (r < 0.93) return DUST_CHARS[5];
  return DUST_CHARS[6];
}

/**
 * Converts a bottom-up WebGL RGBA8 buffer (cols x rows) into top-down plain-text ASCII art,
 * mirroring the luminance ramp, directional contours (/ \ | -), and dust logic of asciiMap.frag.glsl.
 */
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
      const r = (pixels[idx] ?? 0) / 255;
      const g = (pixels[idx + 1] ?? 0) / 255;
      const b = (pixels[idx + 2] ?? 0) / 255;
      const a = (pixels[idx + 3] ?? 0) / 255;

      const relR = Math.max(0, r - bgR);
      const relG = Math.max(0, g - bgG);
      const relB = Math.max(0, b - bgB);
      const l = relR * 0.24 + relG * 0.64 + relB * 0.12;
      lums[row * safeCols + col] = clamp(Math.max(l * 0.92, a * 0.95), 0, 1.25);
    }
  }

  const sampleLum = (c: number, r: number): number => {
    const cc = clamp(c, 0, safeCols - 1);
    const rr = clamp(r, 0, safeRows - 1);
    return lums[rr * safeCols + cc];
  };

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

      const cellNoise = hash21(col + flickerOffset, row + flickerOffset);
      const activeBody = smoothstep(0.055, 0.85, lumC);
      const density = clamp(
        activeBody + (cellNoise - 0.5) * options.flickerAmount * smoothstep(0.05, 0.5, lumC),
        0,
        1
      );

      let ch = ' ';
      if (density < 0.065) {
        const dustProb = smoothstep(0.014, 0.075, lumC) * options.dustAmount * 0.34;
        const dustHash = hash21(col + dustOffset, row + dustOffset);
        if (dustHash < dustProb) {
          ch = pickDustChar(dustHash * 31.7);
        }
      } else if (gradMag > options.edgeThreshold && density < 0.64) {
        const tangX = -gy;
        const tangY = gx;
        const ax = Math.abs(tangX);
        const ay = Math.abs(tangY);
        if (ax > ay * 2.1) {
          ch = '-';
        } else if (ay > ax * 2.1) {
          ch = '|';
        } else if (tangX * tangY < 0) {
          ch = '/';
        } else {
          ch = '\\';
        }
      } else {
        const rampPos = (1 - clamp(density, 0, 1)) * (ramp.length - 1);
        const rampIdx = clamp(Math.round(rampPos), 0, ramp.length - 1);
        ch = ramp[rampIdx];
      }

      line += ch;
    }
    lines[row] = line;
  }

  return lines.join('\n');
}
