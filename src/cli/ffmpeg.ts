import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface ProbedMediaInfo {
  width: number;
  height: number;
  duration: number;
  hasAudio: boolean;
}

export function probeMediaWithFfprobe(filePath: string): ProbedMediaInfo | null {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8', windowsHide: true }
  );
  if (res.status !== 0 || !res.stdout) return null;

  try {
    const parsed = JSON.parse(res.stdout) as {
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        duration?: string;
      }>;
      format?: { duration?: string };
    };
    const streams = parsed.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    if (!videoStream || !videoStream.width || !videoStream.height) return null;
    const rawDur = Number(videoStream.duration ?? parsed.format?.duration ?? 0);
    return {
      width: videoStream.width,
      height: videoStream.height,
      duration: Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0,
      hasAudio: streams.some((s) => s.codec_type === 'audio'),
    };
  } catch {
    return null;
  }
}

export type AnimatedFormat = 'mp4' | 'webm' | 'gif';

export interface VideoEncoderOptions {
  outputPath: string;
  format: AnimatedFormat;
  fps: number;
  audioSourcePath?: string;
}

export interface VideoEncoderPipe {
  writeFrame(pngBytes: Uint8Array): Promise<void>;
  finish(): Promise<void>;
  abort(): void;
}

export function buildFfmpegArgs(options: VideoEncoderOptions): string[] {
  const args: string[] = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-vcodec',
    'png',
    '-framerate',
    String(options.fps),
    '-i',
    'pipe:0',
  ];

  const hasAudioInput =
    Boolean(options.audioSourcePath) &&
    (options.format === 'mp4' || options.format === 'webm');

  if (hasAudioInput && options.audioSourcePath) {
    args.push('-i', options.audioSourcePath);
  }

  const evenPadFilter = 'pad=ceil(iw/2)*2:ceil(ih/2)*2:color=#03070c';

  if (options.format === 'mp4') {
    args.push(
      '-vf',
      evenPadFilter,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-preset',
      'medium',
      '-movflags',
      '+faststart'
    );
    if (hasAudioInput) {
      args.push('-map', '0:v:0', '-map', '1:a:0?', '-c:a', 'aac', '-b:a', '192k', '-shortest');
    }
  } else if (options.format === 'webm') {
    args.push(
      '-vf',
      evenPadFilter,
      '-c:v',
      'libvpx-vp9',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '28',
      '-b:v',
      '0',
      '-deadline',
      'realtime',
      '-cpu-used',
      '4'
    );
    if (hasAudioInput) {
      args.push('-map', '0:v:0', '-map', '1:a:0?', '-c:a', 'libopus', '-b:a', '160k', '-shortest');
    }
  } else {
    args.push(
      '-vf',
      'split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3'
    );
  }

  args.push(options.outputPath);
  return args;
}

export function createVideoEncoderPipe(options: VideoEncoderOptions): VideoEncoderPipe {
  const outDir = path.dirname(path.resolve(options.outputPath));
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const args = buildFfmpegArgs(options);
  const child = spawn('ffmpeg', args, {
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  });

  let stderr = '';
  child.stderr?.on('data', (chunk: string | Uint8Array) => {
    stderr += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
  });

  let exitedError: Error | null = null;
  const exitPromise = new Promise<void>((resolve, reject) => {
    child.once('error', (err: Error) => {
      exitedError = new Error(
        `Failed to launch ffmpeg: ${err.message}. Ensure ffmpeg is installed and on PATH.`
      );
      reject(exitedError);
    });
    child.once('exit', (code: number | null) => {
      if (code === 0) {
        resolve();
      } else {
        exitedError = new Error(
          `ffmpeg exited with code ${code}${stderr ? `: ${stderr.trim()}` : ''}`
        );
        reject(exitedError);
      }
    });
  });

  return {
    async writeFrame(pngBytes) {
      if (exitedError) throw exitedError;
      const stdin = child.stdin;
      if (!stdin || stdin.destroyed) {
        throw exitedError ?? new Error('ffmpeg stdin closed unexpectedly');
      }
      const ok = stdin.write(pngBytes);
      if (!ok) {
        await new Promise<void>((resolve, reject) => {
          const onDrain = () => {
            cleanup();
            resolve();
          };
          const onErr = (err: Error) => {
            cleanup();
            reject(err);
          };
          const cleanup = () => {
            stdin.off('drain', onDrain);
            stdin.off('error', onErr);
          };
          stdin.on('drain', onDrain);
          stdin.on('error', onErr);
        });
      }
    },

    async finish() {
      const stdin = child.stdin;
      if (stdin && !stdin.destroyed) {
        await new Promise<void>((resolve) => stdin.end(() => resolve()));
      }
      await exitPromise;
    },

    abort() {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill error
      }
    },
  };
}
