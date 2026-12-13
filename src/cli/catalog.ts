import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DesignDefinition, DesignKind, DesignParamDef } from '../designs/types';
import {
  ASCII_NUM_RULES,
  CRT_NUM_RULES,
  DEFAULT_SCENE_SPEC,
  FLOW_NUM_RULES,
  LENS_MODES,
  PALETTE_KEYS,
  PIXEL_NUM_RULES,
  PartialSceneSpec,
  ROUTING_NUM_RULES,
  VIEW_MODES,
  ViewMode,
} from '../engine/types';
import { MAX_ASSET_SIZE, MIN_ASSET_SIZE } from '../playground/viewport';
import { PROJECT_SCHEMA_VERSION } from '../project/types';
import { getAllStyles } from '../styles/definitions';

export interface DesignCatalogEntry {
  id: string;
  name: string;
  description: string;
  kind: DesignKind;
  badge?: string;
  order?: number;
  defaultView: ViewMode;
  defaultSize?: { width: number; height: number };
  params: readonly DesignParamDef[];
  defaultParams: Record<string, number>;
}

let cachedCatalog: readonly DesignCatalogEntry[] | null = null;

function resolveCatalogPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sibling = path.resolve(here, 'design-catalog.json');
  if (fs.existsSync(sibling)) return sibling;
  const distSibling = path.resolve(here, '../../dist-cli/design-catalog.json');
  if (fs.existsSync(distSibling)) return distSibling;
  const cwdSibling = path.resolve(process.cwd(), 'dist-cli/design-catalog.json');
  return cwdSibling;
}

export function getDesignCatalog(): readonly DesignCatalogEntry[] {
  if (cachedCatalog) return cachedCatalog;
  const catalogPath = resolveCatalogPath();
  if (!fs.existsSync(catalogPath)) {
    throw new Error(
      `Design catalog not found at "${catalogPath}". Run "npm run build" first.`
    );
  }
  const raw = fs.readFileSync(catalogPath, 'utf8');
  cachedCatalog = JSON.parse(raw) as DesignCatalogEntry[];
  return cachedCatalog;
}

export function findCatalogDesign(id: string): DesignCatalogEntry | undefined {
  return getDesignCatalog().find((d) => d.id === id);
}

export function catalogEntryToDesignStub(entry: DesignCatalogEntry): DesignDefinition {
  const baseSpec: PartialSceneSpec =
    entry.kind === 'glsl'
      ? {
          view: entry.defaultView,
          source: { type: 'glsl', fragmentShader: 'void main() {}' },
        }
      : { view: entry.defaultView };

  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    kind: entry.kind,
    ...(entry.badge ? { badge: entry.badge } : {}),
    ...(entry.order !== undefined ? { order: entry.order } : {}),
    defaultView: entry.defaultView,
    ...(entry.defaultSize ? { defaultSize: entry.defaultSize } : {}),
    spec: baseSpec,
    params: entry.params,
  };
}

export function getSerializableStyles() {
  return getAllStyles().map((style) => ({
    id: style.id,
    name: style.name,
    shortLabel: style.shortLabel,
    description: style.description,
    ...(style.order !== undefined ? { order: style.order } : {}),
    bloomMultiplier: style.bloomMultiplier,
    ...(style.timeQuantizeParam ? { timeQuantizeParam: style.timeQuantizeParam } : {}),
    params: style.params.map(({ format: _format, ...rest }) => rest),
  }));
}

export function buildCliSchemaDocument() {
  let designs: readonly DesignCatalogEntry[] = [];
  try {
    designs = getDesignCatalog();
  } catch {
    designs = [];
  }

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    views: VIEW_MODES,
    lensModes: LENS_MODES,
    artboardBounds: {
      minSize: MIN_ASSET_SIZE,
      maxSize: MAX_ASSET_SIZE,
      exportMaxSize: 3840,
    },
    specDefaults: {
      view: DEFAULT_SCENE_SPEC.view,
      flow: DEFAULT_SCENE_SPEC.flow,
      palette: DEFAULT_SCENE_SPEC.palette,
      routing: DEFAULT_SCENE_SPEC.routing,
      pixel: DEFAULT_SCENE_SPEC.pixel,
      ascii: DEFAULT_SCENE_SPEC.ascii,
      crt: DEFAULT_SCENE_SPEC.crt,
      styles: DEFAULT_SCENE_SPEC.styles,
    },
    specRules: {
      flow: FLOW_NUM_RULES,
      palette: PALETTE_KEYS,
      routing: {
        ...ROUTING_NUM_RULES,
        lensMode: LENS_MODES,
      },
      pixel: {
        ...PIXEL_NUM_RULES,
        ditherMatrix: [2, 4],
      },
      ascii: {
        ...ASCII_NUM_RULES,
        fontFamily: 'non-empty string',
        ramp: '2..32 printable ASCII chars',
      },
      crt: CRT_NUM_RULES,
      styles: getSerializableStyles(),
    },
    styles: getSerializableStyles(),
    designs,
    commands: ['init', 'list', 'schema', 'add', 'set', 'validate', 'serve', 'render'],
  };
}
