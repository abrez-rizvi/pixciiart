import { DesignDefinition, validateDesignDefinition } from './types';

interface DesignModule {
  default?: DesignDefinition;
}

const modules = import.meta.glob<DesignModule>(['./*.ts', '!./types.ts', '!./registry.ts'], {
  eager: true,
});

function loadDesigns(): readonly DesignDefinition[] {
  const list: DesignDefinition[] = [];
  const seenIds = new Set<string>();

  for (const [path, mod] of Object.entries(modules)) {
    const def = mod?.default;
    if (!def) {
      throw new Error(`Design module "${path}" must have a default export`);
    }
    validateDesignDefinition(def);
    if (seenIds.has(def.id)) {
      throw new Error(`Duplicate design id "${def.id}" found in "${path}"`);
    }
    seenIds.add(def.id);
    list.push(def);
  }

  list.sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.name.localeCompare(b.name));
  return list;
}

const REGISTERED_DESIGNS: readonly DesignDefinition[] = loadDesigns();
const DESIGN_BY_ID = new Map<string, DesignDefinition>(REGISTERED_DESIGNS.map((d) => [d.id, d]));

export function getAllDesigns(): readonly DesignDefinition[] {
  return REGISTERED_DESIGNS;
}

export function getDesignById(id: string): DesignDefinition | undefined {
  return DESIGN_BY_ID.get(id);
}

export function getDefaultDesign(): DesignDefinition {
  const flow = DESIGN_BY_ID.get('flow-ribbons');
  if (flow) return flow;
  if (REGISTERED_DESIGNS.length === 0) {
    throw new Error('No designs registered under src/designs/');
  }
  return REGISTERED_DESIGNS[0];
}
