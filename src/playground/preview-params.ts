import { VIEW_MODES, ViewMode } from '../engine/index';
import { MAX_ASSET_SIZE, MIN_ASSET_SIZE } from '../project/types';

export interface PreviewUrlParams {
  designId?: string;
  designIds?: string[];
  view?: ViewMode;
  time?: number;
  autoplay?: boolean;
  width?: number;
  height?: number;
  hud: boolean;
  controlsOpen: boolean;
  headless: boolean;
  sync?: boolean;
  params: Record<string, number>;
  warnings: string[];
}

function readBool(query: URLSearchParams, key: string, warnings: string[]): boolean | undefined {
  const raw = query.get(key);
  if (raw === null) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  warnings.push(`Ignored invalid URL ${key}="${raw}"`);
  return undefined;
}

function parseAssetDim(raw: string, label: string, warnings: string[]): number | undefined {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < MIN_ASSET_SIZE || num > MAX_ASSET_SIZE) {
    warnings.push(`Ignored invalid URL ${label}="${raw}" (expected integer in ${MIN_ASSET_SIZE}..${MAX_ASSET_SIZE})`);
    return undefined;
  }
  return num;
}

export function parsePreviewParams(search: string): PreviewUrlParams {
  const warnings: string[] = [];
  const result: PreviewUrlParams = { hud: true, controlsOpen: false, headless: false, params: {}, warnings };
  if (!search) return result;

  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const design = query.get('design')?.trim();
  if (design) result.designId = design;

  const designsRaw = query.get('designs');
  if (designsRaw !== null) {
    const parsedIds = designsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (parsedIds.length > 0) result.designIds = parsedIds;
    else warnings.push(`Ignored empty URL designs="${designsRaw}"`);
  }

  const viewRaw = query.get('view')?.trim().toLowerCase();
  if (viewRaw !== undefined) {
    if ((VIEW_MODES as readonly string[]).includes(viewRaw)) result.view = viewRaw as ViewMode;
    else warnings.push(`Ignored invalid URL view="${viewRaw}"`);
  }

  const timeRaw = query.get('t');
  if (timeRaw !== null) {
    const t = Number(timeRaw);
    if (Number.isFinite(t) && t >= 0) result.time = t;
    else warnings.push(`Ignored invalid URL t="${timeRaw}" (expected number >= 0)`);
  }

  const playVal = readBool(query, 'play', warnings);
  if (playVal !== undefined) result.autoplay = playVal;
  else if (result.time !== undefined) result.autoplay = false;

  const wRaw = query.get('w');
  if (wRaw !== null) result.width = parseAssetDim(wRaw, 'w', warnings);
  const hRaw = query.get('h');
  if (hRaw !== null) result.height = parseAssetDim(hRaw, 'h', warnings);

  result.hud = readBool(query, 'hud', warnings) ?? true;
  result.controlsOpen = readBool(query, 'controls', warnings) ?? false;
  result.headless = readBool(query, 'headless', warnings) ?? false;
  const syncVal = readBool(query, 'sync', warnings);
  if (syncVal !== undefined) result.sync = syncVal;

  for (const [key, value] of query.entries()) {
    if (!key.startsWith('p.') || key.length <= 2) continue;
    const num = Number(value);
    if (Number.isFinite(num)) result.params[key.slice(2)] = num;
    else warnings.push(`Ignored invalid URL param ${key}="${value}"`);
  }

  return result;
}
