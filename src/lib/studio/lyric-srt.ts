// Builds an SRT file from the song studio's edited lyric lines.
import type { CodeLine } from "./code-lines";

export function lyricLineText(line: CodeLine): string {
  return line.pieces
    .map((piece) => piece.chars.join(""))
    .join("")
    .replace(/-->/g, "->")
    .trim();
}

function pad(value: number, size = 2): string {
  return String(Math.floor(value)).padStart(size, "0");
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.round((safe - Math.floor(safe)) * 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(wholeSeconds)},${pad(milliseconds, 3)}`;
}

type LyricSrtCue = {
  text: string;
  start: number;
  end: number;
};

export function buildLyricSrt(
  lines: CodeLine[],
  options: { openingOffset?: number; audioDuration?: number } = {},
): string {
  const offset = Math.max(0, options.openingOffset ?? 0);
  const lastLine = lines[lines.length - 1];
  const audioEnd = offset + Math.max(0, options.audioDuration ?? lastLine?.end ?? 0);

  const cues: LyricSrtCue[] = [];
  lines.forEach((line, index) => {
    const text = lyricLineText(line);
    if (!text) return;
    const start = offset + Math.max(0, line.start);
    const nextStart =
      index < lines.length - 1 ? offset + Math.max(0, lines[index + 1]!.start) : audioEnd;
    const end = Math.max(start + 0.2, nextStart);
    cues.push({ text, start, end });
  });

  if (cues.length === 0) return "";
  return cues
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(
      (cue, index) =>
        `${index + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}`,
    )
    .join("\n\n")
    .concat("\n");
}
