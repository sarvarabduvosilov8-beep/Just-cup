export type QualityId = "720p" | "1080p" | "2k";

export type QualityPreset = {
  id: QualityId;
  label: string;
  hint: string;
  width: number;
  height: number;
  bitrate: number;
};

export const QUALITY_PRESETS: readonly QualityPreset[] = [
  { id: "720p", label: "720p", hint: "Tezkor eksport", width: 720, height: 1280, bitrate: 2_000_000 },
  { id: "1080p", label: "1080p", hint: "Full HD", width: 1080, height: 1920, bitrate: 4_000_000 },
  { id: "2k", label: "2K", hint: "QHD · yuqori bitrate", width: 1440, height: 2560, bitrate: 12_000_000 },
];

export const DEFAULT_QUALITY: QualityId = "1080p";

export function getQuality(id: QualityId): QualityPreset {
  const preset = QUALITY_PRESETS.find((q) => q.id === id);
  if (!preset) throw new Error(`Unknown quality: ${id}`);
  return preset;
}
