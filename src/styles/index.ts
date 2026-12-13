export interface StyleParamDef {
  key: string;
  uniform: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  integer?: boolean;
  format?: (value: number) => string;
}

export interface StyleDefinition {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  order?: number;
  bloomMultiplier: number;
  bloomThresholdScale?: number;
  vignetteScale?: number;
  timeQuantizeParam?: string;
  params: readonly StyleParamDef[];
}

export type PluggableStyleId = 'spiderverse';

const STYLE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function validateStyleDefinition(def: StyleDefinition): void {
  if (!def || typeof def !== 'object') throw new Error('Style definition must be an object');
  if (typeof def.id !== 'string' || !STYLE_ID_RE.test(def.id)) {
    throw new Error(`Invalid style id "${String(def.id)}"`);
  }
  if (typeof def.name !== 'string' || !def.name.trim()) {
    throw new Error(`Style "${def.id}": name must be non-empty`);
  }
  if (typeof def.shortLabel !== 'string' || !def.shortLabel.trim()) {
    throw new Error(`Style "${def.id}": shortLabel must be non-empty`);
  }
  if (!Number.isFinite(def.bloomMultiplier) || def.bloomMultiplier < 0) {
    throw new Error(`Style "${def.id}": bloomMultiplier must be >= 0`);
  }
  if (!Array.isArray(def.params)) throw new Error(`Style "${def.id}": params must be an array`);

  const seenKeys = new Set<string>();
  for (const p of def.params) {
    if (!p.key || seenKeys.has(p.key)) {
      throw new Error(`Style "${def.id}": duplicate or empty param key "${p.key}"`);
    }
    seenKeys.add(p.key);
    if (!p.uniform || !p.uniform.startsWith('u_')) {
      throw new Error(`Style "${def.id}" param "${p.key}": uniform must start with "u_"`);
    }
    if (
      !Number.isFinite(p.min) ||
      !Number.isFinite(p.max) ||
      !Number.isFinite(p.step) ||
      !Number.isFinite(p.defaultValue) ||
      p.min >= p.max ||
      p.step <= 0 ||
      p.defaultValue < p.min ||
      p.defaultValue > p.max
    ) {
      throw new Error(`Style "${def.id}" param "${p.key}": invalid bounds/defaultValue`);
    }
    if (p.integer && !Number.isInteger(p.defaultValue)) {
      throw new Error(`Style "${def.id}" param "${p.key}": integer defaultValue required`);
    }
  }
}

export const SPIDERVERSE_STYLE: StyleDefinition = {
  id: 'spiderverse',
  name: 'Spider-Verse',
  shortLabel: 'Spider-Verse',
  description:
    'Halftone Ben-Day dots, directional shadow ink hatching, bold comic outlines, CMYK print split, and stepped frame cadence.',
  order: 10,
  bloomMultiplier: 0.32,
  bloomThresholdScale: 1.15,
  vignetteScale: 0.24,
  timeQuantizeParam: 'frameStep',
  params: [
    { key: 'halftoneStrength', uniform: 'u_halftoneStrength', label: 'Ben-Day Dots', min: 0, max: 1.4, step: 0.05, defaultValue: 0.78 },
    { key: 'halftoneScale', uniform: 'u_halftoneScale', label: 'Dot Scale', min: 0.5, max: 2.2, step: 0.05, defaultValue: 1.0 },
    { key: 'hatchStrength', uniform: 'u_hatchStrength', label: 'Ink Hatching', min: 0, max: 1.4, step: 0.05, defaultValue: 0.72 },
    { key: 'inkStrength', uniform: 'u_inkStrength', label: 'Ink Outlines', min: 0, max: 1.5, step: 0.05, defaultValue: 0.9 },
    { key: 'colorBands', uniform: 'u_colorBands', label: 'Color Bands', min: 2, max: 12, step: 1, defaultValue: 5, integer: true, format: (v) => String(Math.round(v)) },
    { key: 'misregistration', uniform: 'u_misregistration', label: 'CMYK Split', min: 0, max: 1.5, step: 0.05, defaultValue: 0.58 },
    { key: 'frameStep', uniform: 'u_frameStep', label: 'Frame Step', min: 0, max: 24, step: 1, defaultValue: 12, integer: true, format: (v) => (v <= 0 ? 'Smooth' : `${Math.round(v)} fps`) },
    { key: 'paperGrain', uniform: 'u_paperGrain', label: 'Paper Grain', min: 0, max: 1.0, step: 0.05, defaultValue: 0.25 },
  ],
};

const RAW_STYLES: readonly StyleDefinition[] = [SPIDERVERSE_STYLE];
for (const style of RAW_STYLES) validateStyleDefinition(style);

export const REGISTERED_STYLES: readonly StyleDefinition[] = [...RAW_STYLES].sort(
  (a, b) => (a.order ?? 100) - (b.order ?? 100) || a.name.localeCompare(b.name)
);
export const REGISTERED_STYLE_IDS = REGISTERED_STYLES.map((s) => s.id) as PluggableStyleId[];
const STYLE_BY_ID = new Map<string, StyleDefinition>(REGISTERED_STYLES.map((s) => [s.id, s]));

export function getAllStyles(): readonly StyleDefinition[] {
  return REGISTERED_STYLES;
}

export function getStyleById(id: string): StyleDefinition | undefined {
  return STYLE_BY_ID.get(id);
}

export function isPluggableStyle(id: string): id is PluggableStyleId {
  return STYLE_BY_ID.has(id);
}

export function getDefaultStyleParams(style: StyleDefinition): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of style.params) out[p.key] = p.defaultValue;
  return out;
}

export function getDefaultStyleParamsMap(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const style of REGISTERED_STYLES) out[style.id] = getDefaultStyleParams(style);
  return out;
}

export function quantizeStyleTime(
  simTime: number,
  style: StyleDefinition,
  styleParams?: Readonly<Record<string, number>>
): number {
  if (!style.timeQuantizeParam) return simTime;
  const paramDef = style.params.find((p) => p.key === style.timeQuantizeParam);
  const fps = styleParams?.[style.timeQuantizeParam] ?? paramDef?.defaultValue ?? 0;
  if (!Number.isFinite(fps) || fps <= 0) return simTime;
  return Math.floor(simTime * fps) / fps;
}
