import { AmalgamationEngine, createAmalgamationEngine } from '../engine/index';
import { buildExportFilename, pickSupportedWebmMimeType } from './export-utils';

export interface PngExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

export interface AsciiExportResult {
  blob: Blob;
  text: string;
  cols: number;
  rows: number;
  filename: string;
}

export interface WebmExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  durationMs: number;
}

export interface WebmExportSession {
  promise: Promise<WebmExportResult>;
  stop: () => void;
}

function createExportInstance(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number
): { canvas: HTMLCanvasElement; engine: AmalgamationEngine } {
  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;

  const spec = liveEngine.getSpec();
  const exportEngine = createAmalgamationEngine(offscreenCanvas, spec, {
    fixedSize: { width, height, dpr: 1 },
    preserveDrawingBuffer: true,
    initialTime: liveEngine.getTime(),
    releaseContextOnDestroy: true,
  });
  return { canvas: offscreenCanvas, engine: exportEngine };
}

export async function exportCleanPng(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number
): Promise<PngExportResult> {
  const { canvas, engine } = createExportInstance(liveEngine, width, height);
  try {
    engine.step(0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (!out || out.size === 0) {
          reject(new Error('PNG export produced an empty image buffer'));
          return;
        }
        resolve(out);
      }, 'image/png');
    });
    const filename = buildExportFilename(liveEngine.getSpec().view, width, height, 'png');
    return { blob, filename, width, height };
  } finally {
    engine.destroy();
  }
}

export function exportCleanAsciiTxt(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number
): AsciiExportResult {
  const { engine } = createExportInstance(liveEngine, width, height);
  try {
    engine.step(0);
    const text = engine.captureAsciiText();
    const { cols, rows } = engine.getMetrics();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const filename = buildExportFilename(liveEngine.getSpec().view, cols, rows, 'txt');
    return { blob, text, cols, rows, filename };
  } finally {
    engine.destroy();
  }
}

export function startCleanWebmExport(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number,
  durationMs = 4000,
  onProgress?: (elapsedMs: number, durationMs: number) => void
): WebmExportSession {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is unavailable in this browser');
  }
  const mimeType = pickSupportedWebmMimeType((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) {
    throw new Error('No supported WebM video codec is available in MediaRecorder');
  }

  const { canvas, engine } = createExportInstance(liveEngine, width, height);
  if (typeof canvas.captureStream !== 'function') {
    engine.destroy();
    throw new Error('HTMLCanvasElement.captureStream() is unavailable in this browser');
  }

  engine.step(0);
  const stream = canvas.captureStream(30);
  const pixels = width * height;
  const videoBitsPerSecond = Math.max(2_500_000, Math.min(12_000_000, Math.round(pixels * 5.5)));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });

  const chunks: BlobPart[] = [];
  let rafId = 0;
  let stopped = false;
  let lastNow = performance.now();
  const startedAt = lastNow;

  const stopRecording = () => {
    if (stopped) return;
    stopped = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // Ignore if browser disallows requestData immediately before stop
      }
      recorder.stop();
    } else if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const promise = new Promise<WebmExportResult>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      stopRecording();
      reject(new Error('WebM recording failed in MediaRecorder'));
    };

    recorder.onstop = () => {
      try {
        const elapsed = Math.max(100, Math.round(performance.now() - startedAt));
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size === 0) {
          reject(new Error('WebM export produced an empty video buffer'));
          return;
        }
        const filename = buildExportFilename(liveEngine.getSpec().view, width, height, 'webm');
        resolve({ blob, filename, width, height, durationMs: elapsed });
      } finally {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        engine.destroy();
      }
    };

    const pump = (now: number) => {
      if (stopped) return;
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      engine.step(dt);

      const elapsed = now - startedAt;
      onProgress?.(Math.min(elapsed, durationMs), durationMs);
      if (elapsed >= durationMs) {
        stopRecording();
        return;
      }
      rafId = window.requestAnimationFrame(pump);
    };

    try {
      recorder.start(250);
      rafId = window.requestAnimationFrame(pump);
    } catch (err) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      engine.destroy();
      reject(err);
    }
  });

  return {
    promise,
    stop: stopRecording,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
