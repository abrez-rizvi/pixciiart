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
  ArtboardItem,
  CameraState,
  DEFAULT_EXTERNAL_PARAMS,
  ExternalSourceSpec,
  MAX_ASSET_SIZE,
  MAX_ZOOM,
  MIN_ASSET_SIZE,
  MIN_ZOOM,
  PROJECT_SCHEMA_VERSION,
  ProjectSpec,
  ResizeHandle,
  ScreenRect,
  WorldBounds,
} from './types';

export const ARTBOARD_GAP = 72;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clampDim = (value: number) => Math.round(clamp(value, MIN_ASSET_SIZE, MAX_ASSET_SIZE));

function makeUniqueId(baseId: string, existing: readonly ArtboardItem[]): string {
  const taken = new Set(existing.map((a) => a.id));
  if (!taken.has(baseId)) return baseId;
  let n = 2;
  while (taken.has(`${baseId}-${n}`)) n++;
  return `${baseId}-${n}`;
}

const maxZIndex = (artboards: readonly ArtboardItem[]) => artboards.reduce((m, a) => (a.zIndex > m ? a.zIndex : m), 0);

function resolveArtboardSize(
  design: DesignDefinition, fallbackW: number, fallbackH: number, overrideW?: number, overrideH?: number
): { width: number; height: number; customSize: boolean } {
  if (overrideW !== undefined || overrideH !== undefined) {
    return { width: clampDim(overrideW ?? fallbackW), height: clampDim(overrideH ?? fallbackH), customSize: true };
  }
  if (design.defaultSize) {
    return { width: clampDim(design.defaultSize.width), height: clampDim(design.defaultSize.height), customSize: true };
  }
  return { width: clampDim(fallbackW), height: clampDim(fallbackH), customSize: false };
}

const wrapSingleProject = (item: ArtboardItem, projectName?: string): ProjectSpec => ({
  schemaVersion: PROJECT_SCHEMA_VERSION,
  name: projectName ?? 'Untitled Project',
  selectedId: item.id,
  artboards: [item],
});

const appendArtboard = (project: ProjectSpec, nextItem: ArtboardItem): ProjectSpec => ({
  ...project,
  selectedId: nextItem.id,
  artboards: [...project.artboards, nextItem],
});

function nextAppendCoords(project: ProjectSpec, width: number): { x: number; y: number; zIndex: number } {
  const bounds = getProjectBounds(project);
  const selected = getSelectedArtboard(project);
  return {
    x: Math.round(bounds.right + ARTBOARD_GAP + width * 0.5),
    y: Math.round(selected.y),
    zIndex: maxZIndex(project.artboards) + 1,
  };
}

function buildDesignItem(
  id: string, design: DesignDefinition, x: number, y: number, width: number, height: number, zIndex: number, customSize: boolean,
  opts?: { viewOverride?: ViewMode; name?: string; paramsOverride?: Readonly<Record<string, number>> }
): ArtboardItem {
  return {
    id, name: opts?.name ?? design.name, designId: design.id, x, y, width, height, zIndex,
    view: opts?.viewOverride ?? design.defaultView ?? design.spec.view ?? 'amalgamation',
    params: { ...getDefaultParamValues(design), ...(opts?.paramsOverride ?? {}) },
    overrides: {}, customSize,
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
  design: DesignDefinition, viewportW: number, viewportH: number, options?: CreateSingleArtboardOptions
): ProjectSpec {
  const dims = resolveArtboardSize(design, viewportW, viewportH, options?.widthOverride, options?.heightOverride);
  return wrapSingleProject(
    buildDesignItem(`${design.id}-1`, design, 0, 0, dims.width, dims.height, 1, dims.customSize, {
      viewOverride: options?.viewOverride,
      paramsOverride: options?.paramsOverride,
    }),
    options?.projectName
  );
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
  if (designs.length === 0) throw new Error('createMultiDesignProject requires at least one design');
  if (designs.length === 1) return createSingleArtboardProject(designs[0], viewportW, viewportH, options);

  const sizes = designs.map((d) => ({
    design: d,
    width: clampDim(d.defaultSize?.width ?? 960),
    height: clampDim(d.defaultSize?.height ?? 600),
  }));
  const totalWidth = sizes.reduce((acc, s) => acc + s.width, 0) + ARTBOARD_GAP * (sizes.length - 1);

  let cursorX = -totalWidth * 0.5;
  const artboards: ArtboardItem[] = [];
  for (let i = 0; i < sizes.length; i++) {
    const { design, width, height } = sizes[i];
    artboards.push(
      buildDesignItem(
        makeUniqueId(`${design.id}-1`, artboards),
        design,
        Math.round(cursorX + width * 0.5),
        0,
        width,
        height,
        i + 1,
        true,
        { viewOverride: options?.viewOverride }
      )
    );
    cursorX += width + ARTBOARD_GAP;
  }

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: options?.projectName ?? 'Multi-Asset Board',
    selectedId: artboards[0].id,
    artboards,
  };
}

export function getSelectedArtboard(project: ProjectSpec): ArtboardItem {
  return project.artboards.find((a) => a.id === project.selectedId) ?? project.artboards[0];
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
  return { left, top, right, bottom, width, height, centerX: (left + right) * 0.5, centerY: (top + bottom) * 0.5 };
}

export interface AddArtboardOptions {
  width?: number;
  height?: number;
  view?: ViewMode;
  name?: string;
}

export function addArtboard(project: ProjectSpec, design: DesignDefinition, options?: AddArtboardOptions): ProjectSpec {
  const selected = getSelectedArtboard(project);
  const dims = resolveArtboardSize(
    design, selected.customSize ? selected.width : 960, selected.customSize ? selected.height : 600, options?.width, options?.height
  );
  const { x, y, zIndex } = nextAppendCoords(project, dims.width);
  return appendArtboard(
    project,
    buildDesignItem(makeUniqueId(`${design.id}-1`, project.artboards), design, x, y, dims.width, dims.height, zIndex, true, {
      viewOverride: options?.view,
      name: options?.name,
    })
  );
}

export function duplicateArtboard(project: ProjectSpec, id: string): ProjectSpec {
  const source = project.artboards.find((a) => a.id === id);
  if (!source) return project;
  const { x, y, zIndex } = nextAppendCoords(project, source.width);
  return appendArtboard(project, {
    ...source,
    id: makeUniqueId(`${source.designId}-1`, project.artboards),
    name: `${source.name} Copy`,
    ...(source.externalSource ? { externalSource: { ...source.externalSource } } : {}),
    x, y, zIndex,
    params: { ...source.params },
    overrides: structuredClone(source.overrides),
    customSize: true,
  });
}

export function removeArtboard(project: ProjectSpec, id: string): ProjectSpec {
  if (project.artboards.length <= 1) return project;
  const nextArtboards = project.artboards.filter((a) => a.id !== id);
  if (nextArtboards.length === project.artboards.length) return project;

  let nextSelectedId = project.selectedId;
  if (nextSelectedId === id || !nextArtboards.some((a) => a.id === nextSelectedId)) {
    nextSelectedId = nextArtboards.reduce((best, cur) => (cur.zIndex >= best.zIndex ? cur : best)).id;
  }
  return { ...project, selectedId: nextSelectedId, artboards: nextArtboards };
}

export function selectArtboard(project: ProjectSpec, id: string, bringForward = false): ProjectSpec {
  const target = project.artboards.find((a) => a.id === id);
  if (!target || (!bringForward && project.selectedId === id)) return project;
  const nextZ = bringForward ? maxZIndex(project.artboards) + 1 : target.zIndex;
  return {
    ...project,
    selectedId: id,
    artboards: bringForward ? project.artboards.map((a) => (a.id === id ? { ...a, zIndex: nextZ } : a)) : project.artboards,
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
      a.id === id ? { ...a, x: a.x + dxScreen * invZoom, y: a.y + dyScreen * invZoom, customSize: true } : a
    ),
  };
}

export function resizeArtboardByHandle(
  project: ProjectSpec, id: string, originItem: ArtboardItem, handle: ResizeHandle,
  dxScreen: number, dyScreen: number, zoom: number, lockAspect = false
): ProjectSpec {
  const invZoom = 1 / Math.max(MIN_ZOOM, zoom);
  const dwX = dxScreen * invZoom;
  const dwY = dyScreen * invZoom;
  const left0 = originItem.x - originItem.width * 0.5;
  const right0 = originItem.x + originItem.width * 0.5;
  const top0 = originItem.y - originItem.height * 0.5;
  const bottom0 = originItem.y + originItem.height * 0.5;

  const movesW = handle.includes('w'), movesE = handle.includes('e');
  const movesN = handle.includes('n'), movesS = handle.includes('s');

  let left = movesW ? clamp(left0 + dwX, right0 - MAX_ASSET_SIZE, right0 - MIN_ASSET_SIZE) : left0;
  let right = movesE ? clamp(right0 + dwX, left0 + MIN_ASSET_SIZE, left0 + MAX_ASSET_SIZE) : right0;
  let top = movesN ? clamp(top0 + dwY, bottom0 - MAX_ASSET_SIZE, bottom0 - MIN_ASSET_SIZE) : top0;
  let bottom = movesS ? clamp(bottom0 + dwY, top0 + MIN_ASSET_SIZE, top0 + MAX_ASSET_SIZE) : bottom0;

  if (lockAspect) {
    const aspect = originItem.width / Math.max(1, originItem.height);
    let w = right - left, h = bottom - top;
    const fitW = () => { h = clamp(w / aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE); w = clamp(h * aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE); };
    const fitH = () => { w = clamp(h * aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE); h = clamp(w / aspect, MIN_ASSET_SIZE, MAX_ASSET_SIZE); };
    if ((movesW || movesE) && !(movesN || movesS)) {
      fitW();
      top = originItem.y - h * 0.5;
      bottom = originItem.y + h * 0.5;
    } else if ((movesN || movesS) && !(movesW || movesE)) {
      fitH();
      left = originItem.x - w * 0.5;
      right = originItem.x + w * 0.5;
    } else if (Math.abs(w - originItem.width) >= Math.abs(h - originItem.height) * aspect) fitW();
    else fitH();
    if (movesW) left = right0 - w; else if (movesE) right = left0 + w;
    if (movesN) top = bottom0 - h; else if (movesS) bottom = top0 + h;
  }

  const nextWidth = clampDim(right - left);
  const nextHeight = clampDim(bottom - top);
  if (movesW && !movesE) left = right - nextWidth; else right = left + nextWidth;
  if (movesN && !movesS) top = bottom - nextHeight; else bottom = top + nextHeight;

  return updateArtboard(project, id, {
    x: (left + right) * 0.5, y: (top + bottom) * 0.5, width: nextWidth, height: nextHeight, customSize: true,
  });
}

export function zoomCameraAtPoint(
  camera: CameraState,
  nextZoom: number,
  screenX: number,
  screenY: number,
  viewportW: number,
  viewportH: number
): CameraState {
  const safeNext = clamp(Number.isFinite(nextZoom) ? nextZoom : camera.zoom, MIN_ZOOM, MAX_ZOOM);
  const snappedZoom = Math.abs(safeNext - 1) < 0.002 ? 1 : safeNext;
  const cx = viewportW * 0.5;
  const cy = viewportH * 0.5;
  const worldX = (screenX - cx - camera.panX) / camera.zoom;
  const worldY = (screenY - cy - camera.panY) / camera.zoom;
  return {
    zoom: snappedZoom,
    panX: screenX - cx - worldX * snappedZoom,
    panY: screenY - cy - worldY * snappedZoom,
  };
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
  return { zoom, panX: -bounds.centerX * zoom, panY: -bounds.centerY * zoom };
}

export function getArtboardScreenRect(
  item: ArtboardItem,
  camera: CameraState,
  viewportW: number,
  viewportH: number
): ScreenRect {
  return {
    left: viewportW * 0.5 + camera.panX + (item.x - item.width * 0.5) * camera.zoom,
    top: viewportH * 0.5 + camera.panY + (item.y - item.height * 0.5) * camera.zoom,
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
  return project.artboards.length > 1 || camera.zoom < 0.999 || getSelectedArtboard(project).customSize;
}

export function serializeProject(project: ProjectSpec): string {
  return JSON.stringify(project, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertNonEmptyString(val: unknown, label: string): string {
  if (typeof val !== 'string' || !val.trim()) throw new Error(`${label} must be a non-empty string`);
  return val;
}

function assertFiniteNum(val: unknown, label: string): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) throw new Error(`${label} must be a finite number`);
  return val;
}

function parseExternalSource(raw: unknown, prefix: string): ExternalSourceSpec {
  if (!isPlainRecord(raw)) throw new Error(`${prefix} must be a plain object`);
  const kind = raw.kind;
  if (kind !== 'image' && kind !== 'video' && kind !== 'glsl') {
    throw new Error(`${prefix}.kind must be "image" | "video" | "glsl"`);
  }
  const srcPath = assertNonEmptyString(raw.path, `${prefix}.path`);
  if (kind === 'video' && raw.posterPath !== undefined) {
    return { kind: 'video', path: srcPath, posterPath: assertNonEmptyString(raw.posterPath, `${prefix}.posterPath`) };
  }
  return { kind, path: srcPath };
}

export function slugifyStem(rawPath: string): string {
  const base = rawPath.split(/[\\/]/).pop() ?? rawPath;
  return base.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
}

export function titleFromPath(rawPath: string): string {
  const base = rawPath.split(/[\\/]/).pop() ?? rawPath;
  return base.replace(/\.[^.]+$/, '').trim() || 'External Asset';
}

export function externalDesignId(kind: ExternalSourceSpec['kind']): string {
  return `external-${kind}`;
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

function buildExternalItem(
  id: string,
  x: number,
  y: number,
  zIndex: number,
  source: ExternalSourceSpec,
  options?: ExternalArtboardOptions
): ArtboardItem {
  return {
    id,
    name: options?.name?.trim() || titleFromPath(source.path),
    designId: externalDesignId(source.kind),
    externalSource: { ...source },
    x,
    y,
    width: clampDim(options?.width ?? 960),
    height: clampDim(options?.height ?? 600),
    zIndex,
    view: options?.view ?? 'amalgamation',
    params: { ...DEFAULT_EXTERNAL_PARAMS[source.kind], ...(options?.params ?? {}) },
    overrides: options?.overrides ? structuredClone(options.overrides) : {},
    customSize: true,
  };
}

export function createExternalArtboardProject(source: ExternalSourceSpec, options?: ExternalArtboardOptions): ProjectSpec {
  return wrapSingleProject(buildExternalItem(`${slugifyStem(source.path)}-1`, 0, 0, 1, source, options), options?.projectName);
}

export function addExternalArtboard(project: ProjectSpec, source: ExternalSourceSpec, options?: ExternalArtboardOptions): ProjectSpec {
  const { x, y, zIndex } = nextAppendCoords(project, clampDim(options?.width ?? 960));
  return appendArtboard(project, buildExternalItem(makeUniqueId(`${slugifyStem(source.path)}-1`, project.artboards), x, y, zIndex, source, options));
}

const STRING_SPEC_PATHS = new Set(['routing.lensMode', 'ascii.fontFamily', 'ascii.ramp']);
const SPEC_SECTIONS = new Set(['flow', 'palette', 'routing', 'pixel', 'ascii', 'crt', 'styles']);

function parseFiniteSpecNumber(rawValue: string, pathLabel: string): number {
  const trimmed = rawValue.trim();
  const num = Number(trimmed);
  if (!trimmed || !Number.isFinite(num)) {
    throw new SpecValidationError([{ path: pathLabel, message: 'must be a finite number', expected: 'finite number', received: rawValue }]);
  }
  return num;
}

export function applySpecPathPatch(
  baseOverrides: PartialSceneSpec,
  dotPath: string,
  rawValue: string
): PartialSceneSpec {
  const trimmedPath = dotPath.trim();
  const parts = trimmedPath.split('.');
  const next = structuredClone(baseOverrides);

  if (parts.length === 3 && (parts[0] === 'styles' || parts[0] === 'style')) {
    const [, styleId, paramKey] = parts;
    if (!styleId || !paramKey) {
      throw new SpecValidationError([{ path: trimmedPath, message: 'expected styles.<styleId>.<paramKey>', expected: 'e.g. styles.spiderverse.halftoneScale', received: dotPath }]);
    }
    const num = parseFiniteSpecNumber(rawValue, `styles.${styleId}.${paramKey}`);
    const prevStyles = (next.styles ?? {}) as Record<string, Record<string, number> | undefined>;
    next.styles = { ...prevStyles, [styleId]: { ...(prevStyles[styleId] ?? {}), [paramKey]: num } };
    mergeAndValidateSpec(DEFAULT_SCENE_SPEC, next);
    return next;
  }

  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new SpecValidationError([{ path: trimmedPath || 'set', message: 'expected dotted key path in <section>.<key> or styles.<styleId>.<key> form', expected: 'e.g. crt.bloomStrength, palette.cyan, or styles.spiderverse.inkStrength', received: dotPath }]);
  }
  const [section, key] = parts;
  if (!SPEC_SECTIONS.has(section) || section === 'styles') {
    throw new SpecValidationError([{
      path: trimmedPath,
      message: section === 'styles' ? 'styles override requires 3 parts: styles.<styleId>.<paramKey>' : `unknown spec section "${section}"`,
      expected: Array.from(SPEC_SECTIONS).join(' | '),
      received: section,
    }]);
  }

  const parsedValue = section === 'palette' || STRING_SPEC_PATHS.has(trimmedPath)
    ? rawValue
    : parseFiniteSpecNumber(rawValue, trimmedPath);

  const mutable = next as Record<string, Record<string, unknown> | undefined>;
  mutable[section] = { ...(mutable[section] ?? {}), [key]: parsedValue };
  mergeAndValidateSpec(DEFAULT_SCENE_SPEC, next);
  return next;
}

const shellQuote = (arg: string) => (/^[a-zA-Z0-9._:/\\=-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`);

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
    if (width !== item.width || height !== item.height) parts.push('--size', `${width}x${height}`);
  } else {
    parts.push(shellQuote(item.externalSource?.path ?? item.designId), '--view', item.view, '--size', `${width}x${height}`);
    for (const [k, v] of Object.entries(item.params)) {
      if (Number.isFinite(v)) parts.push('--param', `${k}=${Number(v.toFixed(4))}`);
    }
    for (const [section, sectionVal] of Object.entries(item.overrides)) {
      if (!sectionVal || typeof sectionVal !== 'object') continue;
      if (section === 'styles') {
        for (const [styleId, styleParams] of Object.entries(sectionVal as Record<string, unknown>)) {
          if (!styleParams || typeof styleParams !== 'object') continue;
          for (const [k, v] of Object.entries(styleParams as Record<string, unknown>)) {
            if (typeof v === 'number' && Number.isFinite(v)) parts.push('--set', shellQuote(`styles.${styleId}.${k}=${v}`));
          }
        }
        continue;
      }
      for (const [k, v] of Object.entries(sectionVal as Record<string, unknown>)) {
        if (typeof v === 'number' || typeof v === 'string') parts.push('--set', shellQuote(`${section}.${k}=${v}`));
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
  if (!isPlainRecord(data)) throw new Error('ProjectSpec must be a plain JSON object');
  if (data.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(`Unsupported project schemaVersion: ${String(data.schemaVersion)}`);
  }
  const name = assertNonEmptyString(data.name, 'ProjectSpec.name');
  if (!Array.isArray(data.artboards) || data.artboards.length === 0) {
    throw new Error('ProjectSpec.artboards must be a non-empty array');
  }

  const seenIds = new Set<string>();
  const artboards: ArtboardItem[] = data.artboards.map((entry, i) => {
    if (!isPlainRecord(entry)) throw new Error(`artboards[${i}] must be an object`);
    const id = assertNonEmptyString(entry.id, `artboards[${i}].id`);
    if (seenIds.has(id)) throw new Error(`Duplicate artboard id "${id}"`);
    seenIds.add(id);

    const designId = assertNonEmptyString(entry.designId, `artboards[${i}].designId`);
    const itemName = assertNonEmptyString(entry.name, `artboards[${i}].name`);
    const x = assertFiniteNum(entry.x, `artboards[${i}].x`);
    const y = assertFiniteNum(entry.y, `artboards[${i}].y`);
    const width = Math.round(assertFiniteNum(entry.width, `artboards[${i}].width`));
    const height = Math.round(assertFiniteNum(entry.height, `artboards[${i}].height`));
    const zIndex = assertFiniteNum(entry.zIndex, `artboards[${i}].zIndex`);
    if (width < MIN_ASSET_SIZE || width > MAX_ASSET_SIZE || height < MIN_ASSET_SIZE || height > MAX_ASSET_SIZE) {
      throw new Error(`artboards[${i}] width/height must be in [${MIN_ASSET_SIZE}, ${MAX_ASSET_SIZE}]`);
    }
    if (typeof entry.view !== 'string' || !(VIEW_MODES as readonly string[]).includes(entry.view)) {
      throw new Error(`artboards[${i}].view is unsupported: ${String(entry.view)}`);
    }

    const params: Record<string, number> = {};
    if (entry.params !== undefined) {
      if (!isPlainRecord(entry.params)) throw new Error(`artboards[${i}].params must be a plain object`);
      for (const [k, v] of Object.entries(entry.params)) {
        params[k] = assertFiniteNum(v, `artboards[${i}].params.${k}`);
      }
    }

    let overrides: PartialSceneSpec = {};
    if (entry.overrides !== undefined) {
      if (!isPlainRecord(entry.overrides)) throw new Error(`artboards[${i}].overrides must be a plain object`);
      overrides = structuredClone(entry.overrides) as PartialSceneSpec;
    }

    return {
      id,
      name: itemName,
      designId,
      ...(entry.externalSource !== undefined
        ? { externalSource: parseExternalSource(entry.externalSource, `artboards[${i}].externalSource`) }
        : {}),
      x,
      y,
      width,
      height,
      zIndex,
      view: entry.view as ViewMode,
      params,
      overrides,
      customSize: Boolean(entry.customSize),
    };
  });

  if (typeof data.selectedId !== 'string' || !seenIds.has(data.selectedId)) {
    throw new Error('ProjectSpec.selectedId must reference a valid artboard id');
  }

  return { schemaVersion: PROJECT_SCHEMA_VERSION, name, selectedId: data.selectedId, artboards };
}
