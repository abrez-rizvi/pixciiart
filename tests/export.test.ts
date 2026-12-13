import { describe, expect, it } from 'vitest';
import { rgbaBufferToAsciiText } from '../src/engine/ascii-export';
import {
  buildExportFilename,
  pickSupportedWebmMimeType,
  resolveExportDimensions,
} from '../src/playground/export-utils';

describe('Export utilities & ASCII text readback', () => {
  it('resolves asset, preset, and custom export dimensions with validation', () => {
    expect(resolveExportDimensions('asset', 1091, 755)).toEqual({ width: 1091, height: 755 });
    expect(resolveExportDimensions('1280x720', 500, 500)).toEqual({ width: 1280, height: 720 });
    expect(resolveExportDimensions('1920x1080', 500, 500)).toEqual({ width: 1920, height: 1080 });
    expect(resolveExportDimensions('1080x1080', 500, 500)).toEqual({ width: 1080, height: 1080 });
    expect(resolveExportDimensions('custom', 500, 500, 800, 600)).toEqual({
      width: 800,
      height: 600,
    });

    expect(() => resolveExportDimensions('custom', 500, 500, 100, 600)).toThrow();
    expect(() => resolveExportDimensions('custom', 500, 500, 800.5, 600)).toThrow();
    expect(() => resolveExportDimensions('custom', 500, 500, Number.NaN, 600)).toThrow();
  });

  it('builds consistent filenames and selects supported WebM codecs', () => {
    expect(buildExportFilename('amalgamation', 1091, 755, 'png')).toBe(
      'pixciirt-amalgamation-1091x755.png'
    );
    expect(buildExportFilename('crt', 1920, 1080, 'webm', 'pulse-rings')).toBe(
      'pixciirt-pulse-rings-crt-1920x1080.webm'
    );
    expect(buildExportFilename('ascii', 120, 60, 'txt')).toBe('pixciirt-ascii-120x60.txt');

    expect(pickSupportedWebmMimeType((m) => m === 'video/webm;codecs=vp8')).toBe(
      'video/webm;codecs=vp8'
    );
    expect(pickSupportedWebmMimeType(() => false)).toBeNull();
  });

  it('flips WebGL bottom-up rows to top-down ASCII text and maps luminance + directional edges', () => {
    // 5x3 grid, bottom-up GL rows:
    // glRow 0 (bottom of image) = dark void
    // glRow 1 (middle)          = bright core at center col 2, flanked by medium edges
    // glRow 2 (top of image)    = bright solid bar across cols 0..4
    const cols = 5;
    const rows = 3;
    const pixels = new Uint8Array(cols * rows * 4);

    const setPx = (col: number, glRow: number, r: number, g: number, b: number, a = 0) => {
      const idx = (glRow * cols + col) * 4;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = a;
    };

    // glRow 2 -> top ASCII line (row 0): full white-mint brightness
    for (let c = 0; c < cols; c++) {
      setPx(c, 2, 240, 255, 255, 255);
    }
    // glRow 1 -> middle ASCII line (row 1): bright peak only at col 2
    setPx(2, 1, 240, 255, 255, 255);
    // glRow 0 -> bottom ASCII line (row 2): dark background
    for (let c = 0; c < cols; c++) {
      setPx(c, 0, 3, 7, 12, 0);
    }

    const txt = rgbaBufferToAsciiText(pixels, cols, rows, {
      ramp: '@WMB8SX=-:.',
      edgeThreshold: 0.9,
      flickerRate: 0,
      flickerAmount: 0,
      dustAmount: 0,
      backgroundHex: '#03070c',
      time: 0,
    });

    const lines = txt.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('@@@@@');
    expect(lines[1]).toBe('  @  ');
    expect(lines[2]).toBe('     ');
  });

  it('emits directional contour characters (/ \\ | -) on sharp luminance gradients', () => {
    const cols = 5;
    const rows = 5;
    const pixels = new Uint8Array(cols * rows * 4);

    // Vertical bright wall on cols 3..4 (top-down), dark on cols 0..1 -> col 2 sees horizontal gradient => '|'
    for (let glRow = 0; glRow < rows; glRow++) {
      for (let col = 0; col < cols; col++) {
        const idx = (glRow * cols + col) * 4;
        if (col >= 3) {
          pixels[idx] = 200;
          pixels[idx + 1] = 250;
          pixels[idx + 2] = 240;
          pixels[idx + 3] = 220;
        } else if (col === 2) {
          // Medium density edge cell (inside 0.065..0.64)
          pixels[idx] = 80;
          pixels[idx + 1] = 120;
          pixels[idx + 2] = 110;
          pixels[idx + 3] = 90;
        }
      }
    }

    const txt = rgbaBufferToAsciiText(pixels, cols, rows, {
      ramp: '@WMB8SX=-:.',
      edgeThreshold: 0.14,
      flickerRate: 0,
      flickerAmount: 0,
      dustAmount: 0,
      backgroundHex: '#03070c',
      time: 0,
    });

    const lines = txt.split('\n');
    expect(lines[2][2]).toBe('|');
  });
});
