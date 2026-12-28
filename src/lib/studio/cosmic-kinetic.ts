import type { TimedWord } from "./timed-captions";

export const COSMIC_FPS = 24;
export const COSMIC_FRAME_COUNT = 516;
export const COSMIC_LAST_FRAME = COSMIC_FRAME_COUNT - 1;
export const COSMIC_PREVIEW_DURATION = COSMIC_FRAME_COUNT / COSMIC_FPS;

export type CosmicBackgroundId = "nebula" | "turquoise-tunnel";
export type CosmicEffectId = "drop-in" | "ghost-zoom" | "stack";
export type KineticWord = TimedWord;

export type CosmicReferenceCue = {
  startFrame: number;
  endFrame: number;
  label: string;
  background?: CosmicBackgroundId;
  effect?: CosmicEffectId;
  note?: string;
};

export const COSMIC_REFERENCE_CUES: CosmicReferenceCue[] = [
  { startFrame: 0, endFrame: 4, label: "A · Nebula Horizon · kirish", background: "nebula" },
  { startFrame: 5, endFrame: 14, label: "W1 · DropIn", background: "nebula", effect: "drop-in" },
  { startFrame: 15, endFrame: 23, label: "W1 GhostZoom · W2", background: "nebula", effect: "ghost-zoom" },
  { startFrame: 69, endFrame: 90, label: "C · Turquoise Tunnel · W6/W7", background: "turquoise-tunnel" },
  {
    startFrame: 151,
    endFrame: 164,
    label: "D · Stack · W12/W13",
    effect: "stack",
    note: "Stack tayyor. D foni keyingi bosqichda qo‘shiladi.",
  },
  {
    startFrame: 180,
    endFrame: 204,
    label: "D · Stack · W15/W16",
    effect: "stack",
    note: "Stack tayyor. D foni keyingi bosqichda qo‘shiladi.",
  },
];

export function buildKineticWords(text: string, wordTimings: TimedWord[], duration: number): KineticWord[] {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return [];

  const timings = wordTimings.filter(
    (word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start,
  );
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : COSMIC_PREVIEW_DURATION;

  return tokens.map((word, index) => {
    if (timings.length > 0) {
      const sourceIndex = Math.min(timings.length - 1, Math.floor((index / tokens.length) * timings.length));
      const nextSourceIndex = Math.min(
        timings.length - 1,
        Math.max(sourceIndex, Math.ceil(((index + 1) / tokens.length) * timings.length) - 1),
      );
      const sourceStart = timings[sourceIndex]?.start ?? 0;
      const sourceEnd = timings[nextSourceIndex]?.end ?? sourceStart;
      return { text: word, start: Math.max(0, sourceStart), end: Math.max(sourceStart, sourceEnd) };
    }

    const start = tokens.length === 1 ? 0 : (index / tokens.length) * safeDuration;
    const end = tokens.length === 1 ? safeDuration : ((index + 1) / tokens.length) * safeDuration;
    return { text: word, start, end };
  });
}

export function getActiveKineticWordIndex(words: KineticWord[], time: number): number {
  let activeIndex = -1;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (!word || word.start > time) break;
    activeIndex = index;
  }

  const activeWord = words[activeIndex];
  if (!activeWord || time > activeWord.end) return -1;
  return activeIndex;
}

export function getCosmicReferenceCue(frame: number): CosmicReferenceCue | null {
  return COSMIC_REFERENCE_CUES.find((cue) => frame >= cue.startFrame && frame <= cue.endFrame) ?? null;
}

export function easeOutCubic(progress: number): number {
  const clampedProgress = Math.max(0, Math.min(1, progress));
  return 1 - (1 - clampedProgress) ** 3;
}
