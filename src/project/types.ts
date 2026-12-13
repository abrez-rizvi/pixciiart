import type { PartialSceneSpec, ViewMode } from '../engine/index';

export const PROJECT_SCHEMA_VERSION = 1 as const;

export interface ArtboardItem {
  id: string;
  name: string;
  designId: string;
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
