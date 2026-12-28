// Turns timed lyric words into "code" lines: `how.canWe.goBack(toBeingFriends);`
export type Word = { text: string; start: number; end: number };

export type Role = "comment" | "first" | "plain" | "arg" | "pronoun" | "punct";

/** A run of characters typed between `at` and `at + dur` seconds (dur 0 = appears at once). */
export type Piece = { chars: string[]; role: Role; at: number; dur: number };

export type CodeLine = { pieces: Piece[]; start: number; end: number; length: number };

const PRONOUNS = new Set([
  "i", "im", "ive", "ill", "id", "me", "my", "mine", "we", "us", "our", "you", "your", "youre", "youve", "u",
  "men", "meni", "mening", "menga", "sen", "seni", "sening", "senga", "biz", "bizni", "siz", "sizni",
  "я", "меня", "мне", "мой", "моя", "ты", "тебя", "тебе", "твой", "твоя", "мы", "нас", "вы", "вас",
]);

const MAX_WORDS = 6;
const MAX_CHARS = 30;
const GAP_SECONDS = 0.7;

function clean(text: string): string {
  return text.normalize("NFC").replace(/[^\p{L}\p{N}'’‘ʻʼ]/gu, "").toLowerCase();
}

function capitalize(text: string): string {
  const [head, ...rest] = [...text];
  return head ? head.toUpperCase() + rest.join("") : text;
}

export function groupWords(words: Word[]): Word[][] {
  const lines: Word[][] = [];
  let current: Word[] = [];
  let chars = 0;
  let prev: Word | undefined;
  for (const raw of words) {
    const text = clean(raw.text);
    if (!text) continue;
    const word = { ...raw, text };
    const sentenceEnd = prev ? /[.!?…]$/.test(prev.text.trim()) : false;
    const gap = prev ? word.start - prev.end : 0;
    if (
      current.length > 0 &&
      (current.length >= MAX_WORDS || chars + text.length > MAX_CHARS || gap > GAP_SECONDS || sentenceEnd)
    ) {
      lines.push(current);
      current = [];
      chars = 0;
    }
    current.push(word);
    chars += text.length;
    prev = raw;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function typeDuration(word: Word, next: Word | undefined): number {
  const own = Math.max(word.end - word.start, 0.08);
  const room = next ? Math.max(next.start - word.start, 0.05) : own;
  return Math.min(own, room, 0.45);
}

/** Every 4th line is a comment (`// words here.`); the rest are method chains. */
export function toCodeLine(words: Word[], index: number): CodeLine {
  const pieces: Piece[] = [];
  const push = (text: string, role: Role, at: number, dur: number) => {
    if (text) pieces.push({ chars: [...text], role, at, dur });
  };
  const comment = index % 4 === 0;
  const count = words.length;

  words.forEach((word, i) => {
    const next = words[i + 1];
    const dur = typeDuration(word, next);
    const done = word.start + dur;
    const pronoun = PRONOUNS.has(word.text);

    if (comment) {
      push(i === 0 ? "// " : " ", "comment", word.start, 0);
      push(word.text, pronoun ? "pronoun" : "comment", word.start, dur);
      if (i === count - 1) push(".", "comment", done, 0);
      return;
    }

    // chunks: [0] . [1,2] . [3,4] ( rest )
    const inArgs = count > 3 && i >= Math.min(5, count - 1);
    const chunkStart = i === 0 || i === 1 || i === 3 || i === Math.min(5, count - 1);
    if (i > 0 && chunkStart) push(inArgs ? "(" : ".", "punct", word.start, 0);
    const text = chunkStart ? word.text : capitalize(word.text);
    push(text, pronoun ? "pronoun" : inArgs ? "arg" : i === 0 ? "first" : "plain", word.start, dur);
    if (i === count - 1) push(inArgs ? ");" : "();", "punct", done, 0);
  });

  const first = words[0];
  const last = words[count - 1];
  return {
    pieces,
    start: first?.start ?? 0,
    end: last?.end ?? 0,
    length: pieces.reduce((n, p) => n + p.chars.length, 0),
  };
}

export function replaceCodeLineText(line: CodeLine, text: string, index: number): CodeLine {
  const tokens = text
    .trim()
    .split(/\s+/)
    .map(clean)
    .filter(Boolean);
  if (tokens.length === 0) return { ...line, pieces: [], length: 0 };

  const timedWordPieces = line.pieces.filter(
    (piece) => piece.role !== "punct" && /[\p{L}\p{N}]/u.test(piece.chars.join("")),
  );
  const duration = Math.max(0, line.end - line.start);
  const words = tokens.map((word, wordIndex) => {
    const previous =
      timedWordPieces.length === tokens.length ? timedWordPieces[wordIndex] : undefined;
    const start = previous?.at ?? line.start + (duration * wordIndex) / tokens.length;
    const end = previous
      ? Math.min(line.end, Math.max(previous.at + previous.dur, previous.at + 0.08))
      : line.start + (duration * (wordIndex + 1)) / tokens.length;
    return { text: word, start, end };
  });
  const replacement = toCodeLine(words, index);
  return { ...replacement, start: line.start, end: line.end };
}

export function buildCodeLines(words: Word[]): CodeLine[] {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  return groupWords(sorted).map((line, i) => toCodeLine(line, i));
}

export function shiftCodeLineStart(line: CodeLine, start: number): CodeLine {
  const nextStart = Math.max(0, start);
  const offset = nextStart - line.start;
  return {
    ...line,
    start: nextStart,
    end: line.end + offset,
    pieces: line.pieces.map((piece) => ({ ...piece, at: piece.at + offset })),
  };
}

export function visibleChars(piece: Piece, t: number): number {
  if (t < piece.at) return 0;
  if (piece.dur <= 0) return piece.chars.length;
  return Math.min(piece.chars.length, Math.ceil(((t - piece.at) / piece.dur) * piece.chars.length));
}
