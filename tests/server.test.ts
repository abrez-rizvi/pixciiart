import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getDefaultDesign } from '../src/designs/registry';
import { createSingleArtboardProject, serializeProject } from '../src/project/state';
import { startStandaloneProjectServer } from '../src/server/project-server';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixciirt-srv-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Ignore cleanup errors
    }
  }
});

describe('Project API server & external media serving', () => {
  it('supports GET/PUT project persistence and SSE broadcast notifications', async () => {
    const dir = makeTempDir();
    const projectPath = path.join(dir, 'project.json');
    const server = await startStandaloneProjectServer({
      projectPath,
      workspaceRoot: dir,
      autoWatch: false,
      port: 0,
    });

    try {
      const initGet = await fetch(`${server.url}/api/project`);
      expect(initGet.status).toBe(200);
      const initData = (await initGet.json()) as { exists: boolean; project: unknown };
      expect(initData.exists).toBe(false);
      expect(initData.project).toBeNull();

      // Open SSE stream to observe live project-updated event
      const abort = new AbortController();
      const sseRes = await fetch(`${server.url}/api/events`, { signal: abort.signal });
      expect(sseRes.status).toBe(200);
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();

      const firstChunk = await reader.read();
      expect(decoder.decode(firstChunk.value)).toContain('event: hello');

      const proj = createSingleArtboardProject(getDefaultDesign(), 960, 600, {
        projectName: 'Sync Test',
      });
      const putRes = await fetch(`${server.url}/api/project`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: proj, clientId: 'cli-test' }),
      });
      expect(putRes.status).toBe(200);
      const putBody = (await putRes.json()) as { ok: boolean; rev: number };
      expect(putBody.ok).toBe(true);
      expect(putBody.rev).toBe(2);

      // Verify SSE pushed the update with clientId preserved
      const updateChunk = await reader.read();
      const sseText = decoder.decode(updateChunk.value);
      expect(sseText).toContain('event: project-updated');
      expect(sseText).toContain('cli-test');
      expect(sseText).toContain('Sync Test');

      abort.abort();

      // Invalid spec rejects with HTTP 400
      const badPut = await fetch(`${server.url}/api/project`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: { schemaVersion: 999 } }),
      });
      expect(badPut.status).toBe(400);

      // Written file on disk matches validated JSON
      expect(fs.existsSync(projectPath)).toBe(true);
      const saved = JSON.parse(fs.readFileSync(projectPath, 'utf8')) as { name: string };
      expect(saved.name).toBe('Sync Test');
    } finally {
      await server.close();
    }
  });

  it('serves external media including tilde names with HTTP 206 byte ranges and blocks escapes', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'proj');
    const outsideDir = path.join(dir, 'outside');
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    // Create dummy media inside project and one with ~ filename
    const tildePath = path.join(projectDir, 'sample~tilde.mp4');
    const bytes = Uint8Array.from({ length: 64 }, (_, i) => i);
    fs.writeFileSync(tildePath, bytes);

    const secretPath = path.join(outsideDir, 'secret.png');
    fs.writeFileSync(secretPath, Uint8Array.from([1, 2, 3, 4]));

    const badExtPath = path.join(projectDir, 'notes.txt');
    fs.writeFileSync(badExtPath, 'not media', 'utf8');

    const projectPath = path.join(projectDir, 'project.json');
    fs.writeFileSync(
      projectPath,
      serializeProject(createSingleArtboardProject(getDefaultDesign(), 640, 360)),
      'utf8'
    );

    const server = await startStandaloneProjectServer({
      projectPath,
      workspaceRoot: projectDir,
      staticDir: projectDir,
      autoWatch: false,
      port: 0,
    });

    try {
      // Malformed percent-encoding returns HTTP 400 without crashing server
      const badUrlRes = await fetch(`${server.url}/%E0%A4%A`);
      expect(badUrlRes.status).toBe(400);
      const healthRes = await fetch(`${server.url}/api/health`);
      expect(healthRes.status).toBe(200);

      // Full GET works on ~ filename
      const fullRes = await fetch(
        `${server.url}/api/media?path=${encodeURIComponent('sample~tilde.mp4')}`
      );
      expect(fullRes.status).toBe(200);
      expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
      const fullBuf = new Uint8Array(await fullRes.arrayBuffer());
      expect(fullBuf.length).toBe(64);
      expect(fullBuf[10]).toBe(10);

      // Partial HTTP 206 byte-range works
      const rangeRes = await fetch(
        `${server.url}/api/media?path=${encodeURIComponent('sample~tilde.mp4')}`,
        { headers: { Range: 'bytes=10-19' } }
      );
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-range')).toBe('bytes 10-19/64');
      const rangeBuf = new Uint8Array(await rangeRes.arrayBuffer());
      expect(Array.from(rangeBuf)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);

      // Invalid range returns 416
      const badRangeRes = await fetch(
        `${server.url}/api/media?path=${encodeURIComponent('sample~tilde.mp4')}`,
        { headers: { Range: 'bytes=999-1000' } }
      );
      expect(badRangeRes.status).toBe(416);

      // Escape outside workspace & project root returns 403
      const escapeRes = await fetch(
        `${server.url}/api/media?path=${encodeURIComponent('../outside/secret.png')}`
      );
      expect(escapeRes.status).toBe(403);

      // Disallowed extension returns 403
      const extRes = await fetch(
        `${server.url}/api/media?path=${encodeURIComponent('notes.txt')}`
      );
      expect(extRes.status).toBe(403);
    } finally {
      await server.close();
    }
  });
});
