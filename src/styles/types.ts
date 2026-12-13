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

const STYLE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function validateStyleDefinition(def: StyleDefinition): void {
  if (!def || typeof def !== 'object') {
    throw new Error('Style definition must be an object');
  }
  if (typeof def.id !== 'string' || !STYLE_ID_RE.test(def.id)) {
    throw new Error(`Invalid style id "${String(def.id)}"`);
  }
  if (typeof def.name !== 'string' || def.name.trim().length === 0) {
    throw new Error(`Style "${def.id}": name must be non-empty`);
  }
  if (typeof def.shortLabel !== 'string' || def.shortLabel.trim().length === 0) {
    throw new Error(`Style "${def.id}": shortLabel must be non-empty`);
  }
  if (!Number.isFinite(def.bloomMultiplier) || def.bloomMultiplier < 0) {
    throw new Error(`Style "${def.id}": bloomMultiplier must be >= 0`);
  }
  if (!Array.isArray(def.params)) {
    throw new Error(`Style "${def.id}": params must be an array`);
  }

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
