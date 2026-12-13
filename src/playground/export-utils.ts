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

  if (
    typeof customWidth !== 'number' ||
    !Number.isFinite(customWidth) ||
    !Number.isInteger(customWidth) ||
    customWidth < MIN_EXPORT_DIM ||
    customWidth > MAX_EXPORT_DIM
  ) {
    throw new Error(`Export width must be an integer between ${MIN_EXPORT_DIM} and ${MAX_EXPORT_DIM}`);
  }
  if (
    typeof customHeight !== 'number' ||
    !Number.isFinite(customHeight) ||
    !Number.isInteger(customHeight) ||
    customHeight < MIN_EXPORT_DIM ||
    customHeight > MAX_EXPORT_DIM
  ) {
    throw new Error(
      `Export height must be an integer between ${MIN_EXPORT_DIM} and ${MAX_EXPORT_DIM}`
    );
  }

  return { width: customWidth, height: customHeight };
}

export function buildExportFilename(
  view: ViewMode,
  width: number,
  height: number,
  ext: 'png' | 'webm' | 'txt'
): string {
  return `pixciirt-${view}-${Math.round(width)}x${Math.round(height)}.${ext}`;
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
