import type { PartialSceneSpec, ViewMode } from '../engine/types';

export const PROJECT_SCHEMA_VERSION = 1 as const;
export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 8.0;
export const MIN_ASSET_SIZE = 160;
export const MAX_ASSET_SIZE = 2400;

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type ExternalSourceKind = 'image' | 'video' | 'glsl';

export type ExternalSourceSpec =
  | { kind: 'image'; path: string }
  | { kind: 'video'; path: string; posterPath?: string }
  | { kind: 'glsl'; path: string };

export const DEFAULT_EXTERNAL_PARAMS: Record<ExternalSourceKind, Readonly<Record<string, number>>> = {
  image: { signalBoost: 1.12, motion: 0.35, glitch: 0.2 },
  video: { signalBoost: 1.08, motion: 0.25, glitch: 0.15 },
  glsl: {},
};

export interface ArtboardItem {
  id: string;
  name: string;
  designId: string;
  externalSource?: ExternalSourceSpec;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  view: ViewMode;
  params: Record<string, number>;
  overrides: PartialSceneSpec;
  customSize: boolean;
}

export interface ProjectSpec {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  name: string;
  selectedId: string;
  artboards: ArtboardItem[];
}

export interface WorldBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface CameraState {
  zoom: number;
  panX: number;
  panY: number;
}
