export type TimedWord = { text: string; start: number; end: number };

export type TimedCaption = { text: string; start: number; end: number };

export const CAPTION_WORD_LIMIT = 4;

export function buildTimedCaptions(
  text: string,
  wordTimings: TimedWord[],
  duration: number,
): TimedCaption[] {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [];

  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  const timings = wordTimings.filter(
    (word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start,
  );
  const captions: TimedCaption[] = [];

  for (let wordIndex = 0; wordIndex < words.length; wordIndex += CAPTION_WORD_LIMIT) {
    const group = words.slice(wordIndex, wordIndex + CAPTION_WORD_LIMIT);
    const groupEnd = Math.min(words.length, wordIndex + group.length);
    let start: number;
    let end: number;

    if (timings.length > 0) {
      const sourceStartIndex = Math.min(
        timings.length - 1,
        Math.floor((wordIndex / words.length) * timings.length),
      );
      const sourceEndIndex = Math.min(
        timings.length - 1,
        Math.max(sourceStartIndex, Math.ceil((groupEnd / words.length) * timings.length) - 1),
      );
      start = timings[sourceStartIndex]?.start ?? 0;
      end = timings[sourceEndIndex]?.end ?? start;
    } else if (safeDuration > 0) {
      start = (wordIndex / words.length) * safeDuration;
      end = (groupEnd / words.length) * safeDuration;
    } else {
      start = 0;
      end = 0;
    }

    if (safeDuration > 0) {
      start = Math.max(0, Math.min(safeDuration, start));
      end = Math.max(start, Math.min(safeDuration, end));
    } else {
      start = Math.max(0, start);
      end = Math.max(start, end);
    }
    captions.push({ text: group.join(" "), start, end });
  }

  return captions;
}

export function getActiveTimedCaption(captions: TimedCaption[], time: number): TimedCaption | null {
  for (let index = captions.length - 1; index >= 0; index--) {
    const caption = captions[index];
    if (!caption) continue;
    const isLastCaption = index === captions.length - 1;
    if (time >= caption.start && (time < caption.end || (isLastCaption && time <= caption.end))) {
      return caption;
    }
  }
  return null;
}
