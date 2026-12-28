import type { QualityPreset } from "./quality";

export const MAX_SAVED_RENDER_VIDEO_BYTES = 300 * 1024 * 1024;
export const RENDER_AUDIO_BITRATE = 128_000;

const RENDER_SIZE_HEADROOM = 0.9;

export function getRenderVideoBitrate(
  preset: Pick<QualityPreset, "bitrate">,
  durationSeconds: number,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return preset.bitrate;

  const totalBitrateBudget = Math.floor(
    (MAX_SAVED_RENDER_VIDEO_BYTES * 8 * RENDER_SIZE_HEADROOM) / durationSeconds,
  );
  return Math.max(500_000, Math.min(preset.bitrate, totalBitrateBudget - RENDER_AUDIO_BITRATE));
}
