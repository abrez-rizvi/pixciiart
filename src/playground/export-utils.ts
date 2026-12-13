import { ViewMode } from '../engine/index';

export type ExportSizePreset = 'asset' | '1280x720' | '1920x1080' | '1080x1080' | 'custom';

export const MIN_EXPORT_DIM = 160;
export const MAX_EXPORT_DIM = 3840;

const PRESET_DIMENSIONS: Record<
  Exclude<ExportSizePreset, 'asset' | 'custom'>,
  { width: number; height: number }
> = {
  '1280x720': { width: 1280, height: 720 },
  '1920x1080': { width: 1920, height: 1080 },
  '1080x1080': { width: 1080, height: 1080 },
};

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

function assertExportDim(label: string, value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < MIN_EXPORT_DIM ||
    value > MAX_EXPORT_DIM
  ) {
    throw new Error(
      `Export ${label} must be an integer between ${MIN_EXPORT_DIM} and ${MAX_EXPORT_DIM}`
    );
  }
  return value;
}

export function resolveExportDimensions(
  preset: ExportSizePreset,
  assetWidth: number,
  assetHeight: number,
  customWidth?: number,
  customHeight?: number
): { width: number; height: number } {
  if (preset === 'asset') {
    return {
      width: Math.max(MIN_EXPORT_DIM, Math.min(MAX_EXPORT_DIM, Math.round(assetWidth))),
      height: Math.max(MIN_EXPORT_DIM, Math.min(MAX_EXPORT_DIM, Math.round(assetHeight))),
    };
  }
  if (preset !== 'custom') {
    return { ...PRESET_DIMENSIONS[preset] };
  }

  return {
    width: assertExportDim('width', customWidth),
    height: assertExportDim('height', customHeight),
  };
}

export function buildExportFilename(
  view: ViewMode,
  width: number,
  height: number,
  ext: 'png' | 'webm' | 'txt',
  designId?: string
): string {
  const slug = designId
    ? designId
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : '';
  const prefix = slug ? `pixciirt-${slug}` : 'pixciirt';
  return `${prefix}-${view}-${Math.round(width)}x${Math.round(height)}.${ext}`;
}

export function pickSupportedWebmMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): string | null {
  if (!isTypeSupported) return null;
  for (const candidate of WEBM_MIME_CANDIDATES) {
    if (isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return null;
}
