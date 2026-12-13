export type CliCommand =
  | 'init'
  | 'list'
  | 'schema'
  | 'add'
  | 'set'
  | 'validate'
  | 'serve'
  | 'render'
  | 'help'
  | 'version';

export type CliTargetKind = 'project' | 'image' | 'video' | 'glsl' | 'design';

export type FlagValue = string | boolean | string[];

export interface ParsedCliArgs {
  command: CliCommand;
  positionals: string[];
  flags: Record<string, FlagValue>;
  json: boolean;
}

const KNOWN_COMMANDS = new Set<string>([
  'init',
  'list',
  'schema',
  'add',
  'set',
  'validate',
  'serve',
  'render',
  'help',
  'version',
]);

const BOOLEAN_FLAGS = new Set<string>([
  'json',
  'help',
  'version',
  'board',
  'open',
  'force',
  'audio',
]);

const REPEATABLE_FLAGS = new Set<string>(['set', 'param']);

const SHORT_ALIASES: Record<string, string> = {
  h: 'help',
  v: 'version',
  o: 'out',
  t: 'time',
  p: 'project',
  w: 'width',
};

function normalizeFlagName(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower === 'output') return 'out';
  if (lower === 'style') return 'view';
  if (lower === 'dur') return 'duration';
  return lower;
}

function assignFlag(
  flags: Record<string, FlagValue>,
  name: string,
  value: string | boolean
): void {
  if (REPEATABLE_FLAGS.has(name)) {
    const prev = flags[name];
    const strVal = String(value);
    if (Array.isArray(prev)) prev.push(strVal);
    else flags[name] = [strVal];
    return;
  }
  flags[name] = value;
}

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const tokens = [...argv];
  let command: CliCommand | null = null;
  const positionals: string[] = [];
  const flags: Record<string, FlagValue> = {};

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === '--') {
      positionals.push(...tokens.slice(i + 1));
      break;
    }

    if (tok.startsWith('--')) {
      const eqIdx = tok.indexOf('=');
      if (eqIdx > 2) {
        const name = normalizeFlagName(tok.slice(2, eqIdx));
        const val = tok.slice(eqIdx + 1);
        assignFlag(flags, name, BOOLEAN_FLAGS.has(name) ? val !== 'false' && val !== '0' : val);
        continue;
      }
      const name = normalizeFlagName(tok.slice(2));
      if (BOOLEAN_FLAGS.has(name)) {
        assignFlag(flags, name, true);
      } else {
        const next = tokens[i + 1];
        if (next === undefined) {
          throw new CliUsageError(`Flag --${name} requires a value`);
        }
        i++;
        assignFlag(flags, name, next);
      }
      continue;
    }

    if (tok.startsWith('-') && tok.length === 2) {
      const alias = SHORT_ALIASES[tok[1]];
      if (!alias) {
        throw new CliUsageError(`Unknown short flag: ${tok}`);
      }
      const name = normalizeFlagName(alias);
      if (BOOLEAN_FLAGS.has(name)) {
        assignFlag(flags, name, true);
      } else {
        const next = tokens[i + 1];
        if (next === undefined) {
          throw new CliUsageError(`Flag ${tok} requires a value`);
        }
        i++;
        assignFlag(flags, name, next);
      }
      continue;
    }

    if (command === null && KNOWN_COMMANDS.has(tok.toLowerCase())) {
      command = tok.toLowerCase() as CliCommand;
    } else {
      positionals.push(tok);
    }
  }

  if (flags.help === true && command === null) {
    command = 'help';
  } else if (flags.version === true && command === null) {
    command = 'version';
  }

  if (command === null) {
    if (positionals.length > 0) {
      throw new CliUsageError(`Unknown command "${positionals[0]}"`);
    }
    command = 'help';
  }

  return {
    command,
    positionals,
    flags,
    json: flags.json === true,
  };
}

export function getStringFlag(flags: Record<string, FlagValue>, name: string): string | undefined {
  const val = flags[name];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return val[val.length - 1];
  return undefined;
}

export function getRepeatedFlag(flags: Record<string, FlagValue>, name: string): string[] {
  const val = flags[name];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') return [val];
  return [];
}

export function getNumberFlag(
  flags: Record<string, FlagValue>,
  name: string,
  opts?: { min?: number; max?: number; integer?: boolean }
): number | undefined {
  const raw = getStringFlag(flags, name);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new CliUsageError(`Flag --${name} expects a finite number (got "${raw}")`);
  }
  if (opts?.integer && !Number.isInteger(num)) {
    throw new CliUsageError(`Flag --${name} expects an integer (got "${raw}")`);
  }
  if (opts?.min !== undefined && num < opts.min) {
    throw new CliUsageError(`Flag --${name} must be >= ${opts.min} (got ${num})`);
  }
  if (opts?.max !== undefined && num > opts.max) {
    throw new CliUsageError(`Flag --${name} must be <= ${opts.max} (got ${num})`);
  }
  return num;
}

export function parseSizeFlag(raw: string): { width: number; height: number } {
  const match = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(raw.trim());
  if (!match) {
    throw new CliUsageError(`Invalid --size "${raw}" (expected WxH, e.g. 1280x720)`);
  }
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (width < 160 || width > 3840 || height < 160 || height > 3840) {
    throw new CliUsageError(`--size dimensions must be within 160..3840 (got ${width}x${height})`);
  }
  return { width, height };
}

export function parseKeyValueAssignment(
  raw: string,
  flagName: string
): { key: string; value: string } {
  const idx = raw.indexOf('=');
  if (idx <= 0) {
    throw new CliUsageError(`Invalid --${flagName} "${raw}" (expected key=value)`);
  }
  const key = raw.slice(0, idx).trim();
  const value = raw.slice(idx + 1);
  if (!key) {
    throw new CliUsageError(`Invalid --${flagName} "${raw}" (missing key)`);
  }
  return { key, value };
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.mov']);
const GLSL_EXTS = new Set(['.glsl', '.frag', '.fs']);

export function classifyTarget(rawTarget: string): CliTargetKind {
  const trimmed = rawTarget.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0) return 'design';
  const ext = trimmed.slice(dot).toLowerCase();
  if (ext === '.json') return 'project';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (GLSL_EXTS.has(ext)) return 'glsl';
  return 'design';
}
