import { VIEW_MODES, ViewMode } from '../engine/index';
import { MAX_ASSET_SIZE, MIN_ASSET_SIZE } from './viewport';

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

function parseBoolParam(raw: string): boolean | null {
  const lower = raw.trim().toLowerCase();
  if (lower === '1' || lower === 'true' || lower === 'yes') return true;
  if (lower === '0' || lower === 'false' || lower === 'no') return false;
  return null;
}

function parseAssetDim(raw: string, label: string, warnings: string[]): number | undefined {
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < MIN_ASSET_SIZE || num > MAX_ASSET_SIZE) {
    warnings.push(
      `Ignored invalid URL ${label}="${raw}" (expected integer in ${MIN_ASSET_SIZE}..${MAX_ASSET_SIZE})`
    );
    return undefined;
  }
  return num;
}

export function parsePreviewParams(search: string): PreviewUrlParams {
  const result: PreviewUrlParams = {
    hud: true,
    controlsOpen: false,
    headless: false,
    params: {},
    warnings: [],
  };

  if (!search) return result;
  const query = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const design = query.get('design')?.trim();
  if (design) {
    result.designId = design;
  }

  const designsRaw = query.get('designs');
  if (designsRaw !== null) {
    const parsedIds = designsRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parsedIds.length > 0) {
      result.designIds = parsedIds;
    } else {
      result.warnings.push(`Ignored empty URL designs="${designsRaw}"`);
    }
  }

  const viewRaw = query.get('view')?.trim().toLowerCase();
  if (viewRaw !== undefined) {
    if ((VIEW_MODES as readonly string[]).includes(viewRaw)) {
      result.view = viewRaw as ViewMode;
    } else {
      result.warnings.push(`Ignored invalid URL view="${viewRaw}"`);
    }
  }

  const timeRaw = query.get('t');
  if (timeRaw !== null) {
    const t = Number(timeRaw);
    if (Number.isFinite(t) && t >= 0) {
      result.time = t;
    } else {
      result.warnings.push(`Ignored invalid URL t="${timeRaw}" (expected number >= 0)`);
    }
  }

  const playRaw = query.get('play');
  if (playRaw !== null) {
    const parsedPlay = parseBoolParam(playRaw);
    if (parsedPlay !== null) {
      result.autoplay = parsedPlay;
    } else {
      result.warnings.push(`Ignored invalid URL play="${playRaw}"`);
    }
  } else if (result.time !== undefined) {
    // Freezing on an explicit timestamp defaults to paused unless play=1 is given
    result.autoplay = false;
  }

  const wRaw = query.get('w');
  if (wRaw !== null) {
    result.width = parseAssetDim(wRaw, 'w', result.warnings);
  }
  const hRaw = query.get('h');
  if (hRaw !== null) {
    result.height = parseAssetDim(hRaw, 'h', result.warnings);
  }

  const hudRaw = query.get('hud');
  if (hudRaw !== null) {
    const parsedHud = parseBoolParam(hudRaw);
    if (parsedHud !== null) {
      result.hud = parsedHud;
    } else {
      result.warnings.push(`Ignored invalid URL hud="${hudRaw}"`);
    }
  }

  const controlsRaw = query.get('controls');
  if (controlsRaw !== null) {
    const parsedControls = parseBoolParam(controlsRaw);
    if (parsedControls !== null) {
      result.controlsOpen = parsedControls;
    } else {
      result.warnings.push(`Ignored invalid URL controls="${controlsRaw}"`);
    }
  }

  const headlessRaw = query.get('headless');
  if (headlessRaw !== null) {
    const parsedHeadless = parseBoolParam(headlessRaw);
    if (parsedHeadless !== null) {
      result.headless = parsedHeadless;
    } else {
      result.warnings.push(`Ignored invalid URL headless="${headlessRaw}"`);
    }
  }

  const syncRaw = query.get('sync');
  if (syncRaw !== null) {
    const parsedSync = parseBoolParam(syncRaw);
    if (parsedSync !== null) {
      result.sync = parsedSync;
    } else {
      result.warnings.push(`Ignored invalid URL sync="${syncRaw}"`);
    }
  }

  for (const [key, value] of query.entries()) {
    if (!key.startsWith('p.') || key.length <= 2) continue;
    const paramKey = key.slice(2);
    const num = Number(value);
    if (Number.isFinite(num)) {
      result.params[paramKey] = num;
    } else {
      result.warnings.push(`Ignored invalid URL param ${key}="${value}"`);
    }
  }

  return result;
}
