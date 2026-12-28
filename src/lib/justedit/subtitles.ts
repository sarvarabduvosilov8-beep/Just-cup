import type { JustEditCaption } from "./schema";
import { makeId, splitCaptionWords } from "./timeline";

function pad(value: number, size = 2): string {
  return String(Math.floor(value)).padStart(size, "0");
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.round((safe - Math.floor(safe)) * 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(wholeSeconds)},${pad(milliseconds, 3)}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(",", ".");
}

export function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  const match = /^(\d{1,3}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/.exec(cleaned);
  if (!match) return null;
  const first = Number(match[1]);
  const second = Number(match[2]);
  const third = match[3] !== undefined ? Number(match[3]) : null;
  const fraction = match[4] ? Number(match[4].padEnd(3, "0")) / 1000 : 0;
  if (third === null) return first * 60 + second + fraction;
  return first * 3600 + second * 60 + third + fraction;
}

function parseCueText(text: string, start: number, end: number): JustEditCaption {
  const cleaned = text
    .replace(/<[^>]+>/g, "")
    .replace(/\{\\[^}]+\}/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
  return {
    id: makeId("caption"),
    text: cleaned,
    start,
    end,
    words: splitCaptionWords(cleaned, start, end),
  };
}

function parseBlockList(input: string, isVtt: boolean): JustEditCaption[] {
  const captions: JustEditCaption[] = [];
  const normalized = input.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  for (const block of blocks) {
    if (/^WEBVTT/i.test(block)) continue;
    const lines = block.split("\n");
    const timeLineIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeLineIndex === -1) continue;
    const [rawStart, rawRest] = lines[timeLineIndex]!.split("-->");
    if (!rawStart || !rawRest) continue;
    const rawEnd = rawRest.trim().split(/\s+/)[0] ?? "";
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === null || end === null || end <= start) continue;
    const text = lines.slice(timeLineIndex + 1).join("\n").trim();
    if (!text) continue;
    captions.push(parseCueText(text, start, end));
    if (captions.length >= 2000) break;
  }
  if (isVtt) captions.sort((a, b) => a.start - b.start);
  return captions;
}

export function parseSrt(input: string): JustEditCaption[] {
  return parseBlockList(input, false);
}

export function parseVtt(input: string): JustEditCaption[] {
  return parseBlockList(input, true);
}

export function parseSubtitles(input: string): JustEditCaption[] {
  if (/^\s*WEBVTT/i.test(input) || input.includes("-->") && /\.\d{3}\s*$/m.test(input)) {
    const vtt = parseVtt(input);
    if (vtt.length > 0) return vtt;
  }
  return parseSrt(input);
}

export function serializeSrt(captions: JustEditCaption[]): string {
  return captions
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((caption, index) => {
      return `${index + 1}\n${formatSrtTime(caption.start)} --> ${formatSrtTime(caption.end)}\n${caption.text}`;
    })
    .join("\n\n")
    .concat("\n");
}

export function serializeVtt(captions: JustEditCaption[]): string {
  const cues = captions
    .slice()
    .sort((a, b) => a.start - b.start)
    .map((caption, index) => {
      return `${index + 1}\n${formatVttTime(caption.start)} --> ${formatVttTime(caption.end)}\n${caption.text}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${cues}\n`;
}

export function getActiveCaption(
  captions: JustEditCaption[],
  time: number,
): JustEditCaption | null {
  let active: JustEditCaption | null = null;
  for (const caption of captions) {
    if (caption.start <= time && time < caption.end) {
      active = caption;
      break;
    }
  }
  return active;
}
