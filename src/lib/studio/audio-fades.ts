export const DEFAULT_AUDIO_FADE_DURATION = 0;
export const AUDIO_FADE_DURATION_MAX = 3;

function clampFadeDuration(duration: number): number {
  return Number.isFinite(duration)
    ? Math.min(AUDIO_FADE_DURATION_MAX, Math.max(0, duration))
    : DEFAULT_AUDIO_FADE_DURATION;
}

export function getSongFadeGain(
  time: number,
  songDuration: number,
  fadeInDuration: number,
  fadeOutDuration: number,
): number {
  if (!Number.isFinite(songDuration) || songDuration <= 0) return 1;

  const currentTime = Number.isFinite(time) ? Math.min(songDuration, Math.max(0, time)) : 0;
  const fadeIn = clampFadeDuration(fadeInDuration);
  const fadeOut = clampFadeDuration(fadeOutDuration);
  const fadeInGain = fadeIn > 0 ? Math.min(1, currentTime / fadeIn) : 1;
  const fadeOutGain = fadeOut > 0 ? Math.min(1, (songDuration - currentTime) / fadeOut) : 1;
  return Math.max(0, Math.min(fadeInGain, fadeOutGain));
}

export function applySongFadeToSamples(
  samples: Float32Array,
  sourceOffsetFrame: number,
  sampleRate: number,
  songDuration: number,
  fadeInDuration: number,
  fadeOutDuration: number,
): void {
  if (
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(songDuration) ||
    songDuration <= 0
  ) {
    return;
  }

  const fadeIn = clampFadeDuration(fadeInDuration);
  const fadeOut = clampFadeDuration(fadeOutDuration);
  if (fadeIn === 0 && fadeOut === 0) return;

  const sourceStart = Math.max(0, Math.trunc(sourceOffsetFrame));
  const fadeInEnd = Math.ceil(fadeIn * sampleRate);
  const fadeOutStart = Math.floor((songDuration - fadeOut) * sampleRate);
  for (let index = 0; index < samples.length; index++) {
    const frame = sourceStart + index;
    if ((fadeIn === 0 || frame >= fadeInEnd) && (fadeOut === 0 || frame <= fadeOutStart)) continue;
    samples[index] =
      (samples[index] ?? 0) * getSongFadeGain(frame / sampleRate, songDuration, fadeIn, fadeOut);
  }
}
