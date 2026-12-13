import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface HeadlessBrowserSession {
  evaluate<T>(expression: string): Promise<T>;
  close(): Promise<void>;
  browserPath: string;
  softwareGl: boolean;
}

function getBrowserCandidates(): string[] {
  const candidates: string[] = [];
  const envOverride = process.env.PIXCIIRT_CHROME_PATH?.trim();
  if (envOverride) candidates.push(envOverride);

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      ...(localAppData ? [path.join(localAppData, 'Google\\Chrome\\Application\\chrome.exe')] : []),
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ...(localAppData ? [path.join(localAppData, 'Microsoft\\Edge\\Application\\msedge.exe')] : [])
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    const pathDirs = (process.env.PATH ?? '').split(':').filter(Boolean);
    const names = ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
    for (const dir of pathDirs) {
      for (const name of names) {
        candidates.push(path.join(dir, name));
      }
    }
  }
  return candidates;
}

export function findBrowserExecutable(): string {
  for (const candidate of getBrowserCandidates()) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'No Chrome/Edge executable found. Install Chrome or Edge, or set PIXCIIRT_CHROME_PATH.'
  );
}

interface CdpMessage {
  id?: number;
  method?: string;
  sessionId?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (res: Record<string, unknown>) => void; reject: (err: Error) => void }
  >();
  private eventListeners = new Set<(msg: CdpMessage) => void>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
      let msg: CdpMessage;
      try {
        msg = JSON.parse(raw) as CdpMessage;
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(`CDP error: ${msg.error.message ?? JSON.stringify(msg.error)}`));
        } else {
          entry.resolve(msg.result ?? {});
        }
      } else {
        for (const fn of this.eventListeners) {
          fn(msg);
        }
      }
    });
    ws.addEventListener('close', () => {
      for (const [, entry] of this.pending) {
        entry.reject(new Error('CDP WebSocket closed unexpectedly'));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // Ignore close failures
        }
        reject(new Error(`Timed out connecting to CDP endpoint ${wsUrl}`));
      }, 10000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CdpClient(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection error on ${wsUrl}`));
      });
    });
  }

  send(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload: Record<string, unknown> = { id, method };
      if (params !== undefined) payload.params = params;
      if (sessionId !== undefined) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
    });
  }

  onEvent(listener: (msg: CdpMessage) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // Ignore close errors
    }
  }
}

async function launchOnce(
  browserPath: string,
  targetUrl: string,
  softwareGl: boolean
): Promise<HeadlessBrowserSession> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixciirt-cdp-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--disable-gpu-sandbox',
    ...(softwareGl
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : []),
    'about:blank',
  ];

  const child = spawn(browserPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const cleanupProc = async () => {
    try {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 150));
        if (child.exitCode === null) {
          child.kill('SIGKILL');
        }
      }
    } catch {
      // Ignore kill errors
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 4 });
    } catch {
      // Best-effort temp profile removal
    }
  };

  let wsUrl: string;
  try {
    wsUrl = await new Promise<string>((resolve, reject) => {
      let settled = false;
      let stderrBuf = '';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`Timed out waiting for headless DevTools URL. stderr: ${stderrBuf}`));
      }, 15000);

      const onData = (chunk: string | Uint8Array) => {
        stderrBuf += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
        const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf);
        if (match && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve(match[1].trim());
        }
      };

      child.stderr?.on('data', onData);
      child.stdout?.on('data', onData);
      child.once('error', (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
      child.once('exit', (code: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Headless browser exited early (code ${code}): ${stderrBuf}`));
      });
    });
  } catch (err) {
    await cleanupProc();
    throw err;
  }

  let client: CdpClient | null = null;
  const pageErrors: string[] = [];

  try {
    client = await CdpClient.connect(wsUrl);
    const created = await client.send('Target.createTarget', { url: targetUrl });
    const targetId = String(created.targetId ?? '');
    if (!targetId) {
      throw new Error('CDP Target.createTarget did not return targetId');
    }
    const attached = await client.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const sessionId = String(attached.sessionId ?? '');
    if (!sessionId) {
      throw new Error('CDP Target.attachToTarget did not return sessionId');
    }

    client.onEvent((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails as
          | { text?: string; exception?: { description?: string } }
          | undefined;
        const txt = details?.exception?.description ?? details?.text ?? 'Uncaught page exception';
        pageErrors.push(txt);
      }
    });

    await client.send('Runtime.enable', {}, sessionId);
    await client.send('Page.enable', {}, sessionId);

    const evaluate = async <T>(expression: string): Promise<T> => {
      const res = await client!.send(
        'Runtime.evaluate',
        {
          expression,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId
      );
      if (res.exceptionDetails) {
        const details = res.exceptionDetails as {
          text?: string;
          exception?: { description?: string; value?: unknown };
        };
        const msg =
          details.exception?.description ??
          (typeof details.exception?.value === 'string' ? details.exception.value : undefined) ??
          details.text ??
          'Browser evaluation failed';
        throw new Error(msg);
      }
      const remoteObj = res.result as { value?: T } | undefined;
      return remoteObj?.value as T;
    };

    // Wait for headless bridge initialization
    const deadline = Date.now() + 15000;
    let bridgeReady = false;
    while (Date.now() < deadline) {
      try {
        const ready = await evaluate<boolean>(
          'Boolean(window.__PIXCIIRT_HEADLESS__ && window.__PIXCIIRT_HEADLESS__.isReady())'
        );
        if (ready) {
          bridgeReady = true;
          break;
        }
      } catch {
        // Page still navigating
      }
      if (pageErrors.length > 0) {
        throw new Error(`Headless page error: ${pageErrors.join('\n')}`);
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    if (!bridgeReady) {
      throw new Error(
        `Timed out waiting for __PIXCIIRT_HEADLESS__ on ${targetUrl}` +
          (pageErrors.length ? `. Errors: ${pageErrors.join('; ')}` : '')
      );
    }

    return {
      evaluate,
      browserPath,
      softwareGl,
      async close() {
        try {
          await client?.send('Browser.close').catch(() => {});
        } finally {
          client?.close();
          await cleanupProc();
        }
      },
    };
  } catch (err) {
    client?.close();
    await cleanupProc();
    throw err;
  }
}

export async function openHeadlessSession(targetUrl: string): Promise<HeadlessBrowserSession> {
  const browserPath = findBrowserExecutable();
  try {
    return await launchOnce(browserPath, targetUrl, false);
  } catch (firstErr) {
    try {
      return await launchOnce(browserPath, targetUrl, true);
    } catch {
      throw firstErr;
    }
  }
}
