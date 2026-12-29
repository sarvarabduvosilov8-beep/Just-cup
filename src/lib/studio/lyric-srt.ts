// Builds an SRT file from the song studio's edited lyric lines.
import { serializeSrt } from "@/lib/justedit/subtitles";
import type { JustEditCaption } from "@/lib/justedit/schema";
import type { CodeLine } from "./code-lines";

export function lyricLineText(line: CodeLine): string {
  return line.pieces
    .map((piece) => piece.chars.join(""))
    .join("")
    .replace(/-->/g, "->")
    .trim();
}

export function buildLyricSrt(
  lines: CodeLine[],
  options: { openingOffset?: number; audioDuration?: number } = {},
): string {
  const offset = Math.max(0, options.openingOffset ?? 0);
  const lastLine = lines[lines.length - 1];
  const audioEnd = offset + Math.max(0, options.audioDuration ?? lastLine?.end ?? 0);

  const captions: JustEditCaption[] = [];
  lines.forEach((line, index) => {
    const text = lyricLineText(line);
    if (!text) return;
    const start = offset + Math.max(0, line.start);
    const nextStart =
      index < lines.length - 1 ? offset + Math.max(0, lines[index + 1]!.start) : audioEnd;
    const end = Math.max(start + 0.2, nextStart);
    captions.push({
      id: `lyric-${index + 1}`,
      text,
      start,
      end,
      words: [],
    });
  });

  return captions.length > 0 ? serializeSrt(captions) : "";
}
