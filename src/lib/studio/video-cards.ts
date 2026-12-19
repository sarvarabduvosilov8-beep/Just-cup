export type VideoCardId = "opening" | "closing";
export type VideoCardBackground = "theme" | "photo";

export type VideoCard = {
  enabled: boolean;
  text: string;
  background: VideoCardBackground;
  duration: number;
};

export type VideoCards = Record<VideoCardId, VideoCard>;
export type VideoCardTransition = "cut" | "fade";

export const DEFAULT_VIDEO_CARD_TRANSITION: VideoCardTransition = "cut";
export const VIDEO_CARD_FADE_DURATION = 0.6;

export const DEFAULT_VIDEO_CARDS: VideoCards = {
  opening: { enabled: false, text: "", background: "theme", duration: 3 },
  closing: { enabled: false, text: "", background: "theme", duration: 3 },
};

export const VIDEO_CARD_DURATION_MIN = 1;
export const VIDEO_CARD_DURATION_MAX = 10;

export type VideoSequencePosition =
  | { kind: "opening"; card: VideoCard; time: number }
  | { kind: "lyrics"; time: number }
  | { kind: "closing"; card: VideoCard; time: number };

export function getVideoSequenceDuration(audioDuration: number, cards: VideoCards): number {
  return (
    Math.max(0, audioDuration) +
    (cards.opening.enabled ? cards.opening.duration : 0) +
    (cards.closing.enabled ? cards.closing.duration : 0)
  );
}

export function getVideoSequencePosition(
  requestedTime: number,
  audioDuration: number,
  cards: VideoCards,
): VideoSequencePosition {
  const duration = Math.max(0, audioDuration);
  const total = getVideoSequenceDuration(duration, cards);
  let time = Math.min(total, Math.max(0, requestedTime));

  if (cards.opening.enabled) {
    if (time < cards.opening.duration) return { kind: "opening", card: cards.opening, time };
    time -= cards.opening.duration;
  }

  if (time < duration || !cards.closing.enabled) {
    return { kind: "lyrics", time: Math.min(time, duration) };
  }

  time -= duration;
  return { kind: "closing", card: cards.closing, time };
}

export function getVideoSequenceFadeOpacity(
  requestedTime: number,
  audioDuration: number,
  cards: VideoCards,
  transition: VideoCardTransition,
): number {
  const duration = Math.max(0, audioDuration);
  if (transition !== "fade" || duration === 0) return 0;

  const halfFadeDuration = VIDEO_CARD_FADE_DURATION / 2;
  const openingDuration = cards.opening.enabled ? cards.opening.duration : 0;
  const boundaries = [
    ...(cards.opening.enabled ? [openingDuration] : []),
    ...(cards.closing.enabled ? [openingDuration + duration] : []),
  ];
  const time = Math.max(0, requestedTime);

  return boundaries.reduce((opacity, boundary) => {
    const fadeStart = boundary - halfFadeDuration;
    const fadeEnd = boundary + halfFadeDuration;
    if (time < fadeStart || time > fadeEnd) return opacity;
    const boundaryOpacity =
      time < boundary
        ? (time - fadeStart) / halfFadeDuration
        : 1 - (time - boundary) / halfFadeDuration;
    return Math.max(opacity, boundaryOpacity);
  }, 0);
}

export function areVideoCardsEqual(a: VideoCards, b: VideoCards): boolean {
  return (Object.keys(a) as VideoCardId[]).every((key) => {
    if (a[key].enabled !== b[key].enabled) return false;
    if (!a[key].enabled) return true;
    return (
      a[key].text === b[key].text &&
      a[key].background === b[key].background &&
      a[key].duration === b[key].duration
    );
  });
}

export function copyVideoCards(cards: VideoCards): VideoCards {
  return {
    opening: { ...cards.opening },
    closing: { ...cards.closing },
  };
}
