import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { parseProjectSpec, serializeProject } from '../project/state';
import type { ProjectSpec } from '../project/types';

const MEDIA_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.glsl': 'text/plain; charset=utf-8',
  '.frag': 'text/plain; charset=utf-8',
  '.fs': 'text/plain; charset=utf-8',
};

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SSE_KEEPALIVE_MS = 25000;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normPath(p: string): string {
  const normalized = path.normalize(p);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isInsideRoot(fileReal: string, rootReal: string): boolean {
  const f = normPath(fileReal);
  const r = normPath(rootReal);
  if (f === r) return true;
  const prefix = r.endsWith(path.sep) ? r : `${r}${path.sep}`;
  return f.startsWith(prefix);
}

function safeRealpath(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    req.on('data', (chunk: Uint8Array) => {
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 2MB limit'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', (err: Error) => reject(err));
  });
}

function atomicWriteUtf8(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    try {
      fs.renameSync(tmpPath, filePath);
    } catch {
      fs.writeFileSync(filePath, content, 'utf8');
    }
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup errors on temp file
      }
    }
  }
}

export interface ProjectServerOptions {
  projectPath: string;
  workspaceRoot: string;
  extraAllowedFiles?: readonly string[];
  staticDir?: string;
  autoWatch?: boolean;
}

export interface ProjectApiHandler {
  handleRequest(req: http.IncomingMessage, res: http.ServerResponse): boolean;
  setProjectPath(nextProjectPath: string): void;
  setExtraAllowedFiles(files: readonly string[]): void;
  destroy(): void;
}

export function createProjectApiHandler(options: ProjectServerOptions): ProjectApiHandler {
  let projectPath = path.resolve(options.projectPath);
  let workspaceRoot = path.resolve(options.workspaceRoot);
  let extraAllowedFiles = [...(options.extraAllowedFiles ?? [])];
  const staticDir = options.staticDir ? path.resolve(options.staticDir) : undefined;
  const autoWatch = options.autoWatch ?? true;

  let rev = 1;
  let lastContentHash = '';
  let cachedProject: ProjectSpec | null = null;
  let destroyed = false;

  const sseClients = new Set<http.ServerResponse>();
  let projectWatcher: fs.FSWatcher | null = null;
  let projectDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  const glslWatchers = new Map<string, fs.FSWatcher>();
  const glslDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const broadcastSse = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of Array.from(sseClients)) {
      if (client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const refreshGlslWatchers = (spec: ProjectSpec | null) => {
    if (!autoWatch || destroyed) return;
    const desired = new Set<string>();
    const projectDir = path.dirname(projectPath);

    if (spec) {
      for (const item of spec.artboards) {
        if (item.externalSource?.kind === 'glsl') {
          const resolved = path.resolve(projectDir, item.externalSource.path);
          if (fs.existsSync(resolved)) {
            desired.add(resolved);
          }
        }
      }
    }

    for (const [watchedPath, watcher] of Array.from(glslWatchers.entries())) {
      if (!desired.has(watchedPath)) {
        watcher.close();
        glslWatchers.delete(watchedPath);
      }
    }

    for (const filePath of desired) {
      if (glslWatchers.has(filePath)) continue;
      try {
        const w = fs.watch(filePath, { persistent: false }, () => {
          const existingTimer = glslDebounceTimers.get(filePath);
          if (existingTimer) clearTimeout(existingTimer);
          glslDebounceTimers.set(
            filePath,
            setTimeout(() => {
              glslDebounceTimers.delete(filePath);
              if (!destroyed) {
                broadcastSse('asset-updated', { path: filePath, rev });
              }
            }, 60)
          );
        });
        w.on('error', () => {
          w.close();
          glslWatchers.delete(filePath);
        });
        glslWatchers.set(filePath, w);
      } catch {
        // Ignore non-watchable files
      }
    }
  };

  const readProjectFromDisk = (): {
    exists: boolean;
    project: ProjectSpec | null;
    rawHash: string;
    error?: string;
  } => {
    if (!fs.existsSync(projectPath)) {
      cachedProject = null;
      lastContentHash = '';
      refreshGlslWatchers(null);
      return { exists: false, project: null, rawHash: '' };
    }
    try {
      const text = fs.readFileSync(projectPath, 'utf8');
      const parsed = parseProjectSpec(text);
      const hash = sha256(text);
      cachedProject = parsed;
      lastContentHash = hash;
      refreshGlslWatchers(parsed);
      return { exists: true, project: parsed, rawHash: hash };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { exists: true, project: null, rawHash: '', error: message };
    }
  };

  const startProjectWatcher = () => {
    if (projectWatcher) {
      projectWatcher.close();
      projectWatcher = null;
    }
    if (!autoWatch || destroyed) return;

    const dir = path.dirname(projectPath);
    const baseName = path.basename(projectPath);
    if (!fs.existsSync(dir)) return;

    try {
      projectWatcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        if (filename && normPath(String(filename)) !== normPath(baseName)) {
          return;
        }
        if (projectDebounceTimer) clearTimeout(projectDebounceTimer);
        projectDebounceTimer = setTimeout(() => {
          projectDebounceTimer = null;
          if (destroyed) return;
          if (!fs.existsSync(projectPath)) {
            if (lastContentHash !== '') {
              lastContentHash = '';
              cachedProject = null;
              rev++;
              refreshGlslWatchers(null);
              broadcastSse('project-cleared', { rev });
            }
            return;
          }
          try {
            const text = fs.readFileSync(projectPath, 'utf8');
            const hash = sha256(text);
            if (hash === lastContentHash) return;
            const parsed = parseProjectSpec(text);
            lastContentHash = hash;
            cachedProject = parsed;
            rev++;
            refreshGlslWatchers(parsed);
            broadcastSse('project-updated', {
              rev,
              clientId: 'fs',
              projectPath,
              project: parsed,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            broadcastSse('project-error', { error: message, projectPath });
          }
        }, 60);
      });
      projectWatcher.on('error', () => {
        projectWatcher?.close();
        projectWatcher = null;
      });
    } catch {
      // Directory watch unavailable
    }
  };

  // Seed initial state cleanly
  readProjectFromDisk();
  startProjectWatcher();

  const keepaliveTimer = setInterval(() => {
    for (const client of Array.from(sseClients)) {
      if (client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, SSE_KEEPALIVE_MS);
  if (typeof (keepaliveTimer as unknown as { unref?: () => void }).unref === 'function') {
    (keepaliveTimer as unknown as { unref: () => void }).unref();
  }

  const isAllowedExternalMedia = (realFile: string): boolean => {
    const projectDirReal = safeRealpath(path.dirname(projectPath));
    const workspaceRootReal = safeRealpath(workspaceRoot);

    if (projectDirReal && isInsideRoot(realFile, projectDirReal)) return true;
    if (workspaceRootReal && isInsideRoot(realFile, workspaceRootReal)) return true;

    const projectDir = path.dirname(projectPath);
    for (const extra of extraAllowedFiles) {
      const extraReal = safeRealpath(path.resolve(projectDir, extra));
      if (extraReal && normPath(extraReal) === normPath(realFile)) return true;
    }

    const activeProj = cachedProject ?? readProjectFromDisk().project;
    if (activeProj) {
      for (const item of activeProj.artboards) {
        const src = item.externalSource;
        if (!src) continue;
        const srcReal = safeRealpath(path.resolve(projectDir, src.path));
        if (srcReal && normPath(srcReal) === normPath(realFile)) return true;
        if (src.kind === 'video' && src.posterPath) {
          const posterReal = safeRealpath(path.resolve(projectDir, src.posterPath));
          if (posterReal && normPath(posterReal) === normPath(realFile)) return true;
        }
      }
    }

    return false;
  };

  const serveMedia = (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const rawPath = url.searchParams.get('path');
    if (!rawPath || !rawPath.trim()) {
      sendJson(res, 400, { error: 'Missing required "path" query parameter' });
      return;
    }

    const projectDir = path.dirname(projectPath);
    const resolved = path.resolve(projectDir, rawPath);
    const ext = path.extname(resolved).toLowerCase();
    const mime = MEDIA_MIME_TYPES[ext];
    if (!mime) {
      sendJson(res, 403, { error: `Unsupported media file extension "${ext || '(none)'}"` });
      return;
    }

    if (!fs.existsSync(resolved)) {
      sendJson(res, 404, { error: `Media file not found: ${rawPath}` });
      return;
    }

    const realFile = safeRealpath(resolved);
    if (!realFile) {
      sendJson(res, 404, { error: `Unable to resolve media file: ${rawPath}` });
      return;
    }

    if (!isAllowedExternalMedia(realFile)) {
      sendJson(res, 403, { error: 'Access outside allowed project/workspace roots is denied' });
      return;
    }

    const stat = fs.statSync(realFile);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: `Media target is not a file: ${rawPath}` });
      return;
    }

    const totalSize = stat.size;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match || (match[1] === '' && match[2] === '') || totalSize === 0) {
        res.writeHead(416, {
          'Content-Range': `bytes */${totalSize}`,
          'Accept-Ranges': 'bytes',
        });
        res.end();
        return;
      }

      let start: number;
      let end: number;
      if (match[1] === '') {
        const suffixLen = Number.parseInt(match[2], 10);
        start = Math.max(0, totalSize - suffixLen);
        end = totalSize - 1;
      } else {
        start = Number.parseInt(match[1], 10);
        end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= totalSize) {
        res.writeHead(416, {
          'Content-Range': `bytes */${totalSize}`,
          'Accept-Ranges': 'bytes',
        });
        res.end();
        return;
      }

      res.writeHead(206, {
        'Content-Type': mime,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(realFile, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': totalSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(realFile).pipe(res);
  };

  const serveStatic = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean => {
    if (!staticDir) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;

    const rootReal = safeRealpath(staticDir);
    if (!rootReal) return false;

    let reqPath = decodeURIComponent(url.pathname);
    if (reqPath === '/') reqPath = '/index.html';
    const relative = reqPath.replace(/^\/+/, '');
    const candidate = path.resolve(rootReal, relative);
    const realCandidate = safeRealpath(candidate);

    if (!realCandidate || !isInsideRoot(realCandidate, rootReal) || !fs.statSync(realCandidate).isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return true;
    }

    const ext = path.extname(realCandidate).toLowerCase();
    const mime = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
    const stat = fs.statSync(realCandidate);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    fs.createReadStream(realCandidate).pipe(res);
    return true;
  };

  return {
    handleRequest(req, res) {
      if (destroyed) return false;
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          exists: fs.existsSync(projectPath),
          projectPath,
          rev,
        });
        return true;
      }

      if (pathname === '/api/project' && req.method === 'GET') {
        const result = readProjectFromDisk();
        if (result.error) {
          sendJson(res, 400, {
            ok: false,
            exists: result.exists,
            rev,
            projectPath,
            error: result.error,
          });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          exists: result.exists,
          rev,
          projectPath,
          project: result.project,
        });
        return true;
      }

      if (pathname === '/api/project' && req.method === 'PUT') {
        void (async () => {
          try {
            const rawBody = await readJsonBody(req);
            let rawProj: unknown = rawBody;
            let clientId = 'api';
            if (
              rawBody &&
              typeof rawBody === 'object' &&
              !Array.isArray(rawBody) &&
              'project' in rawBody
            ) {
              const envelope = rawBody as { project: unknown; clientId?: unknown };
              rawProj = envelope.project;
              if (typeof envelope.clientId === 'string' && envelope.clientId.trim()) {
                clientId = envelope.clientId;
              }
            }
            const validated = parseProjectSpec(rawProj);
            const serialized = `${serializeProject(validated)}\n`;
            const nextHash = sha256(serialized);
            if (nextHash !== lastContentHash || !fs.existsSync(projectPath)) {
              atomicWriteUtf8(projectPath, serialized);
              lastContentHash = nextHash;
              cachedProject = validated;
              rev++;
              refreshGlslWatchers(validated);
              broadcastSse('project-updated', {
                rev,
                clientId,
                projectPath,
                project: validated,
              });
            }
            sendJson(res, 200, { ok: true, rev, projectPath });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            sendJson(res, 400, { ok: false, error: message });
          }
        })();
        return true;
      }

      if (pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        sseClients.add(res);
        res.write(`event: hello\ndata: ${JSON.stringify({ rev, projectPath })}\n\n`);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return true;
      }

      if (pathname === '/api/media' && (req.method === 'GET' || req.method === 'HEAD')) {
        serveMedia(req, res, url);
        return true;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
        return true;
      }

      return serveStatic(req, res, url);
    },

    setProjectPath(nextProjectPath) {
      projectPath = path.resolve(nextProjectPath);
      readProjectFromDisk();
      startProjectWatcher();
    },

    setExtraAllowedFiles(files) {
      extraAllowedFiles = [...files];
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearInterval(keepaliveTimer);
      if (projectDebounceTimer) {
        clearTimeout(projectDebounceTimer);
        projectDebounceTimer = null;
      }
      if (projectWatcher) {
        projectWatcher.close();
        projectWatcher = null;
      }
      for (const t of glslDebounceTimers.values()) {
        clearTimeout(t);
      }
      glslDebounceTimers.clear();
      for (const w of glslWatchers.values()) {
        w.close();
      }
      glslWatchers.clear();
      for (const client of Array.from(sseClients)) {
        try {
          client.end();
        } catch {
          // Ignore close errors
        }
      }
      sseClients.clear();
    },
  };
}

export interface StandaloneServerHandle {
  url: string;
  port: number;
  handler: ProjectApiHandler;
  close(): Promise<void>;
}

export function startStandaloneProjectServer(
  options: ProjectServerOptions & { host?: string; port?: number }
): Promise<StandaloneServerHandle> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 5173;
  const handler = createProjectApiHandler(options);

  const server = http.createServer((req, res) => {
    const handled = handler.handleRequest(req, res);
    if (!handled && !res.writableEnded) {
      sendJson(res, 404, { error: 'Not found' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', (err) => {
      handler.destroy();
      reject(err);
    });
    server.listen(port, host, () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        url: `http://${host}:${boundPort}`,
        port: boundPort,
        handler,
        close: () =>
          new Promise((done) => {
            handler.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}
