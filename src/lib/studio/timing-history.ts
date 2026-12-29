// Undo/redo stack for lyric start-time adjustments in the song studio.
import type { CodeLine } from "./code-lines";

const MAX_TIMING_HISTORY = 60;

export type TimingHistory = {
  past: CodeLine[][];
  future: CodeLine[][];
};

export function createTimingHistory(): TimingHistory {
  return { past: [], future: [] };
}

export function pushTimingHistory(history: TimingHistory, previous: CodeLine[]): TimingHistory {
  const past = [...history.past, previous];
  if (past.length > MAX_TIMING_HISTORY) past.splice(0, past.length - MAX_TIMING_HISTORY);
  return { past, future: [] };
}

export function undoLyricTiming(
  history: TimingHistory,
  current: CodeLine[],
): { lines: CodeLine[]; history: TimingHistory } | null {
  const previous = history.past[history.past.length - 1];
  if (!previous) return null;
  return {
    lines: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future],
    },
  };
}

export function redoLyricTiming(
  history: TimingHistory,
  current: CodeLine[],
): { lines: CodeLine[]; history: TimingHistory } | null {
  const next = history.future[0];
  if (!next) return null;
  return {
    lines: next,
    history: {
      past: [...history.past, current],
      future: history.future.slice(1),
    },
  };
}

export function canUndoTiming(history: TimingHistory): boolean {
  return history.past.length > 0;
}

export function canRedoTiming(history: TimingHistory): boolean {
  return history.future.length > 0;
}
