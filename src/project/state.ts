import { DesignDefinition, getDefaultParamValues } from '../designs/types';
import {
  DEFAULT_SCENE_SPEC,
  PartialSceneSpec,
  SpecValidationError,
  VIEW_MODES,
  ViewMode,
  mergeAndValidateSpec,
} from '../engine/types';
import {
  MAX_ASSET_SIZE,
  MIN_ASSET_SIZE,
  MIN_ZOOM,
  ResizeHandle,
  ScreenRect,
  applyAssetResize,
} from '../playground/viewport';
import {
  ArtboardItem,
  CameraState,
  ExternalSourceSpec,
  PROJECT_SCHEMA_VERSION,
  ProjectSpec,
  WorldBounds,
} from './types';

export const ARTBOARD_GAP = 72;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeUniqueId(baseId: string, existing: readonly ArtboardItem[]): string {
  const taken = new Set(existing.map((a) => a.id));
  if (!taken.has(baseId)) return baseId;
  let n = 2;
  while (taken.has(`${baseId}-${n}`)) {
    n++;
  }
  return `${baseId}-${n}`;
}

function maxZIndex(artboards: readonly ArtboardItem[]): number {
  let maxZ = 0;
  for (const a of artboards) {
    if (a.zIndex > maxZ) maxZ = a.zIndex;
  }
  return maxZ;
}

function resolveArtboardSize(
  design: DesignDefinition,
  fallbackW: number,
  fallbackH: number,
  overrideW?: number,
  overrideH?: number
): { width: number; height: number; customSize: boolean } {
  if (overrideW !== undefined || overrideH !== undefined) {
    return {
      width: Math.round(clamp(overrideW ?? fallbackW, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
      height: Math.round(clamp(overrideH ?? fallbackH, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
      customSize: true,
    };
  }
  if (design.defaultSize) {
    return {
      width: Math.round(clamp(design.defaultSize.width, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
      height: Math.round(clamp(design.defaultSize.height, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
      customSize: true,
    };
  }
  return {
    width: Math.round(clamp(fallbackW, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
    height: Math.round(clamp(fallbackH, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
    customSize: false,
  };
}

export interface CreateSingleArtboardOptions {
  projectName?: string;
  viewOverride?: ViewMode;
  paramsOverride?: Readonly<Record<string, number>>;
  widthOverride?: number;
  heightOverride?: number;
}

export function createSingleArtboardProject(
  design: DesignDefinition,
  viewportW: number,
  viewportH: number,
  options?: CreateSingleArtboardOptions
): ProjectSpec {
  const dims = resolveArtboardSize(
    design,
    viewportW,
    viewportH,
    options?.widthOverride,
    options?.heightOverride
  );
  const view = options?.viewOverride ?? design.defaultView ?? design.spec.view ?? 'amalgamation';
  const params = {
    ...getDefaultParamValues(design),
    ...(options?.paramsOverride ?? {}),
  };

  const item: ArtboardItem = {
    id: `${design.id}-1`,
    name: design.name,
    designId: design.id,
    x: 0,
    y: 0,
    width: dims.width,
    height: dims.height,
    zIndex: 1,
    view,
    params,
    overrides: {},
    customSize: dims.customSize,
  };

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: options?.projectName ?? 'Untitled Project',
    selectedId: item.id,
    artboards: [item],
  };
}

export interface CreateMultiDesignOptions {
  projectName?: string;
  viewOverride?: ViewMode;
}

export function createMultiDesignProject(
  designs: readonly DesignDefinition[],
  viewportW: number,
  viewportH: number,
  options?: CreateMultiDesignOptions
): ProjectSpec {
  if (designs.length === 0) {
    throw new Error('createMultiDesignProject requires at least one design');
  }
  if (designs.length === 1) {
    return createSingleArtboardProject(designs[0], viewportW, viewportH, options);
  }

  const sizes = designs.map((d) => ({
    design: d,
    width: Math.round(clamp(d.defaultSize?.width ?? 960, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
    height: Math.round(clamp(d.defaultSize?.height ?? 600, MIN_ASSET_SIZE, MAX_ASSET_SIZE)),
  }));

  const totalWidth =
    sizes.reduce((acc, s) => acc + s.width, 0) + ARTBOARD_GAP * Math.max(0, sizes.length - 1);

  let cursorX = -totalWidth * 0.5;
  const artboards: ArtboardItem[] = [];

  for (let i = 0; i < sizes.length; i++) {
    const { design, width, height } = sizes[i];
    const id = makeUniqueId(`${design.id}-1`, artboards);
    const centerX = Math.round(cursorX + width * 0.5);
    cursorX += width + ARTBOARD_GAP;

    artboards.push({
      id,
      name: design.name,
      designId: design.id,
      x: centerX,
      y: 0,
      width,
      height,
      zIndex: i + 1,
      view: options?.viewOverride ?? design.defaultView ?? design.spec.view ?? 'amalgamation',
      params: getDefaultParamValues(design),
      overrides: {},
      customSize: true,
    });
  }

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: options?.projectName ?? 'Multi-Asset Board',
    selectedId: artboards[0].id,
    artboards,
  };
}

export function getSelectedArtboard(project: ProjectSpec): ArtboardItem {
  return (
    project.artboards.find((a) => a.id === project.selectedId) ??
    project.artboards[0]
  );
}

export function getProjectBounds(project: ProjectSpec): WorldBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const a of project.artboards) {
    left = Math.min(left, a.x - a.width * 0.5);
    right = Math.max(right, a.x + a.width * 0.5);
    top = Math.min(top, a.y - a.height * 0.5);
    bottom = Math.max(bottom, a.y + a.height * 0.5);
  }

  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  return {
    left,
    top,
    right,
    bottom,
    width,
    height,
    centerX: (left + right) * 0.5,
    centerY: (top + bottom) * 0.5,
  };
}

export interface AddArtboardOptions {
  width?: number;
  height?: number;
  view?: ViewMode;
  name?: string;
}

export function addArtboard(
  project: ProjectSpec,
  design: DesignDefinition,
  options?: AddArtboardOptions
): ProjectSpec {
  const bounds = getProjectBounds(project);
  const selected = getSelectedArtboard(project);
  const fallbackW = selected.customSize ? selected.width : 960;
  const fallbackH = selected.customSize ? selected.height : 600;
  const dims = resolveArtboardSize(design, fallbackW, fallbackH, options?.width, options?.height);

  const id = makeUniqueId(`${design.id}-1`, project.artboards);
  const nextItem: ArtboardItem = {
    id,
    name: options?.name ?? design.name,
    designId: design.id,
    x: Math.round(bounds.right + ARTBOARD_GAP + dims.width * 0.5),
    y: Math.round(selected.y),
    width: dims.width,
    height: dims.height,
    zIndex: maxZIndex(project.artboards) + 1,
    view: options?.view ?? design.defaultView ?? design.spec.view ?? 'amalgamation',
    params: getDefaultParamValues(design),
    overrides: {},
    customSize: true,
  };

  return {
    ...project,
    selectedId: nextItem.id,
    artboards: [...project.artboards, nextItem],
  };
}

export function duplicateArtboard(project: ProjectSpec, id: string): ProjectSpec {
  const source = project.artboards.find((a) => a.id === id);
  if (!source) return project;

  const bounds = getProjectBounds(project);
  const copyId = makeUniqueId(`${source.designId}-1`, project.artboards);
  const clone: ArtboardItem = {
    ...source,
    id: copyId,
    name: `${source.name} Copy`,
    ...(source.externalSource ? { externalSource: { ...source.externalSource } } : {}),
    x: Math.round(bounds.right + ARTBOARD_GAP + source.width * 0.5),
    y: Math.round(source.y),
    zIndex: maxZIndex(project.artboards) + 1,
    params: { ...source.params },
    overrides: clonePlain(source.overrides),
    customSize: true,
  };

  return {
    ...project,
    selectedId: clone.id,
    artboards: [...project.artboards, clone],
  };
}

export function removeArtboard(project: ProjectSpec, id: string): ProjectSpec {
  if (project.artboards.length <= 1) return project;
  const nextArtboards = project.artboards.filter((a) => a.id !== id);
  if (nextArtboards.length === project.artboards.length) return project;

  let nextSelectedId = project.selectedId;
  if (nextSelectedId === id || !nextArtboards.some((a) => a.id === nextSelectedId)) {
    const topItem = nextArtboards.reduce((best, cur) => (cur.zIndex >= best.zIndex ? cur : best));
    nextSelectedId = topItem.id;
  }

  return {
    ...project,
    selectedId: nextSelectedId,
    artboards: nextArtboards,
  };
}

export function selectArtboard(
  project: ProjectSpec,
  id: string,
  bringForward = false
): ProjectSpec {
  const target = project.artboards.find((a) => a.id === id);
  if (!target) return project;

  if (!bringForward && project.selectedId === id) {
    return project;
  }

  const nextZ = bringForward ? maxZIndex(project.artboards) + 1 : target.zIndex;
  return {
    ...project,
    selectedId: id,
    artboards: bringForward
      ? project.artboards.map((a) => (a.id === id ? { ...a, zIndex: nextZ } : a))
      : project.artboards,
  };
}

export function updateArtboard(
  project: ProjectSpec,
  id: string,
  patch: Partial<Omit<ArtboardItem, 'id'>>
): ProjectSpec {
  return {
    ...project,
    artboards: project.artboards.map((a) => (a.id === id ? { ...a, ...patch } : a)),
  };
}

export function moveArtboardByScreenDelta(
  project: ProjectSpec,
  id: string,
  dxScreen: number,
  dyScreen: number,
  zoom: number
): ProjectSpec {
  const invZoom = 1 / Math.max(MIN_ZOOM, zoom);
  return {
    ...project,
    artboards: project.artboards.map((a) =>
      a.id === id
        ? {
            ...a,
            x: a.x + dxScreen * invZoom,
            y: a.y + dyScreen * invZoom,
            customSize: true,
          }
        : a
    ),
  };
}

export function resizeArtboardByHandle(
  project: ProjectSpec,
  id: string,
  originItem: ArtboardItem,
  handle: ResizeHandle,
  dxScreen: number,
  dyScreen: number,
  zoom: number,
  lockAspect = false
): ProjectSpec {
  const resized = applyAssetResize(
    {
      zoom,
      panX: 0,
      panY: 0,
      assetX: originItem.x,
      assetY: originItem.y,
      assetWidth: originItem.width,
      assetHeight: originItem.height,
      customSize: originItem.customSize,
    },
    handle,
    dxScreen,
    dyScreen,
    lockAspect
  );

  return updateArtboard(project, id, {
    x: resized.assetX,
    y: resized.assetY,
    width: resized.assetWidth,
    height: resized.assetHeight,
    customSize: true,
  });
}

export function fitBoundsToCamera(
  bounds: WorldBounds,
  viewportW: number,
  viewportH: number,
  paddingX = 64,
  paddingY = 128
): CameraState {
  const availW = Math.max(MIN_ASSET_SIZE, viewportW - paddingX);
  const availH = Math.max(MIN_ASSET_SIZE, viewportH - paddingY);
  const zoom = Math.min(
    1,
    Math.max(MIN_ZOOM, Math.min(availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height)))
  );
  return {
    zoom,
    panX: -bounds.centerX * zoom,
    panY: -bounds.centerY * zoom,
  };
}

export function getArtboardScreenRect(
  item: ArtboardItem,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): ScreenRect {
  const worldLeft = item.x - item.width * 0.5;
  const worldTop = item.y - item.height * 0.5;
  return {
    left: viewportW * 0.5 + camera.panX + worldLeft * camera.zoom,
    top: viewportH * 0.5 + camera.panY + worldTop * camera.zoom,
    width: item.width * camera.zoom,
    height: item.height * camera.zoom,
  };
}

export function isArtboardVisible(
  item: ArtboardItem,
  camera: CameraState,
  viewportW: number,
  viewportH: number,
  marginPx = 120
): boolean {
  const rect = getArtboardScreenRect(item, camera, viewportW, viewportH);
  return !(
    rect.left + rect.width < -marginPx ||
    rect.left > viewportW + marginPx ||
    rect.top + rect.height < -marginPx ||
    rect.top > viewportH + marginPx
  );
}

export function isProjectCanvasMode(project: ProjectSpec, camera: CameraState): boolean {
  if (project.artboards.length > 1) return true;
  if (camera.zoom < 0.999) return true;
  return getSelectedArtboard(project).customSize;
}

export function serializeProject(project: ProjectSpec): string {
  return JSON.stringify(project, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function parseExternalSource(raw: unknown, prefix: string): ExternalSourceSpec {
  if (!isPlainRecord(raw)) {
    throw new Error(`${prefix} must be a plain object`);
  }
  const kind = raw.kind;
  if (kind !== 'image' && kind !== 'video' && kind !== 'glsl') {
    throw new Error(`${prefix}.kind must be "image" | "video" | "glsl"`);
  }
  if (typeof raw.path !== 'string' || raw.path.trim().length === 0) {
    throw new Error(`${prefix}.path must be a non-empty string`);
  }
  if (kind === 'video') {
    if (
      raw.posterPath !== undefined &&
      (typeof raw.posterPath !== 'string' || raw.posterPath.trim().length === 0)
    ) {
      throw new Error(`${prefix}.posterPath must be a non-empty string when provided`);
    }
    return {
      kind: 'video',
      path: raw.path,
      ...(raw.posterPath !== undefined ? { posterPath: raw.posterPath } : {}),
    };
  }
  return { kind, path: raw.path };
}

export function slugifyStem(rawPath: string): string {
  const base = rawPath.split(/[\\/]/).pop() ?? rawPath;
  const stem = base.replace(/\.[^.]+$/, '');
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'asset';
}

export function titleFromPath(rawPath: string): string {
  const base = rawPath.split(/[\\/]/).pop() ?? rawPath;
  const stem = base.replace(/\.[^.]+$/, '').trim();
  return stem || 'External Asset';
}

export function externalDesignId(kind: ExternalSourceSpec['kind']): string {
  return `external-${kind}`;
}

function defaultExternalParams(kind: ExternalSourceSpec['kind']): Record<string, number> {
  if (kind === 'image') return { signalBoost: 1.15, motion: 0.5, glitch: 0.35 };
  if (kind === 'video') return { signalBoost: 1.08, motion: 0.25, glitch: 0.15 };
  return {};
}

export interface ExternalArtboardOptions {
  projectName?: string;
  view?: ViewMode;
  width?: number;
  height?: number;
  name?: string;
  params?: Readonly<Record<string, number>>;
  overrides?: PartialSceneSpec;
}

export function createExternalArtboardProject(
  source: ExternalSourceSpec,
  options?: ExternalArtboardOptions
): ProjectSpec {
  const width = Math.round(clamp(options?.width ?? 960, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const height = Math.round(clamp(options?.height ?? 600, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const slug = slugifyStem(source.path);
  const item: ArtboardItem = {
    id: `${slug}-1`,
    name: options?.name?.trim() || titleFromPath(source.path),
    designId: externalDesignId(source.kind),
    externalSource: { ...source },
    x: 0,
    y: 0,
    width,
    height,
    zIndex: 1,
    view: options?.view ?? 'amalgamation',
    params: { ...defaultExternalParams(source.kind), ...(options?.params ?? {}) },
    overrides: options?.overrides ? clonePlain(options.overrides) : {},
    customSize: true,
  };

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: options?.projectName ?? 'Untitled Project',
    selectedId: item.id,
    artboards: [item],
  };
}

export function addExternalArtboard(
  project: ProjectSpec,
  source: ExternalSourceSpec,
  options?: ExternalArtboardOptions
): ProjectSpec {
  const bounds = getProjectBounds(project);
  const selected = getSelectedArtboard(project);
  const width = Math.round(clamp(options?.width ?? 960, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const height = Math.round(clamp(options?.height ?? 600, MIN_ASSET_SIZE, MAX_ASSET_SIZE));
  const slug = slugifyStem(source.path);
  const id = makeUniqueId(`${slug}-1`, project.artboards);

  const nextItem: ArtboardItem = {
    id,
    name: options?.name?.trim() || titleFromPath(source.path),
    designId: externalDesignId(source.kind),
    externalSource: { ...source },
    x: Math.round(bounds.right + ARTBOARD_GAP + width * 0.5),
    y: Math.round(selected.y),
    width,
    height,
    zIndex: maxZIndex(project.artboards) + 1,
    view: options?.view ?? 'amalgamation',
    params: { ...defaultExternalParams(source.kind), ...(options?.params ?? {}) },
    overrides: options?.overrides ? clonePlain(options.overrides) : {},
    customSize: true,
  };

  return {
    ...project,
    selectedId: nextItem.id,
    artboards: [...project.artboards, nextItem],
  };
}

const STRING_SPEC_PATHS = new Set<string>([
  'routing.lensMode',
  'ascii.fontFamily',
  'ascii.ramp',
]);

const SPEC_SECTIONS = new Set<string>(['flow', 'palette', 'routing', 'pixel', 'ascii', 'crt', 'styles']);

export function applySpecPathPatch(
  baseOverrides: PartialSceneSpec,
  dotPath: string,
  rawValue: string
): PartialSceneSpec {
  const trimmedPath = dotPath.trim();
  const rawParts = trimmedPath.split('.');

  // Support 3-part styles.<styleId>.<paramKey> (or shorthand style.<styleId>.<paramKey>)
  if (rawParts.length === 3 && (rawParts[0] === 'styles' || rawParts[0] === 'style')) {
    const [, styleId, paramKey] = rawParts;
    if (!styleId || !paramKey) {
      throw new SpecValidationError([
        {
          path: trimmedPath,
          message: 'expected styles.<styleId>.<paramKey>',
          expected: 'e.g. styles.spiderverse.halftoneScale',
          received: dotPath,
        },
      ]);
    }
    const trimmedVal = rawValue.trim();
    const num = Number(trimmedVal);
    if (trimmedVal.length === 0 || !Number.isFinite(num)) {
      throw new SpecValidationError([
        {
          path: `styles.${styleId}.${paramKey}`,
          message: 'must be a finite number',
          expected: 'finite number',
          received: rawValue,
        },
      ]);
    }
    const next = clonePlain(baseOverrides);
    const prevStyles = (next.styles ?? {}) as Record<string, Record<string, number> | undefined>;
    next.styles = {
      ...prevStyles,
      [styleId]: {
        ...(prevStyles[styleId] ?? {}),
        [paramKey]: num,
      },
    };
    mergeAndValidateSpec(DEFAULT_SCENE_SPEC, next);
    return next;
  }

  if (rawParts.length !== 2 || !rawParts[0] || !rawParts[1]) {
    throw new SpecValidationError([
      {
        path: trimmedPath || 'set',
        message: 'expected dotted key path in <section>.<key> or styles.<styleId>.<key> form',
        expected: 'e.g. crt.bloomStrength, palette.cyan, or styles.spiderverse.inkStrength',
        received: dotPath,
      },
    ]);
  }
  const [section, key] = rawParts;
  if (!SPEC_SECTIONS.has(section) || section === 'styles') {
    throw new SpecValidationError([
      {
        path: trimmedPath,
        message:
          section === 'styles'
            ? 'styles override requires 3 parts: styles.<styleId>.<paramKey>'
            : `unknown spec section "${section}"`,
        expected: Array.from(SPEC_SECTIONS).join(' | '),
        received: section,
      },
    ]);
  }

  let parsedValue: string | number;
  if (section === 'palette' || STRING_SPEC_PATHS.has(trimmedPath)) {
    parsedValue = rawValue;
  } else {
    const trimmedVal = rawValue.trim();
    const num = Number(trimmedVal);
    if (trimmedVal.length === 0 || !Number.isFinite(num)) {
      throw new SpecValidationError([
        {
          path: trimmedPath,
          message: 'must be a finite number',
          expected: 'finite number',
          received: rawValue,
        },
      ]);
    }
    parsedValue = num;
  }

  const next = clonePlain(baseOverrides);
  const mutable = next as Record<string, Record<string, unknown> | undefined>;
  mutable[section] = {
    ...(mutable[section] ?? {}),
    [key]: parsedValue,
  };
  // Validate against DEFAULT_SCENE_SPEC so bad keys, bounds, or invariants fail immediately
  mergeAndValidateSpec(DEFAULT_SCENE_SPEC, next);
  return next;
}

function shellQuote(arg: string): string {
  if (/^[a-zA-Z0-9._:/\\=-]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

export interface BuildCliCommandOptions {
  projectFile?: string;
  width?: number;
  height?: number;
  time?: number;
  output?: string;
  format?: 'png' | 'mp4' | 'webm' | 'gif' | 'txt';
}

export function buildCliRenderCommand(item: ArtboardItem, opts?: BuildCliCommandOptions): string {
  const width = Math.round(opts?.width ?? item.width);
  const height = Math.round(opts?.height ?? item.height);
  const ext = opts?.format ?? 'png';
  const outName = opts?.output ?? `${slugifyStem(item.externalSource?.path ?? item.designId)}.${ext}`;
  const parts: string[] = ['pixciirt', 'render'];

  if (opts?.projectFile) {
    parts.push(shellQuote(opts.projectFile), '--item', shellQuote(item.id));
    if (width !== item.width || height !== item.height) {
      parts.push('--size', `${width}x${height}`);
    }
  } else {
    const target = item.externalSource?.path ?? item.designId;
    parts.push(shellQuote(target));
    parts.push('--view', item.view);
    parts.push('--size', `${width}x${height}`);
    for (const [k, v] of Object.entries(item.params)) {
      if (Number.isFinite(v)) {
        parts.push('--param', `${k}=${Number(v.toFixed(4))}`);
      }
    }
    for (const [section, sectionVal] of Object.entries(item.overrides)) {
      if (!sectionVal || typeof sectionVal !== 'object') continue;
      if (section === 'styles') {
        for (const [styleId, styleParams] of Object.entries(
          sectionVal as Record<string, unknown>
        )) {
          if (!styleParams || typeof styleParams !== 'object') continue;
          for (const [k, v] of Object.entries(styleParams as Record<string, unknown>)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              parts.push('--set', shellQuote(`styles.${styleId}.${k}=${v}`));
            }
          }
        }
        continue;
      }
      for (const [k, v] of Object.entries(sectionVal as Record<string, unknown>)) {
        if (typeof v === 'number' || typeof v === 'string') {
          parts.push('--set', shellQuote(`${section}.${k}=${v}`));
        }
      }
    }
  }

  if (opts?.time !== undefined && Number.isFinite(opts.time) && opts.time > 0) {
    parts.push('--time', String(Number(opts.time.toFixed(3))));
  }
  parts.push('-o', shellQuote(outName));
  return parts.join(' ');
}

export function parseProjectSpec(raw: unknown): ProjectSpec {
  const data = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (!isPlainRecord(data)) {
    throw new Error('ProjectSpec must be a plain JSON object');
  }
  if (data.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(`Unsupported project schemaVersion: ${String(data.schemaVersion)}`);
  }
  if (typeof data.name !== 'string' || data.name.trim().length === 0) {
    throw new Error('ProjectSpec.name must be a non-empty string');
  }
  if (!Array.isArray(data.artboards) || data.artboards.length === 0) {
    throw new Error('ProjectSpec.artboards must be a non-empty array');
  }

  const seenIds = new Set<string>();
  const artboards: ArtboardItem[] = [];

  for (let i = 0; i < data.artboards.length; i++) {
    const entry = data.artboards[i];
    if (!isPlainRecord(entry)) {
      throw new Error(`artboards[${i}] must be an object`);
    }
    if (typeof entry.id !== 'string' || entry.id.trim().length === 0) {
      throw new Error(`artboards[${i}].id must be a non-empty string`);
    }
    if (seenIds.has(entry.id)) {
      throw new Error(`Duplicate artboard id "${entry.id}"`);
    }
    seenIds.add(entry.id);

    if (typeof entry.designId !== 'string' || entry.designId.trim().length === 0) {
      throw new Error(`artboards[${i}].designId must be a non-empty string`);
    }
    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) {
      throw new Error(`artboards[${i}].name must be a non-empty string`);
    }
    for (const numField of ['x', 'y', 'width', 'height', 'zIndex'] as const) {
      const val = entry[numField];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new Error(`artboards[${i}].${numField} must be a finite number`);
      }
    }
    const width = Math.round(entry.width as number);
    const height = Math.round(entry.height as number);
    if (width < MIN_ASSET_SIZE || width > MAX_ASSET_SIZE || height < MIN_ASSET_SIZE || height > MAX_ASSET_SIZE) {
      throw new Error(
        `artboards[${i}] width/height must be in [${MIN_ASSET_SIZE}, ${MAX_ASSET_SIZE}]`
      );
    }
    if (typeof entry.view !== 'string' || !(VIEW_MODES as readonly string[]).includes(entry.view)) {
      throw new Error(`artboards[${i}].view is unsupported: ${String(entry.view)}`);
    }

    const params: Record<string, number> = {};
    if (entry.params !== undefined) {
      if (!isPlainRecord(entry.params)) {
        throw new Error(`artboards[${i}].params must be a plain object`);
      }
      for (const [k, v] of Object.entries(entry.params)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new Error(`artboards[${i}].params.${k} must be a finite number`);
        }
        params[k] = v;
      }
    }

    const overrides: PartialSceneSpec =
      entry.overrides === undefined
        ? {}
        : isPlainRecord(entry.overrides)
          ? (clonePlain(entry.overrides) as PartialSceneSpec)
          : (() => {
              throw new Error(`artboards[${i}].overrides must be a plain object`);
            })();

    const externalSource =
      entry.externalSource !== undefined
        ? parseExternalSource(entry.externalSource, `artboards[${i}].externalSource`)
        : undefined;

    artboards.push({
      id: entry.id,
      name: entry.name,
      designId: entry.designId,
      ...(externalSource ? { externalSource } : {}),
      x: entry.x as number,
      y: entry.y as number,
      width,
      height,
      zIndex: entry.zIndex as number,
      view: entry.view as ViewMode,
      params,
      overrides,
      customSize: Boolean(entry.customSize),
    });
  }

  if (typeof data.selectedId !== 'string' || !seenIds.has(data.selectedId)) {
    throw new Error('ProjectSpec.selectedId must reference a valid artboard id');
  }

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: data.name,
    selectedId: data.selectedId,
    artboards,
  };
}
