export type VideoCardId = "opening" | "closing";
export type VideoCardBackground = "theme" | "photo";

export type VideoCard = {
  enabled: boolean;
  text: string;
  background: VideoCardBackground;
  duration: number;
};

export type VideoCards = Record<VideoCardId, VideoCard>;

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
