import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SpecValidationError, VIEW_MODES, ViewMode, validateViewMode } from '../engine/types';
import {
  addArtboard,
  addExternalArtboard,
  applySpecPathPatch,
  createExternalArtboardProject,
  createSingleArtboardProject,
  parseProjectSpec,
  serializeProject,
  updateArtboard,
} from '../project/state';
import type { ArtboardItem, ExternalSourceSpec, ProjectSpec } from '../project/types';
import { startStandaloneProjectServer } from '../server/project-server';
import {
  CliUsageError,
  ParsedCliArgs,
  classifyTarget,
  getNumberFlag,
  getRepeatedFlag,
  getStringFlag,
  parseCliArgs,
  parseKeyValueAssignment,
  parseSizeFlag,
} from './args';
import {
  buildCliSchemaDocument,
  catalogEntryToDesignStub,
  findCatalogDesign,
  getDesignCatalog,
  getSerializableStyles,
} from './catalog';
import { openHeadlessSession } from './cdp';
import { AnimatedFormat, createVideoEncoderPipe, probeMediaWithFfprobe } from './ffmpeg';

export const CLI_VERSION = '1.0.0';

export function formatCliHelp(): string {
  return [
    'pixciirt — Agent-first CLI & live workbench for 2D ASCII x Pixel x CRT renders',
    '',
    'Usage:',
    '  pixciirt <command> [options]',
    '',
    'Commands:',
    '  init [project.json]         Create a starter project.json (--design, --view, --size, --force)',
    '  list                        List registered designs and view modes (--json)',
    '  schema                      Dump full ProjectSpec, bounds, and CLI schema (--json)',
    '  add <design-or-file>        Add built-in design, image, video, or .glsl file to project.json',
    '  set <artboard-id>           Update artboard (--view, --size, --x, --y, --param k=v, --set s.k=v)',
    '  validate [project|glsl]     Validate project schema + compile shaders headlessly (--json)',
    '  serve [project.json]        Serve live web workbench with two-way sync (--port, --open)',
    '  render [target] -o <file>   Headless render to .png, .txt, .mp4, .webm, or .gif',
    '',
    'Render options:',
    '  -o, --out <path>            Output path (.png | .txt | .mp4 | .webm | .gif)',
    '  --item <artboard-id>        Target specific artboard in project.json',
    '  --board                     Render full multi-artboard board',
    '  --view, --style <mode>      amalgamation | ascii | pixel | crt | spiderverse',
    '  --size <WxH>                Exact output pixel dimensions (e.g. 1280x720)',
    '  -t, --time <sec>            Start timestamp in seconds (default: 0)',
    '  --duration <sec>            Duration for mp4/webm/gif (default: 4)',
    '  --fps <n>                   Framerate for mp4/webm/gif (default: 30)',
    '  --param <key=val>           Design parameter / GLSL uniform override (repeatable)',
    '  --set <section.key=val>     SceneSpec override, e.g. crt.bloomStrength=1.2 (repeatable)',
    '  --audio                     Remux audio track when rendering an external video to mp4/webm',
    '  --json                      Print machine-readable JSON to stdout',
  ].join('\n');
}

function findDistDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../dist'),
    path.resolve(here, '../../dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  throw new Error('Frontend build missing (dist/index.html not found). Run "npm run build" first.');
}

function atomicWriteProject(projectPath: string, project: ProjectSpec): void {
  const dir = path.dirname(projectPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const content = `${serializeProject(project)}\n`;
  const tmpPath = path.join(dir, `.${path.basename(projectPath)}.tmp-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    try {
      fs.renameSync(tmpPath, projectPath);
    } catch {
      fs.writeFileSync(projectPath, content, 'utf8');
    }
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

function readProjectFile(projectPath: string): ProjectSpec {
  if (!fs.existsSync(projectPath)) {
    throw new CliUsageError(
      `Project file not found: ${projectPath}. Run "pixciirt init" to create one.`
    );
  }
  const raw = fs.readFileSync(projectPath, 'utf8');
  return parseProjectSpec(raw);
}

function toStoredAssetPath(projectDir: string, resolvedTarget: string): string {
  const rel = path.relative(projectDir, resolvedTarget);
  if (rel && !path.isAbsolute(rel)) {
    // Keep same-drive relative paths clean with forward slashes
    return rel.replace(/\\/g, '/');
  }
  return resolvedTarget;
}

function fitAspectDimensions(natW: number, natH: number, maxDim = 1280): { width: number; height: number } {
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(160, Math.min(2400, Math.round(natW * scale)));
  const height = Math.max(160, Math.min(2400, Math.round(natH * scale)));
  return { width, height };
}

function parseParamAssignments(rawList: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of rawList) {
    const { key, value } = parseKeyValueAssignment(item, 'param');
    const num = Number(value.trim());
    if (!value.trim() || !Number.isFinite(num)) {
      throw new CliUsageError(`--param "${key}" value "${value}" must be a finite number`);
    }
    out[key] = num;
  }
  return out;
}

function collectAllowedExternalFiles(project: ProjectSpec, baseDir: string): string[] {
  const files: string[] = [];
  for (const item of project.artboards) {
    if (!item.externalSource) continue;
    files.push(path.resolve(baseDir, item.externalSource.path));
    if (item.externalSource.kind === 'video' && item.externalSource.posterPath) {
      files.push(path.resolve(baseDir, item.externalSource.posterPath));
    }
  }
  return files;
}

function applyItemOverrides(
  item: ArtboardItem,
  opts: {
    view?: ViewMode;
    size?: { width: number; height: number };
    name?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    params?: Readonly<Record<string, number>>;
    sets?: readonly string[];
  }
): ArtboardItem {
  let overrides = item.overrides;
  for (const entry of opts.sets ?? []) {
    const { key, value } = parseKeyValueAssignment(entry, 'set');
    overrides = applySpecPathPatch(overrides, key, value);
  }

  return {
    ...item,
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.view ? { view: opts.view } : {}),
    ...(opts.size
      ? { width: opts.size.width, height: opts.size.height, customSize: true }
      : {
          ...(opts.width !== undefined ? { width: Math.round(opts.width), customSize: true } : {}),
          ...(opts.height !== undefined ? { height: Math.round(opts.height), customSize: true } : {}),
        }),
    ...(opts.x !== undefined ? { x: opts.x, customSize: true } : {}),
    ...(opts.y !== undefined ? { y: opts.y, customSize: true } : {}),
    params: {
      ...item.params,
      ...(opts.params ?? {}),
    },
    overrides,
  };
}

function parseOptionalView(flags: ParsedCliArgs['flags']): ViewMode | undefined {
  const raw = getStringFlag(flags, 'view');
  if (raw === undefined) return undefined;
  return validateViewMode(raw.trim().toLowerCase());
}

function resolveProjectPathFlag(flags: ParsedCliArgs['flags'], fallbackPositional?: string): string {
  const raw = getStringFlag(flags, 'project') ?? fallbackPositional ?? 'project.json';
  return path.resolve(process.cwd(), raw);
}

function buildExternalSourceFromFile(
  projectDir: string,
  targetPath: string,
  explicitSize?: { width: number; height: number }
): {
  source: ExternalSourceSpec;
  resolvedPath: string;
  width: number;
  height: number;
  probedDuration: number;
  hasAudio: boolean;
} {
  const resolved = path.resolve(process.cwd(), targetPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new CliUsageError(`External asset file not found: ${targetPath}`);
  }
  const kind = classifyTarget(resolved);
  if (kind !== 'image' && kind !== 'video' && kind !== 'glsl') {
    throw new CliUsageError(`Unsupported asset file type for "${targetPath}"`);
  }

  let width = explicitSize?.width ?? 960;
  let height = explicitSize?.height ?? 600;
  let probedDuration = 0;
  let hasAudio = false;

  if (kind === 'image' || kind === 'video') {
    const probed = probeMediaWithFfprobe(resolved);
    if (probed) {
      if (!explicitSize) {
        const fitted = fitAspectDimensions(probed.width, probed.height, 1280);
        width = fitted.width;
        height = fitted.height;
      }
      probedDuration = probed.duration;
      hasAudio = probed.hasAudio;
    }
  }

  const stored = toStoredAssetPath(projectDir, resolved);
  const source: ExternalSourceSpec =
    kind === 'image'
      ? { kind: 'image', path: stored }
      : kind === 'video'
        ? { kind: 'video', path: stored }
        : { kind: 'glsl', path: stored };

  return { source, resolvedPath: resolved, width, height, probedDuration, hasAudio };
}

function printOutput(jsonMode: boolean, payload: unknown, humanText: string): void {
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(`${humanText}\n`);
  }
}

async function cmdInit(args: ParsedCliArgs): Promise<number> {
  const projectPath = resolveProjectPathFlag(args.flags, args.positionals[0]);
  if (fs.existsSync(projectPath) && args.flags.force !== true) {
    throw new CliUsageError(
      `Project file already exists at ${projectPath}. Pass --force to overwrite.`
    );
  }

  const designId = getStringFlag(args.flags, 'design') ?? 'flow-ribbons';
  const entry = findCatalogDesign(designId);
  if (!entry) {
    throw new CliUsageError(`Unknown design "${designId}". Run "pixciirt list" to inspect available designs.`);
  }

  const sizeStr = getStringFlag(args.flags, 'size');
  const size = sizeStr ? parseSizeFlag(sizeStr) : undefined;
  const view = parseOptionalView(args.flags);
  const name = getStringFlag(args.flags, 'name') ?? 'pixciirt Project';
  const params = parseParamAssignments(getRepeatedFlag(args.flags, 'param'));
  const sets = getRepeatedFlag(args.flags, 'set');

  const stub = catalogEntryToDesignStub(entry);
  let proj = createSingleArtboardProject(stub, size?.width ?? 1280, size?.height ?? 720, {
    projectName: name,
    viewOverride: view,
    paramsOverride: params,
    widthOverride: size?.width,
    heightOverride: size?.height,
  });

  if (sets.length > 0) {
    const first = applyItemOverrides(proj.artboards[0], { sets });
    proj = updateArtboard(proj, first.id, first);
  }

  const validated = parseProjectSpec(proj);
  atomicWriteProject(projectPath, validated);
  printOutput(
    args.json,
    { ok: true, projectPath, project: validated },
    `Initialized ${projectPath} with "${entry.id}" (${validated.artboards[0].width}x${validated.artboards[0].height})`
  );
  return 0;
}

async function cmdList(args: ParsedCliArgs): Promise<number> {
  const designs = getDesignCatalog();
  const styles = getSerializableStyles();
  const payload = { ok: true, views: VIEW_MODES, styles, designs };
  const lines = [
    `Views: ${VIEW_MODES.join(', ')}`,
    '',
    'Pluggable Styles:',
    ...styles.map((s) => `  ${s.id.padEnd(20)} ${s.name} - ${s.description}`),
    '',
    'Designs:',
    ...designs.map(
      (d) =>
        `  ${d.id.padEnd(20)} [${(d.badge ?? d.kind).padEnd(4)}] defaultView=${d.defaultView}${
          d.defaultSize ? ` (${d.defaultSize.width}x${d.defaultSize.height})` : ''
        } - ${d.description}`
    ),
  ];
  printOutput(args.json, payload, lines.join('\n'));
  return 0;
}

async function cmdSchema(args: ParsedCliArgs): Promise<number> {
  const doc = buildCliSchemaDocument();
  printOutput(
    args.json,
    { ok: true, ...doc },
    JSON.stringify({ ok: true, ...doc }, null, 2)
  );
  return 0;
}

async function cmdAdd(args: ParsedCliArgs): Promise<number> {
  const rawTarget = args.positionals[0];
  if (!rawTarget) {
    throw new CliUsageError('Usage: pixciirt add <design-id-or-file-path> [options]');
  }

  const projectPath = resolveProjectPathFlag(args.flags);
  let proj = readProjectFile(projectPath);

  const sizeStr = getStringFlag(args.flags, 'size');
  const explicitSize = sizeStr ? parseSizeFlag(sizeStr) : undefined;
  const view = parseOptionalView(args.flags);
  const name = getStringFlag(args.flags, 'name');
  const params = parseParamAssignments(getRepeatedFlag(args.flags, 'param'));
  const sets = getRepeatedFlag(args.flags, 'set');

  const kind = classifyTarget(rawTarget);
  if (kind === 'design') {
    const entry = findCatalogDesign(rawTarget);
    if (!entry) {
      throw new CliUsageError(
        `Unknown design or missing asset "${rawTarget}". Run "pixciirt list" for built-in IDs.`
      );
    }
    const stub = catalogEntryToDesignStub(entry);
    proj = addArtboard(proj, stub, {
      width: explicitSize?.width,
      height: explicitSize?.height,
      view,
      name,
    });
  } else {
    if (kind === 'project') {
      throw new CliUsageError(`Cannot nest project file "${rawTarget}" as an artboard`);
    }
    const extInfo = buildExternalSourceFromFile(path.dirname(projectPath), rawTarget, explicitSize);
    proj = addExternalArtboard(proj, extInfo.source, {
      width: extInfo.width,
      height: extInfo.height,
      view,
      name,
    });
  }

  const addedId = proj.selectedId;
  const added = proj.artboards.find((a) => a.id === addedId)!;
  if (Object.keys(params).length > 0 || sets.length > 0) {
    const updated = applyItemOverrides(added, { params, sets });
    proj = updateArtboard(proj, added.id, updated);
  }

  const validated = parseProjectSpec(proj);
  atomicWriteProject(projectPath, validated);
  const finalItem = validated.artboards.find((a) => a.id === addedId)!;
  printOutput(
    args.json,
    { ok: true, projectPath, added: finalItem, artboardCount: validated.artboards.length },
    `Added artboard "${finalItem.id}" (${finalItem.width}x${finalItem.height}, view=${finalItem.view}) to ${projectPath}`
  );
  return 0;
}

async function cmdSet(args: ParsedCliArgs): Promise<number> {
  const artboardId = args.positionals[0] ?? getStringFlag(args.flags, 'item');
  if (!artboardId) {
    throw new CliUsageError('Usage: pixciirt set <artboard-id> [--view ...] [--size WxH] [--set k=v]');
  }

  const projectPath = resolveProjectPathFlag(args.flags);
  let proj = readProjectFile(projectPath);
  const target = proj.artboards.find((a) => a.id === artboardId);
  if (!target) {
    throw new CliUsageError(
      `Artboard "${artboardId}" not found in ${projectPath}. Available: ${proj.artboards
        .map((a) => a.id)
        .join(', ')}`
    );
  }

  const sizeStr = getStringFlag(args.flags, 'size');
  const size = sizeStr ? parseSizeFlag(sizeStr) : undefined;
  const view = parseOptionalView(args.flags);
  const name = getStringFlag(args.flags, 'name');
  const x = getNumberFlag(args.flags, 'x');
  const y = getNumberFlag(args.flags, 'y');
  const width = getNumberFlag(args.flags, 'width', { min: 160, max: 2400, integer: true });
  const height = getNumberFlag(args.flags, 'height', { min: 160, max: 2400, integer: true });
  const params = parseParamAssignments(getRepeatedFlag(args.flags, 'param'));
  const sets = getRepeatedFlag(args.flags, 'set');

  const updatedItem = applyItemOverrides(target, {
    view,
    size,
    name,
    x,
    y,
    width,
    height,
    params,
    sets,
  });

  proj = updateArtboard(proj, target.id, updatedItem);
  const validated = parseProjectSpec(proj);
  atomicWriteProject(projectPath, validated);
  const finalItem = validated.artboards.find((a) => a.id === target.id)!;

  printOutput(
    args.json,
    { ok: true, projectPath, artboard: finalItem },
    `Updated artboard "${finalItem.id}" (${finalItem.width}x${finalItem.height}, view=${finalItem.view})`
  );
  return 0;
}

async function cmdValidate(args: ParsedCliArgs): Promise<number> {
  const rawTarget = args.positionals[0];
  const isGlslTarget = rawTarget && classifyTarget(rawTarget) === 'glsl';

  const distDir = findDistDir();

  if (isGlslTarget && rawTarget) {
    const glslPath = path.resolve(process.cwd(), rawTarget);
    if (!fs.existsSync(glslPath) || !fs.statSync(glslPath).isFile()) {
      throw new CliUsageError(`GLSL file not found: ${rawTarget}`);
    }
    const code = fs.readFileSync(glslPath, 'utf8');
    const server = await startStandaloneProjectServer({
      projectPath: path.resolve(process.cwd(), 'project.json'),
      workspaceRoot: process.cwd(),
      staticDir: distDir,
      autoWatch: false,
      port: 0,
    });
    const session = await openHeadlessSession(`${server.url}/?headless=1`);
    try {
      const res = await session.evaluate<{
        ok: boolean;
        error?: string;
        stage?: string;
        diagnostics?: unknown[];
      }>(`window.__PIXCIIRT_HEADLESS__.validateGlsl(${JSON.stringify(code)})`);
      const payload = { ...res, file: glslPath };
      printOutput(
        args.json,
        payload,
        res.ok
          ? `GLSL OK: ${glslPath}`
          : `GLSL ERROR in ${glslPath}: ${res.error ?? 'Unknown shader error'}`
      );
      return res.ok ? 0 : 2;
    } finally {
      await session.close();
      await server.close();
    }
  }

  const projectPath = resolveProjectPathFlag(args.flags, rawTarget);
  const project = readProjectFile(projectPath);
  const projectDir = path.dirname(projectPath);

  const fileErrors: Array<{ artboardId: string; error: string }> = [];
  for (const item of project.artboards) {
    if (!item.externalSource) continue;
    const resolved = path.resolve(projectDir, item.externalSource.path);
    if (!fs.existsSync(resolved)) {
      fileErrors.push({
        artboardId: item.id,
        error: `Missing external ${item.externalSource.kind} file: ${item.externalSource.path}`,
      });
    }
  }
  if (fileErrors.length > 0) {
    printOutput(
      args.json,
      { ok: false, projectPath, artboardCount: project.artboards.length, errors: fileErrors },
      `Validation failed:\n${fileErrors.map((e) => `  - ${e.artboardId}: ${e.error}`).join('\n')}`
    );
    return 2;
  }

  const extraAllowed = collectAllowedExternalFiles(project, projectDir);
  const server = await startStandaloneProjectServer({
    projectPath,
    workspaceRoot: process.cwd(),
    extraAllowedFiles: extraAllowed,
    staticDir: distDir,
    autoWatch: false,
    port: 0,
  });
  const session = await openHeadlessSession(`${server.url}/?headless=1`);
  try {
    const res = await session.evaluate<{
      ok: boolean;
      errors: Array<{ artboardId: string; error: string; stage?: string; diagnostics?: unknown[] }>;
    }>(`window.__PIXCIIRT_HEADLESS__.validateProject(${JSON.stringify(project)})`);
    const payload = {
      ok: res.ok,
      projectPath,
      artboardCount: project.artboards.length,
      errors: res.errors,
    };
    printOutput(
      args.json,
      payload,
      res.ok
        ? `Project OK: ${projectPath} (${project.artboards.length} artboards validated)`
        : `Validation failed:\n${res.errors
            .map((e) => `  - ${e.artboardId}: ${e.error}`)
            .join('\n')}`
    );
    return res.ok ? 0 : 2;
  } finally {
    await session.close();
    await server.close();
  }
}

function openSystemBrowser(url: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', windowsHide: true });
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore' });
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore' });
    }
  } catch {
    // Ignore browser launch failures
  }
}

async function cmdServe(args: ParsedCliArgs): Promise<number> {
  const distDir = findDistDir();
  const projectPath = resolveProjectPathFlag(args.flags, args.positionals[0]);
  const port = getNumberFlag(args.flags, 'port', { min: 0, max: 65535, integer: true }) ?? 5173;
  const host = getStringFlag(args.flags, 'host') ?? '127.0.0.1';

  const handle = await startStandaloneProjectServer({
    projectPath,
    workspaceRoot: process.cwd(),
    staticDir: distDir,
    autoWatch: true,
    host,
    port,
  });

  if (args.json) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, url: handle.url, port: handle.port, projectPath })}\n`
    );
  } else {
    process.stdout.write(`pixciirt server listening at ${handle.url}\nProject: ${projectPath}\n`);
  }

  if (args.flags.open === true) {
    openSystemBrowser(handle.url);
  }

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      void handle.close().then(() => resolve());
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });

  return 0;
}

type RenderOutputFormat = 'png' | 'txt' | 'mp4' | 'webm' | 'gif';

function resolveOutputFormat(outputPath: string, explicitFormat?: string): RenderOutputFormat {
  const raw = (explicitFormat ?? path.extname(outputPath).replace(/^\./, '')).toLowerCase();
  if (raw === 'png' || raw === 'txt' || raw === 'mp4' || raw === 'webm' || raw === 'gif') {
    return raw;
  }
  throw new CliUsageError(
    `Unsupported output format "${raw || '(none)'}". Supported extensions: .png, .txt, .mp4, .webm, .gif`
  );
}

async function cmdRender(args: ParsedCliArgs): Promise<number> {
  const outRaw = getStringFlag(args.flags, 'out');
  if (!outRaw) {
    throw new CliUsageError('Render requires an output path via -o <path> / --out <path>');
  }
  const outputPath = path.resolve(process.cwd(), outRaw);
  const format = resolveOutputFormat(outputPath, getStringFlag(args.flags, 'format'));
  const renderBoard = args.flags.board === true;
  if (renderBoard && format === 'txt') {
    throw new CliUsageError('ASCII .txt output is single-artboard only (omit --board)');
  }

  const distDir = findDistDir();
  const viewOverride = parseOptionalView(args.flags);
  const sizeStr = getStringFlag(args.flags, 'size');
  const explicitSize = sizeStr ? parseSizeFlag(sizeStr) : undefined;
  const startTime = getNumberFlag(args.flags, 'time', { min: 0 }) ?? 0;
  const fps = getNumberFlag(args.flags, 'fps', { min: 1, max: 60, integer: true }) ?? 30;
  const explicitDuration = getNumberFlag(args.flags, 'duration', { min: 0.05, max: 300 });
  const paramOverrides = parseParamAssignments(getRepeatedFlag(args.flags, 'param'));
  const sets = getRepeatedFlag(args.flags, 'set');
  const itemIdFlag = getStringFlag(args.flags, 'item');
  const includeAudio = args.flags.audio === true;

  const rawTarget = args.positionals[0];
  let projectPath = path.resolve(process.cwd(), 'project.json');
  let baseDir = process.cwd();
  let project: ProjectSpec;
  let targetItemId: string | undefined;
  let probedVideoDuration = 0;

  if (!rawTarget || classifyTarget(rawTarget) === 'project') {
    projectPath = resolveProjectPathFlag(args.flags, rawTarget);
    baseDir = path.dirname(projectPath);
    project = readProjectFile(projectPath);
    if (!renderBoard) {
      const target = itemIdFlag
        ? project.artboards.find((a) => a.id === itemIdFlag)
        : project.artboards.find((a) => a.id === project.selectedId) ?? project.artboards[0];
      if (!target) {
        throw new CliUsageError(`Artboard "${itemIdFlag}" not found in ${projectPath}`);
      }
      const patched = applyItemOverrides(target, {
        view: viewOverride,
        size: explicitSize,
        params: paramOverrides,
        sets,
      });
      project = updateArtboard(project, target.id, patched);
      targetItemId = patched.id;
    }
  } else {
    const kind = classifyTarget(rawTarget);
    if (kind === 'design') {
      const entry = findCatalogDesign(rawTarget);
      if (!entry) {
        throw new CliUsageError(`Unknown design or file "${rawTarget}". Run "pixciirt list" for designs.`);
      }
      const stub = catalogEntryToDesignStub(entry);
      const created = createSingleArtboardProject(
        stub,
        explicitSize?.width ?? 1280,
        explicitSize?.height ?? 720,
        {
          viewOverride,
          paramsOverride: paramOverrides,
          widthOverride: explicitSize?.width,
          heightOverride: explicitSize?.height,
        }
      );
      const patched = applyItemOverrides(created.artboards[0], { sets });
      project = updateArtboard(created, patched.id, patched);
      targetItemId = patched.id;
    } else {
      const extInfo = buildExternalSourceFromFile(baseDir, rawTarget, explicitSize);
      probedVideoDuration = extInfo.probedDuration;
      const created = createExternalArtboardProject(extInfo.source, {
        width: extInfo.width,
        height: extInfo.height,
        view: viewOverride,
        params: paramOverrides,
      });
      const patched = applyItemOverrides(created.artboards[0], { sets });
      project = updateArtboard(created, patched.id, patched);
      targetItemId = patched.id;
    }
  }

  const targetItem = project.artboards.find((a) => a.id === (targetItemId ?? project.selectedId))!;
  const extraAllowed = collectAllowedExternalFiles(project, baseDir);

  let audioSourcePath: string | undefined;
  if (
    includeAudio &&
    !renderBoard &&
    (format === 'mp4' || format === 'webm') &&
    targetItem.externalSource?.kind === 'video'
  ) {
    const candidate = path.resolve(baseDir, targetItem.externalSource.path);
    const probed = probeMediaWithFfprobe(candidate);
    if (probed?.hasAudio) {
      audioSourcePath = candidate;
    }
  }

  const duration =
    explicitDuration ??
    (probedVideoDuration > 0 && probedVideoDuration <= 30 ? probedVideoDuration : 4);

  const server = await startStandaloneProjectServer({
    projectPath,
    workspaceRoot: process.cwd(),
    extraAllowedFiles: extraAllowed,
    staticDir: distDir,
    autoWatch: false,
    port: 0,
  });

  const session = await openHeadlessSession(`${server.url}/?headless=1`);
  try {
    await session.evaluate(`window.__PIXCIIRT_HEADLESS__.loadProject(${JSON.stringify(project)})`);

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    if (format === 'txt') {
      const res = await session.evaluate<{
        text: string;
        cols: number;
        rows: number;
        width: number;
        height: number;
      }>(
        `window.__PIXCIIRT_HEADLESS__.renderArtboardFrame(${JSON.stringify({
          itemId: targetItem.id,
          width: explicitSize?.width ?? targetItem.width,
          height: explicitSize?.height ?? targetItem.height,
          time: startTime,
          view: viewOverride ?? targetItem.view,
          format: 'ascii',
        })})`
      );
      fs.writeFileSync(outputPath, res.text, 'utf8');
      const payload = {
        ok: true,
        output: outputPath,
        format: 'txt',
        cols: res.cols,
        rows: res.rows,
        width: res.width,
        height: res.height,
        bytes: Buffer.from(res.text, 'utf8').byteLength,
      };
      printOutput(
        args.json,
        payload,
        `Rendered ASCII ${outputPath} (${res.cols}x${res.rows} chars)`
      );
      return 0;
    }

    if (format === 'png') {
      const res = await session.evaluate<{
        base64: string;
        width: number;
        height: number;
      }>(
        renderBoard
          ? `window.__PIXCIIRT_HEADLESS__.renderBoardFrame(${JSON.stringify({
              time: startTime,
              width: explicitSize?.width,
              height: explicitSize?.height,
            })})`
          : `window.__PIXCIIRT_HEADLESS__.renderArtboardFrame(${JSON.stringify({
              itemId: targetItem.id,
              width: explicitSize?.width ?? targetItem.width,
              height: explicitSize?.height ?? targetItem.height,
              time: startTime,
              view: viewOverride ?? targetItem.view,
              format: 'png',
            })})`
      );
      const buf = Buffer.from(res.base64, 'base64');
      fs.writeFileSync(outputPath, buf);
      const payload = {
        ok: true,
        output: outputPath,
        format: 'png',
        board: renderBoard,
        width: res.width,
        height: res.height,
        bytes: buf.byteLength,
      };
      printOutput(
        args.json,
        payload,
        `Rendered PNG ${outputPath} (${res.width}x${res.height}, ${buf.byteLength} bytes)`
      );
      return 0;
    }

    const animFormat = format as AnimatedFormat;
    const totalFrames = Math.max(1, Math.round(duration * fps));
    const encoder = createVideoEncoderPipe({
      outputPath,
      format: animFormat,
      fps,
      audioSourcePath,
    });

    let outW = explicitSize?.width ?? targetItem.width;
    let outH = explicitSize?.height ?? targetItem.height;

    try {
      for (let i = 0; i < totalFrames; i++) {
        const frameTime = startTime + i / fps;
        const frame = await session.evaluate<{
          base64: string;
          width: number;
          height: number;
        }>(
          renderBoard
            ? `window.__PIXCIIRT_HEADLESS__.renderBoardFrame(${JSON.stringify({
                time: frameTime,
                width: explicitSize?.width,
                height: explicitSize?.height,
              })})`
            : `window.__PIXCIIRT_HEADLESS__.renderArtboardFrame(${JSON.stringify({
                itemId: targetItem.id,
                width: outW,
                height: outH,
                time: frameTime,
                view: viewOverride ?? targetItem.view,
                format: 'png',
              })})`
        );
        outW = frame.width;
        outH = frame.height;
        await encoder.writeFrame(Buffer.from(frame.base64, 'base64'));
      }
      await encoder.finish();
    } catch (err) {
      encoder.abort();
      throw err;
    }

    const bytes = fs.existsSync(outputPath) ? fs.statSync(outputPath).size : 0;
    const payload = {
      ok: true,
      output: outputPath,
      format: animFormat,
      board: renderBoard,
      width: outW,
      height: outH,
      frames: totalFrames,
      fps,
      durationSec: Number((totalFrames / fps).toFixed(3)),
      audio: Boolean(audioSourcePath),
      bytes,
    };
    printOutput(
      args.json,
      payload,
      `Rendered ${animFormat.toUpperCase()} ${outputPath} (${outW}x${outH}, ${totalFrames} frames @ ${fps}fps, ${bytes} bytes)`
    );
    return 0;
  } finally {
    await session.close();
    await server.close();
  }
}

export async function runCli(argv: readonly string[]): Promise<number> {
  let jsonMode = argv.includes('--json');
  try {
    const parsed = parseCliArgs(argv);
    jsonMode = parsed.json;

    switch (parsed.command) {
      case 'help':
        printOutput(jsonMode, { ok: true, help: formatCliHelp() }, formatCliHelp());
        return 0;
      case 'version':
        printOutput(jsonMode, { ok: true, version: CLI_VERSION }, `pixciirt v${CLI_VERSION}`);
        return 0;
      case 'init':
        return await cmdInit(parsed);
      case 'list':
        return await cmdList(parsed);
      case 'schema':
        return await cmdSchema(parsed);
      case 'add':
        return await cmdAdd(parsed);
      case 'set':
        return await cmdSet(parsed);
      case 'validate':
        return await cmdValidate(parsed);
      case 'serve':
        return await cmdServe(parsed);
      case 'render':
        return await cmdRender(parsed);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isUsageOrValidation =
      err instanceof CliUsageError ||
      err instanceof SpecValidationError ||
      (err instanceof SyntaxError && /JSON/i.test(err.message));
    const exitCode = isUsageOrValidation ? 2 : 1;

    if (jsonMode) {
      process.stderr.write(`${JSON.stringify({ ok: false, error: message, exitCode })}\n`);
    } else {
      process.stderr.write(`Error: ${message}\n`);
    }
    return exitCode;
  }
}
