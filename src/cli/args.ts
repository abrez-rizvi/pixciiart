import { type ParseArgsConfig, parseArgs } from 'node:util';

const COMMANDS = ['init', 'list', 'schema', 'add', 'set', 'validate', 'serve', 'render', 'help', 'version'] as const;
export type CliCommand = (typeof COMMANDS)[number];
export type CliTargetKind = 'project' | 'image' | 'video' | 'glsl' | 'design';
export type FlagValue = string | boolean | string[];

export interface ParsedCliArgs {
  command: CliCommand;
  positionals: string[];
  flags: Record<string, FlagValue>;
  json: boolean;
}

const KNOWN_COMMANDS = new Set<string>(COMMANDS);

const OPTIONS = {
  json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
  board: { type: 'boolean' }, open: { type: 'boolean' }, force: { type: 'boolean' }, audio: { type: 'boolean' },
  out: { type: 'string', short: 'o' }, output: { type: 'string' }, format: { type: 'string' },
  view: { type: 'string' }, style: { type: 'string' }, size: { type: 'string' },
  time: { type: 'string', short: 't' }, duration: { type: 'string' }, dur: { type: 'string' }, fps: { type: 'string' },
  project: { type: 'string', short: 'p' }, design: { type: 'string' }, name: { type: 'string' }, item: { type: 'string' },
  x: { type: 'string' }, y: { type: 'string' }, width: { type: 'string', short: 'w' }, height: { type: 'string' },
  port: { type: 'string' }, host: { type: 'string' },
  set: { type: 'string', multiple: true }, param: { type: 'string', multiple: true },
} satisfies ParseArgsConfig['options'];

const ALIAS_MAP: Record<string, string> = { output: 'out', style: 'view', dur: 'duration' };
const STRING_OPT_KEYS = new Set(
  Object.entries(OPTIONS)
    .filter(([, cfg]) => cfg.type === 'string')
    .flatMap(([k, cfg]) => ('short' in cfg && cfg.short ? [`--${k}`, `-${cfg.short}`] : [`--${k}`]))
);
const NEG_NUM_RE = /^-\d+(\.\d+)?$/;

function normalizeNegativeValues(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') { out.push(...argv.slice(i)); break; }
    const next = argv[i + 1];
    if (STRING_OPT_KEYS.has(tok) && next !== undefined && NEG_NUM_RE.test(next)) { out.push(`${tok}=${next}`); i++; }
    else out.push(tok);
  }
  return out;
}

export class CliUsageError extends Error {
  constructor(message: string) { super(message); this.name = 'CliUsageError'; }
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let parsed: { positionals: string[]; tokens: Array<{ kind: string; name?: string; value?: string }> };
  try {
    parsed = parseArgs({ args: normalizeNegativeValues(argv), options: OPTIONS, allowPositionals: true, strict: true, tokens: true }) as unknown as typeof parsed;
  } catch (err) {
    throw new CliUsageError(err instanceof Error ? err.message : String(err));
  }

  const flags: Record<string, FlagValue> = {};
  for (const token of parsed.tokens) {
    if (token.kind !== 'option' || !token.name) continue;
    const key = ALIAS_MAP[token.name] ?? token.name;
    if (key === 'set' || key === 'param') {
      const val = String(token.value ?? '');
      const prev = flags[key];
      if (Array.isArray(prev)) prev.push(val); else flags[key] = [val];
    } else flags[key] = token.value ?? true;
  }

  const positionals = [...parsed.positionals];
  let command: CliCommand;
  if (positionals.length > 0 && KNOWN_COMMANDS.has(positionals[0].toLowerCase())) {
    command = positionals.shift()!.toLowerCase() as CliCommand;
  } else if (flags.help === true) command = 'help';
  else if (flags.version === true) command = 'version';
  else if (positionals.length > 0) throw new CliUsageError(`Unknown command "${positionals[0]}"`);
  else command = 'help';

  return { command, positionals, flags, json: flags.json === true };
}

export function getStringFlag(flags: Record<string, FlagValue>, name: string): string | undefined {
  const val = flags[name];
  if (typeof val === 'string') return val;
  return Array.isArray(val) && val.length > 0 ? val[val.length - 1] : undefined;
}

export function getRepeatedFlag(flags: Record<string, FlagValue>, name: string): string[] {
  const val = flags[name];
  return Array.isArray(val) ? val : typeof val === 'string' ? [val] : [];
}

export function getNumberFlag(flags: Record<string, FlagValue>, name: string, opts?: { min?: number; max?: number; integer?: boolean }): number | undefined {
  const raw = getStringFlag(flags, name);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) throw new CliUsageError(`Flag --${name} expects a finite number (got "${raw}")`);
  if (opts?.integer && !Number.isInteger(num)) throw new CliUsageError(`Flag --${name} expects an integer (got "${raw}")`);
  if (opts?.min !== undefined && num < opts.min) throw new CliUsageError(`Flag --${name} must be >= ${opts.min} (got ${num})`);
  if (opts?.max !== undefined && num > opts.max) throw new CliUsageError(`Flag --${name} must be <= ${opts.max} (got ${num})`);
  return num;
}

export function parseSizeFlag(raw: string): { width: number; height: number } {
  const match = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(raw.trim());
  if (!match) throw new CliUsageError(`Invalid --size "${raw}" (expected WxH, e.g. 1280x720)`);
  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (width < 160 || width > 3840 || height < 160 || height > 3840) {
    throw new CliUsageError(`--size dimensions must be within 160..3840 (got ${width}x${height})`);
  }
  return { width, height };
}

export function parseKeyValueAssignment(raw: string, flagName: string): { key: string; value: string } {
  const idx = raw.indexOf('=');
  if (idx <= 0) throw new CliUsageError(`Invalid --${flagName} "${raw}" (expected key=value)`);
  const key = raw.slice(0, idx).trim();
  const value = raw.slice(idx + 1);
  if (!key) throw new CliUsageError(`Invalid --${flagName} "${raw}" (missing key)`);
  return { key, value };
}

const EXT_KIND: Record<string, CliTargetKind> = {
  '.json': 'project', '.glsl': 'glsl', '.frag': 'glsl', '.fs': 'glsl',
  '.mp4': 'video', '.m4v': 'video', '.webm': 'video', '.mov': 'video',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.bmp': 'image', '.avif': 'image',
};

export function classifyTarget(rawTarget: string): CliTargetKind {
  const trimmed = rawTarget.trim();
  const dot = trimmed.lastIndexOf('.');
  return dot > 0 ? (EXT_KIND[trimmed.slice(dot).toLowerCase()] ?? 'design') : 'design';
}
