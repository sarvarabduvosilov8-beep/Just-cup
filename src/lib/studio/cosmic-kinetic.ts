import type { TimedWord } from "./timed-captions";

export const COSMIC_FPS = 24;
export const COSMIC_FRAME_COUNT = 516;
export const COSMIC_LAST_FRAME = COSMIC_FRAME_COUNT - 1;
export const COSMIC_PREVIEW_DURATION = COSMIC_FRAME_COUNT / COSMIC_FPS;
export const COSMIC_WIDTH = 9;
export const COSMIC_HEIGHT = 16;
export const COSMIC_EXPORT_WIDTH = 1080;
export const COSMIC_EXPORT_HEIGHT = 1920;
export const COSMIC_BPM = 86;
export const COSMIC_BEAT_FRAMES = (COSMIC_FPS * 60) / COSMIC_BPM;
export const COSMIC_BEATS_PER_BAR = 4;
export const COSMIC_BAR_FRAMES = COSMIC_BEAT_FRAMES * COSMIC_BEATS_PER_BAR;
export const COSMIC_WATERMARK_START_FRAME = 444;
export const COSMIC_WATERMARK_END_FRAME = 462;
export const COSMIC_WATERMARK_FADE_FRAMES = 3;
export const COSMIC_OUTRO_START_FRAME = 463;
export const COSMIC_FLASH_START_FRAME = 500;
export const COSMIC_BRAND_FLASH_LENGTH = 3;
export const COSMIC_BLACKOUT_START_FRAME = 512;

export const COSMIC_COLORS = {
  black: "#03040a",
  white: "#EEE8D8",
  turquoise: "#2FB8B0",
  red: "#6E1F1A",
} as const;

export type CosmicBackgroundId =
  | "nebula"
  | "ink-smoke"
  | "turquoise-tunnel"
  | "star-aurora"
  | "light-loops"
  | "liquid-chrome"
  | "user-media";
export type CosmicBackgroundSetting = CosmicBackgroundId | "auto";
export type CosmicEffectId =
  | "drop-in"
  | "ghost-zoom"
  | "giant-pass"
  | "ink-reveal"
  | "through-letter"
  | "letter-by-letter"
  | "stack"
  | "side-by-side"
  | "scatter"
  | "echo-tunnel"
  | "glow-pulse"
  | "outro";
export type CosmicEffectSetting = CosmicEffectId | "auto";
export type KineticWord = TimedWord;

export const COSMIC_BACKGROUNDS: readonly {
  id: CosmicBackgroundId;
  letter: string;
  label: string;
}[] = [
  { id: "nebula", letter: "A", label: "Nebula Horizon" },
  { id: "ink-smoke", letter: "B", label: "Ink & Smoke" },
  { id: "turquoise-tunnel", letter: "C", label: "Turquoise Tunnel" },
  { id: "star-aurora", letter: "D", label: "Star Aurora" },
  { id: "light-loops", letter: "E", label: "White Light Loops" },
  { id: "liquid-chrome", letter: "F", label: "Liquid Chrome" },
  { id: "user-media", letter: "G", label: "Media qatlami" },
];

export const COSMIC_EFFECTS: readonly { id: CosmicEffectId; label: string }[] = [
  { id: "drop-in", label: "DropIn" },
  { id: "ghost-zoom", label: "GhostZoom" },
  { id: "giant-pass", label: "GiantPass" },
  { id: "ink-reveal", label: "InkReveal" },
  { id: "through-letter", label: "ThroughLetter" },
  { id: "letter-by-letter", label: "LetterByLetter" },
  { id: "stack", label: "Stack" },
  { id: "side-by-side", label: "SideBySide" },
  { id: "scatter", label: "Scatter" },
  { id: "echo-tunnel", label: "EchoTunnel" },
  { id: "glow-pulse", label: "GlowPulse" },
  { id: "outro", label: "Outro" },
];

export function getCosmicBackgroundLabel(id: CosmicBackgroundId): string {
  const background = COSMIC_BACKGROUNDS.find((item) => item.id === id);
  return background ? `${background.letter} · ${background.label}` : id;
}

export function getCosmicEffectLabel(id: CosmicEffectId): string {
  return COSMIC_EFFECTS.find((item) => item.id === id)?.label ?? id;
}

export type CosmicReferenceCue = {
  startFrame: number;
  endFrame: number;
  label: string;
  background: CosmicBackgroundId;
  effect?: CosmicEffectId;
  note?: string;
};

/** The written 516-frame storyboard: every frame belongs to exactly one cue. */
export const COSMIC_REFERENCE_CUES: CosmicReferenceCue[] = [
  { startFrame: 0, endFrame: 4, label: "A · Nebula Horizon · kirish", background: "nebula" },
  { startFrame: 5, endFrame: 14, label: "W1 · DropIn", background: "nebula", effect: "drop-in" },
  { startFrame: 15, endFrame: 24, label: "W1 GhostZoom · W2", background: "nebula", effect: "ghost-zoom" },
  { startFrame: 25, endFrame: 31, label: "W3 · GiantPass", background: "nebula", effect: "giant-pass" },
  { startFrame: 32, endFrame: 39, label: "W3 · InkReveal", background: "ink-smoke", effect: "ink-reveal" },
  { startFrame: 40, endFrame: 47, label: "W4 · Ink → Cream", background: "ink-smoke", effect: "ink-reveal" },
  {
    startFrame: 48,
    endFrame: 52,
    label: "W4 · ThroughLetter",
    background: "ink-smoke",
    effect: "through-letter",
  },
  {
    startFrame: 53,
    endFrame: 68,
    label: "B · Ink & Smoke · W5 LetterByLetter",
    background: "ink-smoke",
    effect: "letter-by-letter",
  },
  {
    startFrame: 69,
    endFrame: 90,
    label: "C · Turquoise Tunnel · W6/W7",
    background: "turquoise-tunnel",
  },
  { startFrame: 91, endFrame: 111, label: "C pan · W8/W9", background: "turquoise-tunnel" },
  {
    startFrame: 112,
    endFrame: 127,
    label: "E · White Light Loops · W10",
    background: "light-loops",
  },
  {
    startFrame: 128,
    endFrame: 150,
    label: "W11 · GiantPass",
    background: "light-loops",
    effect: "giant-pass",
  },
  {
    startFrame: 151,
    endFrame: 164,
    label: "D · Star Aurora · W12/W13 Stack",
    background: "star-aurora",
    effect: "stack",
  },
  { startFrame: 165, endFrame: 179, label: "D · Star Aurora · W14", background: "star-aurora" },
  {
    startFrame: 180,
    endFrame: 204,
    label: "D · Star Aurora · W15/W16 Stack",
    background: "star-aurora",
    effect: "stack",
  },
  { startFrame: 205, endFrame: 223, label: "G · Media layer · W17", background: "user-media" },
  {
    startFrame: 224,
    endFrame: 252,
    label: "ThroughLetter → C",
    background: "turquoise-tunnel",
    effect: "through-letter",
  },
  { startFrame: 253, endFrame: 272, label: "G · Media pause · W18", background: "user-media" },
  {
    startFrame: 273,
    endFrame: 297,
    label: "W19 · EchoTunnel",
    background: "turquoise-tunnel",
    effect: "echo-tunnel",
  },
  {
    startFrame: 298,
    endFrame: 340,
    label: "Echo harflar va flash",
    background: "turquoise-tunnel",
    effect: "echo-tunnel",
  },
  {
    startFrame: 341,
    endFrame: 356,
    label: "W20/W21/W22 · SideBySide",
    background: "star-aurora",
    effect: "side-by-side",
  },
  {
    startFrame: 357,
    endFrame: 395,
    label: "W23 · Scatter",
    background: "ink-smoke",
    effect: "scatter",
  },
  { startFrame: 396, endFrame: 408, label: "W24 · Star Aurora", background: "star-aurora" },
  {
    startFrame: 409,
    endFrame: 443,
    label: "W25/W26 · GlowPulse",
    background: "star-aurora",
    effect: "glow-pulse",
  },
  {
    startFrame: 444,
    endFrame: 462,
    label: "W27/W28 · Watermark",
    background: "star-aurora",
    effect: "glow-pulse",
  },
  {
    startFrame: 463,
    endFrame: 484,
    label: "F · Liquid Chrome · Outro",
    background: "liquid-chrome",
    effect: "outro",
  },
  {
    startFrame: 485,
    endFrame: 499,
    label: "F · Liquid Chrome · W29",
    background: "liquid-chrome",
    effect: "outro",
  },
  { startFrame: 500, endFrame: 515, label: "Brand flashes → qora", background: "liquid-chrome" },
];

export function getCosmicReferenceCue(frame: number): CosmicReferenceCue | null {
  return (
    COSMIC_REFERENCE_CUES.find((cue) => frame >= cue.startFrame && frame <= cue.endFrame) ?? null
  );
}

export function buildKineticWords(
  text: string,
  wordTimings: TimedWord[],
  duration: number,
): KineticWord[] {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return [];

  const timings = wordTimings.filter(
    (word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start,
  );
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : COSMIC_PREVIEW_DURATION;

  return tokens.map((word, index) => {
    if (timings.length > 0) {
      const sourceIndex = Math.min(
        timings.length - 1,
        Math.floor((index / tokens.length) * timings.length),
      );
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

export function easeOutCubic(progress: number): number {
  const clampedProgress = Math.max(0, Math.min(1, progress));
  return 1 - (1 - clampedProgress) ** 3;
}

export function easeInOutCubic(progress: number): number {
  const clamped = Math.max(0, Math.min(1, progress));
  return clamped < 0.5 ? 4 * clamped ** 3 : 1 - (-2 * clamped + 2) ** 3 / 2;
}

/** Deterministic 0..1 value from an integer seed (mulberry32-like hash). */
export function seededUnit(seed: number): number {
  let value = (Math.imul(seed | 0, 0x9e3779b1) + 0x85ebca6b) | 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x2c1b3c6d);
  value ^= value >>> 12;
  value = Math.imul(value, 0x297a2d39);
  value ^= value >>> 15;
  return ((value >>> 0) % 100000) / 100000;
}

const APOSTROPHES = new Set(["'", "’", "‘", "ʻ", "ʼ", "`"]);
const NARROW_GLYPHS = new Set(["I", "J", "1", ".", ",", ":", ";", "!", "|", "İ"]);

/** Visual width of a lyric word in glyph units; Uzbek apostrophes take a narrow slot. */
export function getKineticWordUnits(text: string): number {
  let units = 0;
  for (const character of text.trim().toLocaleUpperCase()) {
    if (/\s/u.test(character)) {
      units += 0.45;
    } else if (APOSTROPHES.has(character)) {
      units += 0.32;
    } else if (NARROW_GLYPHS.has(character)) {
      units += 0.5;
    } else {
      units += 1;
    }
  }
  return Math.max(0.6, units);
}

/** Scale that fits a word across the 9:16 stage without cutting letters off. */
export function getCosmicWordFitScale(text: string): number {
  return Math.max(0.2, Math.min(1.25, 4.3 / getKineticWordUnits(text)));
}

export type CosmicEffectRule =
  | "strong-beat"
  | "multiword-run"
  | "sustained"
  | "short"
  | "variety"
  | "outro";

export type CosmicEffectAssignment = {
  wordIndex: number;
  effect: CosmicEffectId;
  rule: CosmicEffectRule;
};

const SHORT_WORD_SECONDS = 0.55;
const SUSTAINED_WORD_SECONDS = 1.3;
const MULTIWORD_RUN_MAX = 3;

function effectCandidates(rule: CosmicEffectRule): CosmicEffectId[] {
  switch (rule) {
    case "strong-beat":
      return ["through-letter", "glow-pulse", "giant-pass"];
    case "multiword-run":
      return ["stack", "side-by-side"];
    case "sustained":
      return ["echo-tunnel", "glow-pulse"];
    case "short":
      return ["drop-in", "ghost-zoom"];
    case "outro":
      return ["outro"];
    default:
      return ["letter-by-letter", "ink-reveal", "scatter", "giant-pass", "through-letter"];
  }
}

export function isCosmicStrongBeat(frame: number): boolean {
  const bars = Math.round(frame / COSMIC_BAR_FRAMES);
  return Math.abs(frame - bars * COSMIC_BAR_FRAMES) <= COSMIC_BEAT_FRAMES * 0.5;
}

function isShortWord(word: KineticWord): boolean {
  const duration = Math.max(0, word.end - word.start);
  return duration <= SHORT_WORD_SECONDS || [...word.text].length <= 3;
}

function isSustainedWord(word: KineticWord): boolean {
  return Math.max(0, word.end - word.start) >= SUSTAINED_WORD_SECONDS;
}

function findMultiwordRunIndexes(words: KineticWord[]): Set<number> {
  const runIndexes = new Set<number>();
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    if (!word || !isShortWord(word)) {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (
      end < words.length &&
      end - index < MULTIWORD_RUN_MAX &&
      words[end] &&
      isShortWord(words[end])
    ) {
      end += 1;
    }
    if (end - index >= 2) {
      for (let member = index; member < end; member++) runIndexes.add(member);
    }
    index = end;
  }
  return runIndexes;
}

/**
 * Picks one effect per lyric word with the written adaptive rules:
 * strong beats → ThroughLetter (+ flash), 2–3 short word runs → Stack/SideBySide,
 * sustained words → EchoTunnel/GlowPulse, short words → DropIn/GhostZoom,
 * everything else cycles the remaining effects. Never repeats an effect twice in a row.
 */
export function scheduleCosmicEffects(words: KineticWord[]): CosmicEffectAssignment[] {
  const runIndexes = findMultiwordRunIndexes(words);
  const assignments: CosmicEffectAssignment[] = [];
  let previousEffect: CosmicEffectId | null = null;

  words.forEach((word, wordIndex) => {
    const frame = word.start * COSMIC_FPS;
    const rule: CosmicEffectRule =
      frame >= COSMIC_OUTRO_START_FRAME
        ? "outro"
        : isCosmicStrongBeat(frame)
          ? "strong-beat"
          : runIndexes.has(wordIndex)
            ? "multiword-run"
            : isSustainedWord(word)
              ? "sustained"
              : isShortWord(word)
                ? "short"
                : "variety";

    const candidates = effectCandidates(rule);
    const start =
      rule === "strong-beat"
        ? 0
        : (wordIndex * 3 + Math.floor(seededUnit(wordIndex + 17) * candidates.length)) %
          candidates.length;
    let effect = candidates[start] ?? candidates[0] ?? "drop-in";
    if (candidates.length > 1 && effect === previousEffect) {
      const next = candidates[(start + 1) % candidates.length];
      if (next) effect = next;
    }
    if (candidates.length > 1 && effect === previousEffect) {
      const fallback = candidates.find((candidate) => candidate !== previousEffect);
      if (fallback) effect = fallback;
    }

    assignments.push({ wordIndex, effect, rule });
    previousEffect = effect;
  });

  return assignments;
}

export type CosmicBrandFlash = { text: string; color: string; opacity: number };

const BRAND_FLASH_FRAMES: readonly CosmicBrandFlash[] = [
  { text: "JUSTCUP", color: COSMIC_COLORS.white, opacity: 1 },
  { text: "COSMIC", color: COSMIC_COLORS.turquoise, opacity: 1 },
  { text: "JUSTCUP", color: COSMIC_COLORS.turquoise, opacity: 0.92 },
  { text: "COSMIC", color: COSMIC_COLORS.white, opacity: 0.92 },
];

export function getCosmicBrandFlash(frame: number): CosmicBrandFlash | null {
  if (frame < COSMIC_FLASH_START_FRAME || frame >= COSMIC_BLACKOUT_START_FRAME) return null;
  const index = Math.floor((frame - COSMIC_FLASH_START_FRAME) / COSMIC_BRAND_FLASH_LENGTH);
  const flash = BRAND_FLASH_FRAMES[Math.min(BRAND_FLASH_FRAMES.length - 1, Math.max(0, index))];
  if (!flash) return null;
  const withinFlash = (frame - COSMIC_FLASH_START_FRAME) % COSMIC_BRAND_FLASH_LENGTH;
  return { ...flash, opacity: flash.opacity * (withinFlash === COSMIC_BRAND_FLASH_LENGTH - 1 ? 0.72 : 1) };
}

export function getCosmicWatermarkOpacity(frame: number, enabled: boolean): number {
  if (!enabled) return 0;
  if (frame < COSMIC_WATERMARK_START_FRAME || frame > COSMIC_WATERMARK_END_FRAME) return 0;
  const fadeIn = Math.min(1, (frame - COSMIC_WATERMARK_START_FRAME + 1) / COSMIC_WATERMARK_FADE_FRAMES);
  const fadeOut = Math.min(1, (COSMIC_WATERMARK_END_FRAME - frame + 1) / COSMIC_WATERMARK_FADE_FRAMES);
  return Math.max(0, Math.min(1, Math.min(fadeIn, fadeOut)));
}

export function getCosmicStrongBeatFlash(frame: number): number {
  const bars = Math.round(frame / COSMIC_BAR_FRAMES);
  const distance = Math.abs(frame - bars * COSMIC_BAR_FRAMES);
  if (distance > 2.5) return 0;
  return Math.max(0, 1 - distance / 2.5);
}

function getEchoFlash(frame: number): number {
  if (frame < 298 || frame > 340) return 0;
  const offset = (frame - 298) % 8;
  return offset <= 1 ? 0.85 - offset * 0.35 : 0;
}

export type CosmicFrameState = {
  frame: number;
  time: number;
  background: CosmicBackgroundId;
  effect: CosmicEffectId;
  activeWordIndex: number;
  wordProgress: number;
  introProgress: number;
  flash: number;
  watermarkOpacity: number;
  brandFlash: CosmicBrandFlash | null;
  blackoutOpacity: number;
  runStartIndex: number;
  runEndIndex: number;
};

export type CosmicFrameOptions = {
  words: KineticWord[];
  effectSchedule?: CosmicEffectAssignment[];
  background?: CosmicBackgroundSetting;
  effect?: CosmicEffectSetting;
  watermark?: boolean;
  hasMedia?: boolean;
};

function getRunBounds(words: KineticWord[], schedule: CosmicEffectAssignment[], activeIndex: number): {
  runStartIndex: number;
  runEndIndex: number;
} {
  if (activeIndex < 0 || schedule[activeIndex]?.effect !== "side-by-side") {
    return { runStartIndex: activeIndex, runEndIndex: activeIndex };
  }
  let start = activeIndex;
  let end = activeIndex;
  while (
    start > 0 &&
    activeIndex - start < MULTIWORD_RUN_MAX - 1 &&
    schedule[start - 1]?.effect === "side-by-side" &&
    words[start - 1]
  ) {
    start -= 1;
  }
  while (
    end < words.length - 1 &&
    end - activeIndex < MULTIWORD_RUN_MAX - 1 &&
    schedule[end + 1]?.effect === "side-by-side" &&
    words[end + 1]
  ) {
    end += 1;
  }
  return { runStartIndex: start, runEndIndex: end };
}

/** Everything the Three.js stage and the UI need for one deterministic frame. */
export function getCosmicFrameState(frame: number, options: CosmicFrameOptions): CosmicFrameState {
  const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, Math.round(frame)));
  const time = safeFrame / COSMIC_FPS;
  const cue = getCosmicReferenceCue(safeFrame);
  const schedule = options.effectSchedule ?? scheduleCosmicEffects(options.words);
  const activeWordIndex = getActiveKineticWordIndex(options.words, time);
  const activeWord = activeWordIndex >= 0 ? options.words[activeWordIndex] : undefined;

  let background: CosmicBackgroundId =
    options.background && options.background !== "auto"
      ? options.background
      : (cue?.background ?? "nebula");
  if (background === "user-media" && !options.hasMedia) background = "nebula";

  const effect: CosmicEffectId =
    options.effect && options.effect !== "auto"
      ? options.effect
      : activeWordIndex >= 0
        ? (schedule[activeWordIndex]?.effect ?? cue?.effect ?? "drop-in")
        : (cue?.effect ?? "drop-in");

  const wordDuration = activeWord ? Math.max(0.05, activeWord.end - activeWord.start) : 0;
  const wordProgress = activeWord
    ? Math.max(0, Math.min(1, (time - activeWord.start) / wordDuration))
    : 0;
  const introDuration = Math.min(0.85, Math.max(0.16, wordDuration * 0.55));
  const introProgress = activeWord
    ? Math.max(0, Math.min(1, (time - activeWord.start) / introDuration))
    : 0;

  const brandFlash = getCosmicBrandFlash(safeFrame);
  const blackoutOpacity =
    safeFrame >= COSMIC_BLACKOUT_START_FRAME
      ? Math.min(1, (safeFrame - COSMIC_BLACKOUT_START_FRAME + 1) / 2)
      : 0;

  let flash = Math.max(
    getCosmicStrongBeatFlash(safeFrame),
    getEchoFlash(safeFrame),
    brandFlash ? 0.9 : 0,
  );
  if (activeWord && effect === "through-letter" && introProgress < 0.2) {
    flash = Math.max(flash, 0.95 * (1 - introProgress / 0.2));
  }

  const run = getRunBounds(options.words, schedule, activeWordIndex);

  return {
    frame: safeFrame,
    time,
    background,
    effect,
    activeWordIndex,
    wordProgress,
    introProgress,
    flash: Math.max(0, Math.min(1, flash)),
    watermarkOpacity: getCosmicWatermarkOpacity(safeFrame, options.watermark === true),
    brandFlash,
    blackoutOpacity,
    runStartIndex: run.runStartIndex,
    runEndIndex: run.runEndIndex,
  };
}
