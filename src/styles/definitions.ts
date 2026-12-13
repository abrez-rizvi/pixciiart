import { SPIDERVERSE_STYLE } from './spiderverse';
import { StyleDefinition, validateStyleDefinition } from './types';

export type PluggableStyleId = 'spiderverse';

const RAW_STYLES: readonly StyleDefinition[] = [SPIDERVERSE_STYLE];

for (const style of RAW_STYLES) {
  validateStyleDefinition(style);
}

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
  for (const param of style.params) {
    out[param.key] = param.defaultValue;
  }
  return out;
}

export function getDefaultStyleParamsMap(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const style of REGISTERED_STYLES) {
    out[style.id] = getDefaultStyleParams(style);
  }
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
