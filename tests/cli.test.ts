import { describe, expect, it } from 'vitest';
import {
  CliUsageError,
  classifyTarget,
  getNumberFlag,
  getRepeatedFlag,
  getStringFlag,
  parseCliArgs,
  parseKeyValueAssignment,
  parseSizeFlag,
} from '../src/cli/args';
import { buildCliSchemaDocument } from '../src/cli/catalog';
import { buildFfmpegArgs } from '../src/cli/ffmpeg';

describe('pixciirt CLI argument parsing, schema & ffmpeg args', () => {
  it('parses commands, aliases, repeatable flags, and --json', () => {
    const parsed = parseCliArgs([
      'render',
      'event-horizon',
      '--style',
      'ascii',
      '--size',
      '1080x1080',
      '-t',
      '3.5',
      '--param',
      'u_spin=2.1',
      '--set',
      'crt.bloomStrength=1.4',
      '--set',
      'palette.cyan=#00ffcc',
      '-o',
      'out/horizon.mp4',
      '--audio',
      '--json',
    ]);

    expect(parsed.command).toBe('render');
    expect(parsed.positionals).toEqual(['event-horizon']);
    expect(parsed.json).toBe(true);
    expect(getStringFlag(parsed.flags, 'view')).toBe('ascii');
    expect(getStringFlag(parsed.flags, 'out')).toBe('out/horizon.mp4');
    expect(getNumberFlag(parsed.flags, 'time', { min: 0 })).toBe(3.5);
    expect(parsed.flags.audio).toBe(true);
    expect(getRepeatedFlag(parsed.flags, 'param')).toEqual(['u_spin=2.1']);
    expect(getRepeatedFlag(parsed.flags, 'set')).toEqual([
      'crt.bloomStrength=1.4',
      'palette.cyan=#00ffcc',
    ]);
  });

  it('validates size, key=value, target types, and throws CliUsageError on malformed inputs', () => {
    expect(parseSizeFlag('1280x720')).toEqual({ width: 1280, height: 720 });
    expect(parseSizeFlag('1080×1920')).toEqual({ width: 1080, height: 1920 });
    expect(() => parseSizeFlag('64x64')).toThrow(CliUsageError);
    expect(() => parseSizeFlag('bad')).toThrow(CliUsageError);

    expect(parseKeyValueAssignment('crt.scanlines=0.5', 'set')).toEqual({
      key: 'crt.scanlines',
      value: '0.5',
    });
    expect(() => parseKeyValueAssignment('missing-equals', 'set')).toThrow(CliUsageError);

    expect(classifyTarget('project.json')).toBe('project');
    expect(classifyTarget('assets/foo~2.jpg')).toBe('image');
    expect(classifyTarget('clips/firewatch.mp4')).toBe('video');
    expect(classifyTarget('shaders/tunnel.glsl')).toBe('glsl');
    expect(classifyTarget('event-horizon')).toBe('design');

    expect(() => parseCliArgs(['unknown-cmd'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['render', '--bogus'])).toThrow(CliUsageError);

    const neg = parseCliArgs(['set', 'art-1', '--x', '-200', '--y', '-150.5']);
    expect(neg.command).toBe('set');
    expect(neg.positionals).toEqual(['art-1']);
    expect(getNumberFlag(neg.flags, 'x')).toBe(-200);
    expect(getNumberFlag(neg.flags, 'y')).toBe(-150.5);

    expect(
      getStringFlag(parseCliArgs(['render', '--view', 'crt', '--style', 'ascii']).flags, 'view')
    ).toBe('ascii');
    expect(
      getStringFlag(parseCliArgs(['render', '--style', 'ascii', '--view', 'crt']).flags, 'view')
    ).toBe('crt');
  });

  it('builds valid ffmpeg argument arrays for MP4, WebM, and GIF', () => {
    const mp4 = buildFfmpegArgs({
      outputPath: 'out.mp4',
      format: 'mp4',
      fps: 30,
      audioSourcePath: 'clip.mp4',
    });
    expect(mp4).toContain('libx264');
    expect(mp4).toContain('yuv420p');
    expect(mp4).toContain('-map');
    expect(mp4).toContain('aac');

    const webm = buildFfmpegArgs({
      outputPath: 'out.webm',
      format: 'webm',
      fps: 24,
    });
    expect(webm).toContain('libvpx-vp9');
    expect(webm).not.toContain('-map');

    const gif = buildFfmpegArgs({
      outputPath: 'out.gif',
      format: 'gif',
      fps: 15,
    });
    expect(gif.join(' ')).toContain('palettegen');
    expect(gif.join(' ')).toContain('paletteuse');
  });

  it('exposes complete schema metadata synced with engine spec rules', () => {
    const doc = buildCliSchemaDocument();
    expect(doc.schemaVersion).toBe(1);
    expect(doc.views).toEqual(['amalgamation', 'ascii', 'pixel', 'crt', 'spiderverse']);
    expect(doc.styles.some((s) => s.id === 'spiderverse')).toBe(true);
    expect(doc.specDefaults.styles.spiderverse.halftoneStrength).toBe(0.78);
    expect(doc.specRules.crt.bloomStrength).toEqual([0, 2.5]);
    expect(doc.commands).toContain('render');
    expect(doc.commands).toContain('validate');
  });
});
