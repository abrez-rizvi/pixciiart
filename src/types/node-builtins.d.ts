/// <reference lib="es2022" />

interface NodeBuffer extends Uint8Array {
  toString(encoding?: string, start?: number, end?: number): string;
  subarray(start?: number, end?: number): NodeBuffer;
}

interface NodeBufferConstructor {
  from(data: string, encoding?: string): NodeBuffer;
  from(data: ArrayBufferLike | ArrayLike<number>): NodeBuffer;
  alloc(size: number, fill?: number | string): NodeBuffer;
  concat(list: readonly Uint8Array[], totalLength?: number): NodeBuffer;
  isBuffer(obj: unknown): obj is NodeBuffer;
}

declare var Buffer: NodeBufferConstructor;

interface NodeProcess {
  pid: number;
  argv: string[];
  cwd(): string;
  exit(code?: number): never;
  exitCode?: number;
  platform: string;
  env: Record<string, string | undefined>;
  stdout: {
    write(chunk: string | Uint8Array): boolean;
  };
  stderr: {
    write(chunk: string | Uint8Array): boolean;
  };
  stdin: {
    isTTY?: boolean;
    on(event: string, listener: (...args: unknown[]) => void): this;
    setEncoding(encoding: string): this;
  };
  on(event: string, listener: (...args: unknown[]) => void): this;
  once(event: string, listener: (...args: unknown[]) => void): this;
  off(event: string, listener: (...args: unknown[]) => void): this;
}

declare var process: NodeProcess;

declare module 'node:events' {
  export class EventEmitter {
    on(event: string | symbol, listener: (...args: any[]) => void): this;
    once(event: string | symbol, listener: (...args: any[]) => void): this;
    off(event: string | symbol, listener: (...args: any[]) => void): this;
    removeListener(event: string | symbol, listener: (...args: any[]) => void): this;
    removeAllListeners(event?: string | symbol): this;
    emit(event: string | symbol, ...args: unknown[]): boolean;
  }
}

declare module 'node:http' {
  import type { EventEmitter } from 'node:events';

  export interface IncomingMessage extends EventEmitter {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    socket?: {
      remoteAddress?: string;
    };
  }

  export interface ServerResponse extends EventEmitter {
    statusCode: number;
    writableEnded?: boolean;
    headersSent?: boolean;
    setHeader(name: string, value: string | number | readonly string[]): this;
    writeHead(
      statusCode: number,
      headers?: Record<string, string | number | readonly string[]>
    ): this;
    write(chunk: string | Uint8Array): boolean;
    end(chunk?: string | Uint8Array): this;
  }

  export interface Server extends EventEmitter {
    listen(port?: number, hostname?: string, listeningListener?: () => void): this;
    close(callback?: (err?: Error) => void): this;
    address(): string | { port: number; address: string; family: string } | null;
  }

  export type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

  export function createServer(requestListener?: RequestListener): Server;
}

declare module 'node:fs' {
  import type { EventEmitter } from 'node:events';

  export interface Stats {
    size: number;
    mtimeMs: number;
    isFile(): boolean;
    isDirectory(): boolean;
  }

  export interface ReadStream extends EventEmitter {
    pipe<T>(dest: T): T;
    destroy(err?: Error): void;
  }

  export interface FSWatcher extends EventEmitter {
    close(): void;
  }

  export function existsSync(path: string): boolean;
  export function statSync(path: string): Stats;
  export function realpathSync(path: string): string;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readFileSync(path: string): NodeBuffer;
  export function writeFileSync(path: string, data: string | Uint8Array, encoding?: 'utf8'): void;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(
    path: string,
    options?: { recursive?: boolean; force?: boolean; maxRetries?: number }
  ): void;
  export function renameSync(oldPath: string, newPath: string): void;
  export function unlinkSync(path: string): void;
  export function createReadStream(
    path: string,
    options?: { start?: number; end?: number }
  ): ReadStream;
  export function watch(
    filename: string,
    options?: { persistent?: boolean; recursive?: boolean },
    listener?: (eventType: string, filename: string | null) => void
  ): FSWatcher;
}

declare module 'node:path' {
  export const sep: string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string, suffix?: string): string;
  export function extname(p: string): string;
  export function relative(from: string, to: string): string;
  export function isAbsolute(p: string): boolean;
  export function normalize(p: string): string;
}

declare module 'node:os' {
  export function tmpdir(): string;
  export function platform(): string;
}

declare module 'node:crypto' {
  export interface Hash {
    update(data: string, inputEncoding?: string): this;
    update(data: Uint8Array): this;
    digest(encoding: 'hex' | 'base64'): string;
  }
  export function createHash(algorithm: string): Hash;
  export function randomUUID(): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
  export function pathToFileURL(path: string): URL;
}

declare module 'node:child_process' {
  import type { EventEmitter } from 'node:events';

  export interface WritableStream extends EventEmitter {
    write(chunk: string | Uint8Array, cb?: (err?: Error | null) => void): boolean;
    end(cb?: () => void): void;
    destroyed?: boolean;
  }

  export interface ReadableStream extends EventEmitter {
    setEncoding(encoding: string): this;
  }

  export interface ChildProcess extends EventEmitter {
    pid?: number;
    killed: boolean;
    exitCode: number | null;
    stdin: WritableStream | null;
    stdout: ReadableStream | null;
    stderr: ReadableStream | null;
    kill(signal?: string | number): boolean;
  }

  export interface SpawnOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    stdio?: 'pipe' | 'inherit' | 'ignore' | Array<'pipe' | 'inherit' | 'ignore'>;
    windowsHide?: boolean;
  }

  export interface SpawnSyncReturns<T = string | NodeBuffer> {
    status: number | null;
    signal: string | null;
    stdout: T;
    stderr: T;
    error?: Error;
  }

  export function spawn(
    command: string,
    args?: readonly string[],
    options?: SpawnOptions
  ): ChildProcess;

  export function spawnSync(
    command: string,
    args?: readonly string[],
    options?: SpawnOptions & { encoding?: 'utf8' }
  ): SpawnSyncReturns<string>;
}
