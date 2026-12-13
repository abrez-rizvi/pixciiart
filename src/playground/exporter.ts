import type { CanvasRenderContext } from '../designs/types';
import {
  AmalgamationEngine,
  BeforeRenderInfo,
  SceneSpec,
  SharedCompositorRenderer,
  cloneSceneSpec,
  createAmalgamationEngine,
} from '../engine/index';
import { getProjectBounds } from '../project/state';
import type { ArtboardItem, ProjectSpec } from '../project/types';
import { buildExportFilename, pickSupportedWebmMimeType } from './export-utils';

export interface ExportHooks {
  designId?: string;
  renderCanvas?: (frame: CanvasRenderContext) => void;
  params?: Readonly<Record<string, number>>;
}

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

function prepareSpecWithCanvasHooks(
  baseSpec: SceneSpec,
  width: number,
  height: number,
  hooks?: ExportHooks
): { spec: SceneSpec; onBeforeRender?: (info: BeforeRenderInfo) => void } {
  const spec = cloneSceneSpec(baseSpec);
  if (!hooks?.renderCanvas) {
    return { spec };
  }

  const renderCanvas = hooks.renderCanvas;
  const export2dCanvas = document.createElement('canvas');
  export2dCanvas.width = width;
  export2dCanvas.height = height;
  const ctx = export2dCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas2D context unavailable for export');
  }
  spec.source = { type: 'media', element: export2dCanvas, flipY: true };
  const frozenParams = hooks.params ? { ...hooks.params } : {};
  const frozenPalette = { ...spec.palette };
  const onBeforeRender = (info: BeforeRenderInfo) => {
    if (export2dCanvas.width !== info.width || export2dCanvas.height !== info.height) {
      export2dCanvas.width = info.width;
      export2dCanvas.height = info.height;
    }
    renderCanvas({
      ctx,
      width: info.width,
      height: info.height,
      time: info.time,
      dt: info.dt,
      pointer: info.pointer,
      params: frozenParams,
      palette: frozenPalette,
    });
  };
  return { spec, onBeforeRender };
}

function createExportInstance(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number,
  hooks?: ExportHooks
): { canvas: HTMLCanvasElement; engine: AmalgamationEngine } {
  return createExportInstanceFromSpec(liveEngine.getSpec(), liveEngine.getTime(), width, height, hooks);
}

function createExportInstanceFromSpec(
  baseSpec: SceneSpec,
  initialTime: number,
  width: number,
  height: number,
  hooks?: ExportHooks
): { canvas: HTMLCanvasElement; engine: AmalgamationEngine } {
  const offscreenCanvas = document.createElement('canvas');
  offscreenCanvas.width = width;
  offscreenCanvas.height = height;

  const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(baseSpec, width, height, hooks);
  const exportEngine = createAmalgamationEngine(offscreenCanvas, spec, {
    fixedSize: { width, height, dpr: 1 },
    preserveDrawingBuffer: true,
    initialTime,
    releaseContextOnDestroy: true,
    onBeforeRender,
  });
  return { canvas: offscreenCanvas, engine: exportEngine };
}

export async function exportCleanPng(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number,
  hooks?: ExportHooks
): Promise<PngExportResult> {
  const { canvas, engine } = createExportInstance(liveEngine, width, height, hooks);
  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (!out || out.size === 0) {
          reject(new Error('PNG export produced an empty image buffer'));
          return;
        }
        resolve(out);
      }, 'image/png');
    });
    const filename = buildExportFilename(
      liveEngine.getSpec().view,
      width,
      height,
      'png',
      hooks?.designId
    );
    return { blob, filename, width, height };
  } finally {
    engine.destroy();
  }
}

export function exportCleanAsciiTxt(
  liveEngine: AmalgamationEngine,
  width: number,
  height: number,
  hooks?: ExportHooks
): AsciiExportResult {
  const { engine } = createExportInstance(liveEngine, width, height, hooks);
  try {
    const text = engine.captureAsciiText();
    const { cols, rows } = engine.getMetrics();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const filename = buildExportFilename(
      liveEngine.getSpec().view,
      cols,
      rows,
      'txt',
      hooks?.designId
    );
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
  onProgress?: (elapsedMs: number, durationMs: number) => void,
  hooks?: ExportHooks
): WebmExportSession {
  return startWebmExportFromSpec(
    liveEngine.getSpec(),
    liveEngine.getTime(),
    width,
    height,
    durationMs,
    onProgress,
    hooks
  );
}

export function startArtboardWebmExport(
  baseSpec: SceneSpec,
  time: number,
  width: number,
  height: number,
  durationMs = 4000,
  onProgress?: (elapsedMs: number, durationMs: number) => void,
  hooks?: ExportHooks
): WebmExportSession {
  return startWebmExportFromSpec(baseSpec, time, width, height, durationMs, onProgress, hooks);
}

export async function exportArtboardPng(
  renderer: SharedCompositorRenderer,
  baseSpec: SceneSpec,
  time: number,
  width: number,
  height: number,
  hooks?: ExportHooks
): Promise<PngExportResult> {
  const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(baseSpec, width, height, hooks);
  const blob = await renderer.renderCleanPngBlob({
    width,
    height,
    dpr: 1,
    spec,
    time,
    dt: 0,
    onBeforeRender,
  });
  const filename = buildExportFilename(spec.view, width, height, 'png', hooks?.designId);
  return { blob, filename, width, height };
}

export function exportArtboardAsciiTxt(
  renderer: SharedCompositorRenderer,
  baseSpec: SceneSpec,
  time: number,
  width: number,
  height: number,
  hooks?: ExportHooks
): AsciiExportResult {
  const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(baseSpec, width, height, hooks);
  const { text, cols, rows } = renderer.captureCleanAsciiText({
    width,
    height,
    dpr: 1,
    spec,
    time,
    dt: 0,
    onBeforeRender,
  });
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const filename = buildExportFilename(spec.view, cols, rows, 'txt', hooks?.designId);
  return { blob, text, cols, rows, filename };
}

export async function exportProjectBoardPng(
  renderer: SharedCompositorRenderer,
  project: ProjectSpec,
  time: number,
  resolveItemInput: (item: ArtboardItem) => { spec: SceneSpec; hooks?: ExportHooks },
  maxDim = 3840
): Promise<PngExportResult> {
  const bounds = getProjectBounds(project);
  const pad = 24;
  const worldW = bounds.width + pad * 2;
  const worldH = bounds.height + pad * 2;
  const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
  const outW = Math.max(160, Math.round(worldW * scale));
  const outH = Math.max(160, Math.round(worldH * scale));

  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = outW;
  boardCanvas.height = outH;
  const boardCtx = boardCanvas.getContext('2d');
  if (!boardCtx) {
    throw new Error('Canvas2D context unavailable for project board export');
  }
  boardCtx.fillStyle = '#050a11';
  boardCtx.fillRect(0, 0, outW, outH);

  const scratchCanvas = document.createElement('canvas');
  const scratchCtx = scratchCanvas.getContext('2d');
  if (!scratchCtx) {
    throw new Error('Canvas2D scratch context unavailable for project board export');
  }

  const ordered = [...project.artboards].sort((a, b) => a.zIndex - b.zIndex);
  for (const item of ordered) {
    const destW = Math.max(32, Math.round(item.width * scale));
    const destH = Math.max(32, Math.round(item.height * scale));
    const destX = Math.round((item.x - item.width * 0.5 - (bounds.left - pad)) * scale);
    const destY = Math.round((item.y - item.height * 0.5 - (bounds.top - pad)) * scale);

    const { spec: itemSpec, hooks } = resolveItemInput(item);
    const { spec, onBeforeRender } = prepareSpecWithCanvasHooks(itemSpec, destW, destH, hooks);
    renderer.renderToCanvas(scratchCanvas, scratchCtx, {
      width: destW,
      height: destH,
      dpr: 1,
      spec,
      time,
      dt: 0,
      onBeforeRender,
    });
    boardCtx.drawImage(scratchCanvas, destX, destY, destW, destH);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    boardCanvas.toBlob((out) => {
      if (!out || out.size === 0) {
        reject(new Error('Project board PNG export produced an empty buffer'));
        return;
      }
      resolve(out);
    }, 'image/png');
  });

  const filename = `pixciirt-project-board-${outW}x${outH}.png`;
  return { blob, filename, width: outW, height: outH };
}

function startWebmExportFromSpec(
  baseSpec: SceneSpec,
  time: number,
  width: number,
  height: number,
  durationMs = 4000,
  onProgress?: (elapsedMs: number, durationMs: number) => void,
  hooks?: ExportHooks
): WebmExportSession {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is unavailable in this browser');
  }
  const mimeType = pickSupportedWebmMimeType((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) {
    throw new Error('No supported WebM video codec is available in MediaRecorder');
  }

  const { canvas, engine } = createExportInstanceFromSpec(baseSpec, time, width, height, hooks);
  if (typeof canvas.captureStream !== 'function') {
    engine.destroy();
    throw new Error('HTMLCanvasElement.captureStream() is unavailable in this browser');
  }

  const stream = canvas.captureStream(30);
  const pixels = width * height;
  const videoBitsPerSecond = Math.max(2_500_000, Math.min(12_000_000, Math.round(pixels * 5.5)));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond });

  const chunks: BlobPart[] = [];
  let rafId = 0;
  let stopped = false;
  let cleanedUp = false;
  let lastNow = performance.now();
  const startedAt = lastNow;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    for (const track of stream.getTracks()) {
      track.stop();
    }
    engine.destroy();
  };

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
      cleanup();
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
        const filename = buildExportFilename(
          baseSpec.view,
          width,
          height,
          'webm',
          hooks?.designId
        );
        resolve({ blob, filename, width, height, durationMs: elapsed });
      } finally {
        cleanup();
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
      cleanup();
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
