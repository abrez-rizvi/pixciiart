import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { parseProjectSpec, serializeProject } from '../project/state';
import type { ProjectSpec } from '../project/types';

const MEDIA_MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif', '.mp4': 'video/mp4',
  '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.glsl': 'text/plain; charset=utf-8', '.frag': 'text/plain; charset=utf-8', '.fs': 'text/plain; charset=utf-8',
};

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  ...MEDIA_MIME,
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SSE_KEEPALIVE_MS = 25000;
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

function normPath(p: string): string {
  const n = path.normalize(p);
  return process.platform === 'win32' ? n.toLowerCase() : n;
}

function isInsideRoot(fileReal: string, rootReal: string): boolean {
  const f = normPath(fileReal);
  const r = normPath(rootReal);
  return f === r || f.startsWith(r.endsWith(path.sep) ? r : `${r}${path.sep}`);
}

function safeRealpath(target: string): string | null {
  try { return fs.realpathSync(target); } catch { return null; }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(err);
    };
    req.on('data', (chunk: Uint8Array) => {
      if (settled) return;
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) return fail(new Error('Request body exceeds 2MB limit'));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Invalid JSON request body')); }
    });
    req.on('error', fail);
  });
}

function pipeFileStream(req: http.IncomingMessage, res: http.ServerResponse, stream: fs.ReadStream): void {
  const cleanup = () => stream.destroy();
  req.once('close', cleanup);
  stream.once('error', () => {
    if (!res.headersSent) sendJson(res, 500, { error: 'Failed to read file' });
    else if (!res.writableEnded) res.end();
  });
  stream.once('close', () => req.off('close', cleanup));
  stream.pipe(res);
}

function sendFileOrHead(
  req: http.IncomingMessage, res: http.ServerResponse, status: number,
  headers: Record<string, string | number>, filePath: string, range?: { start: number; end: number }
): void {
  res.writeHead(status, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  pipeFileStream(req, res, fs.createReadStream(filePath, range));
}

export function atomicWriteUtf8(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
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
  destroy(): void;
}

export function createProjectApiHandler(options: ProjectServerOptions): ProjectApiHandler {
  const projectPath = path.resolve(options.projectPath);
  const workspaceRoot = path.resolve(options.workspaceRoot);
  const extraAllowedFiles = [...(options.extraAllowedFiles ?? [])];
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

  const writeSseAll = (raw: string) => {
    for (const client of Array.from(sseClients)) {
      if (client.writableEnded) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(raw);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const broadcastSse = (event: string, data: unknown) => {
    writeSseAll(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const refreshGlslWatchers = (spec: ProjectSpec | null) => {
    if (!autoWatch || destroyed) return;
    const desired = new Set<string>();
    const projectDir = path.dirname(projectPath);

    if (spec) {
      for (const item of spec.artboards) {
        if (item.externalSource?.kind === 'glsl') {
          const resolved = path.resolve(projectDir, item.externalSource.path);
          if (fs.existsSync(resolved)) desired.add(resolved);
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
          const prev = glslDebounceTimers.get(filePath);
          if (prev) clearTimeout(prev);
          glslDebounceTimers.set(
            filePath,
            setTimeout(() => {
              glslDebounceTimers.delete(filePath);
              if (!destroyed) broadcastSse('asset-updated', { path: filePath, rev });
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

  const commitProjectState = (spec: ProjectSpec | null, hash: string, bumpRev = false) => {
    cachedProject = spec;
    lastContentHash = hash;
    if (bumpRev) rev++;
    refreshGlslWatchers(spec);
  };

  const readProjectFromDisk = (): {
    exists: boolean;
    project: ProjectSpec | null;
    error?: string;
  } => {
    if (!fs.existsSync(projectPath)) {
      commitProjectState(null, '');
      return { exists: false, project: null };
    }
    try {
      const text = fs.readFileSync(projectPath, 'utf8');
      const parsed = parseProjectSpec(text);
      commitProjectState(parsed, sha256(text));
      return { exists: true, project: parsed };
    } catch (err) {
      return { exists: true, project: null, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const startProjectWatcher = () => {
    projectWatcher?.close();
    projectWatcher = null;
    if (!autoWatch || destroyed) return;

    const dir = path.dirname(projectPath);
    const baseName = path.basename(projectPath);
    if (!fs.existsSync(dir)) return;

    try {
      projectWatcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        if (filename && normPath(String(filename)) !== normPath(baseName)) return;
        if (projectDebounceTimer) clearTimeout(projectDebounceTimer);
        projectDebounceTimer = setTimeout(() => {
          projectDebounceTimer = null;
          if (destroyed) return;
          if (!fs.existsSync(projectPath)) {
            if (lastContentHash !== '') {
              commitProjectState(null, '', true);
              broadcastSse('project-cleared', { rev });
            }
            return;
          }
          try {
            const text = fs.readFileSync(projectPath, 'utf8');
            const hash = sha256(text);
            if (hash === lastContentHash) return;
            const parsed = parseProjectSpec(text);
            commitProjectState(parsed, hash, true);
            broadcastSse('project-updated', { rev, clientId: 'fs', projectPath, project: parsed });
          } catch (err) {
            broadcastSse('project-error', {
              error: err instanceof Error ? err.message : String(err),
              projectPath,
            });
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

  readProjectFromDisk();
  startProjectWatcher();

  const keepaliveTimer = setInterval(() => writeSseAll(': keepalive\n\n'), SSE_KEEPALIVE_MS);
  keepaliveTimer.unref?.();

  const isAllowedExternalMedia = (realFile: string): boolean => {
    const projectDir = path.dirname(projectPath);
    const projectDirReal = safeRealpath(projectDir);
    const workspaceRootReal = safeRealpath(workspaceRoot);
    if ((projectDirReal && isInsideRoot(realFile, projectDirReal)) || (workspaceRootReal && isInsideRoot(realFile, workspaceRootReal))) {
      return true;
    }

    const targetNorm = normPath(realFile);
    const matchesFile = (relOrAbs: string) => {
      const candidate = safeRealpath(path.resolve(projectDir, relOrAbs));
      return Boolean(candidate && normPath(candidate) === targetNorm);
    };
    if (extraAllowedFiles.some(matchesFile)) return true;

    const activeProj = cachedProject ?? readProjectFromDisk().project;
    return Boolean(activeProj?.artboards.some(({ externalSource: src }) =>
      src && (matchesFile(src.path) || (src.kind === 'video' && src.posterPath && matchesFile(src.posterPath)))
    ));
  };

  const serveMedia = (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const rawPath = url.searchParams.get('path');
    if (!rawPath?.trim()) return sendJson(res, 400, { error: 'Missing required "path" query parameter' });

    const resolved = path.resolve(path.dirname(projectPath), rawPath);
    const ext = path.extname(resolved).toLowerCase();
    const mime = MEDIA_MIME[ext];
    if (!mime) return sendJson(res, 403, { error: `Unsupported media file extension "${ext || '(none)'}"` });

    const realFile = safeRealpath(resolved);
    if (!realFile) return sendJson(res, 404, { error: `Media file not found: ${rawPath}` });
    if (!isAllowedExternalMedia(realFile)) return sendJson(res, 403, { error: 'Access outside allowed project/workspace roots is denied' });

    const stat = fs.statSync(realFile);
    if (!stat.isFile()) return sendJson(res, 404, { error: `Media target is not a file: ${rawPath}` });

    const totalSize = stat.size;
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    let start = 0;
    let end = totalSize - 1;
    let status = 200;

    const send416 = () => {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}`, 'Accept-Ranges': 'bytes' });
      res.end();
    };

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match || (match[1] === '' && match[2] === '') || totalSize === 0) return send416();
      if (match[1] === '') start = Math.max(0, totalSize - Number.parseInt(match[2], 10));
      else {
        start = Number.parseInt(match[1], 10);
        end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= totalSize) return send416();
      status = 206;
    }

    const headers: Record<string, string | number> = {
      'Content-Type': mime,
      'Content-Length': status === 206 ? end - start + 1 : totalSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${totalSize}` } : {}),
    };
    sendFileOrHead(req, res, status, headers, realFile, status === 206 ? { start, end } : undefined);
  };

  const serveStatic = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean => {
    if (!staticDir || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
    const rootReal = safeRealpath(staticDir);
    if (!rootReal) return false;

    let reqPath: string;
    try { reqPath = decodeURIComponent(url.pathname); }
    catch { sendJson(res, 400, { error: 'Malformed URL path' }); return true; }

    if (reqPath === '/') reqPath = '/index.html';
    const realCandidate = safeRealpath(path.resolve(rootReal, reqPath.replace(/^\/+/, '')));
    const stat = realCandidate && isInsideRoot(realCandidate, rootReal) ? fs.statSync(realCandidate) : null;
    if (!realCandidate || !stat?.isFile()) { sendJson(res, 404, { error: 'Not found' }); return true; }

    const ext = path.extname(realCandidate).toLowerCase();
    sendFileOrHead(req, res, 200, {
      'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
    }, realCandidate);
    return true;
  };

  return {
    handleRequest(req, res) {
      if (destroyed) return false;
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, exists: fs.existsSync(projectPath), projectPath, rev });
        return true;
      }

      if (pathname === '/api/project' && req.method === 'GET') {
        const result = readProjectFromDisk();
        sendJson(res, result.error ? 400 : 200, {
          ok: !result.error,
          exists: result.exists,
          rev,
          projectPath,
          ...(result.error ? { error: result.error } : { project: result.project }),
        });
        return true;
      }

      if (pathname === '/api/project' && req.method === 'PUT') {
        void (async () => {
          try {
            const rawBody = await readJsonBody(req);
            let rawProj: unknown = rawBody;
            let clientId = 'api';
            if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) && 'project' in rawBody) {
              const env = rawBody as { project: unknown; clientId?: unknown };
              rawProj = env.project;
              if (typeof env.clientId === 'string' && env.clientId.trim()) clientId = env.clientId;
            }
            const validated = parseProjectSpec(rawProj);
            const serialized = `${serializeProject(validated)}\n`;
            const nextHash = sha256(serialized);
            if (nextHash !== lastContentHash || !fs.existsSync(projectPath)) {
              atomicWriteUtf8(projectPath, serialized);
              commitProjectState(validated, nextHash, true);
              broadcastSse('project-updated', { rev, clientId, projectPath, project: validated });
            }
            sendJson(res, 200, { ok: true, rev, projectPath });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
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
        req.on('close', () => sseClients.delete(res));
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

    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearInterval(keepaliveTimer);
      if (projectDebounceTimer) clearTimeout(projectDebounceTimer);
      projectWatcher?.close();
      for (const t of glslDebounceTimers.values()) clearTimeout(t);
      glslDebounceTimers.clear();
      for (const w of glslWatchers.values()) w.close();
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
    if (!handler.handleRequest(req, res) && !res.writableEnded) {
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
            server.closeAllConnections?.();
          }),
      });
    });
  });
}
