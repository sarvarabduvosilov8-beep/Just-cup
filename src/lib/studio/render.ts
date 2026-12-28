// Browser-only: draws the "lyrics typed as code" film frame by frame and encodes it to MP4.
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import { StudioError } from "./audio";
import {
  applySongFadeToSamples,
  DEFAULT_AUDIO_FADE_DURATION,
} from "./audio-fades";
import { visibleChars, type CodeLine } from "./code-lines";
import {
  DEFAULT_LYRIC_STYLE,
  getLyricFontFamily,
  getLyricOutlineColor,
  getLyricTextAlignment,
  getThemeRoleColors,
  type LyricStyle,
} from "./lyric-style";
import type { CaptionStylePreset } from "./caption-style-catalog";
import {
  DEFAULT_VIDEO_CARD_TRANSITION,
  DEFAULT_VIDEO_CARDS,
  getVideoSequenceFadeOpacity,
  type VideoCard,
  type VideoCards,
  type VideoCardTransition,
} from "./video-cards";
import { DEFAULT_THEME, getTheme, type ThemeId } from "./themes";
import { RENDER_AUDIO_BITRATE } from "./render-limits";
import { getActiveTimedCaption, type TimedCaption } from "./timed-captions";

export type RenderOptions = {
  audio: AudioBuffer;
  lines: CodeLine[];
  title: string;
  width: number;
  height: number;
  bitrate: number;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
  theme?: ThemeId;
  backgroundImage?: HTMLImageElement | null;
  backgroundVideo?: HTMLVideoElement | null;
  lyricStyle?: LyricStyle;
  videoCards?: VideoCards;
  videoTransition?: VideoCardTransition;
  audioFadeInDuration?: number;
  audioFadeOutDuration?: number;
};

export type TextRenderOptions = {
  text: string;
  captions?: TimedCaption[];
  width: number;
  height: number;
  duration: number;
  bitrate: number;
  textSize: number;
  position: { x: number; y: number };
  audio?: AudioBuffer | null;
  style: CaptionStylePreset;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
  backgroundImage?: HTMLImageElement | null;
  backgroundVideo?: HTMLVideoElement | null;
};

const FPS = 30;
const VISUALIZER_BARS = 40;
const MONO = getLyricFontFamily("mono");

const LINE_ALPHA = [1, 0.95, 0.72, 0.52, 0.38, 0.26, 0.16];
const LINE_BLUR = [0, 0, 1.6, 3.2, 4.6, 6, 7];
const ANCHORS = [0.27, 0.21, 0.34, 0.24];

function slug(title: string): string {
  const s = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
  return (s || "song").slice(0, 18);
}

function makeGrain(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(size, size);
  let seed = 1234567;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = seed >>> 24;
    image.data[i] = v;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

type BackgroundFrameSource = HTMLImageElement | HTMLVideoElement;

function drawBackgroundMedia(
  ctx: CanvasRenderingContext2D,
  media: BackgroundFrameSource,
  width: number,
  height: number,
): void {
  const sourceWidth = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const sourceHeight = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!sourceWidth || !sourceHeight) {
    throw new StudioError("Orqa fonni ochib bo‘lmadi.", "Media o‘lchami aniqlanmadi");
  }
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  ctx.drawImage(media, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  const overlay = ctx.createLinearGradient(0, 0, 0, height);
  overlay.addColorStop(0, "rgba(5, 7, 13, 0.4)");
  overlay.addColorStop(0.55, "rgba(5, 7, 13, 0.62)");
  overlay.addColorStop(1, "rgba(5, 7, 13, 0.78)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, width, height);
}

function prepareBackgroundImage(image: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
  drawBackgroundMedia(ctx, image, width, height);
  return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function createVideoCardPainter(
  canvas: HTMLCanvasElement,
  card: VideoCard,
  title: string,
  themeId: ThemeId,
  backgroundMedia: BackgroundFrameSource | null,
  lyricStyle: LyricStyle,
) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
  const ctx: CanvasRenderingContext2D = context;
  const W = canvas.width;
  const H = canvas.height;
  const theme = getTheme(themeId);
  const u = Math.min(W, H) / 720;
  const selectedBackground = card.background === "photo" ? backgroundMedia : null;
  const photoBackground = selectedBackground && !(selectedBackground instanceof HTMLVideoElement)
    ? prepareBackgroundImage(selectedBackground, W, H)
    : null;
  const videoBackground = selectedBackground instanceof HTMLVideoElement ? selectedBackground : null;
  const maxWidth = W * 0.82;
  const fontFamily = getLyricFontFamily(lyricStyle.font);
  const sizeScale = lyricStyle.size / 100;
  const baseFont = Math.min(68 * u, H * 0.1) * sizeScale;
  ctx.font = `700 ${baseFont}px ${fontFamily}`;

  function measure(text: string): number {
    return ctx.measureText(text).width;
  }

  function splitLongWord(word: string): string[] {
    const pieces: string[] = [];
    let part = "";
    for (const character of [...word]) {
      if (part && measure(part + character) > maxWidth) {
        pieces.push(part);
        part = character;
      } else {
        part += character;
      }
    }
    if (part) pieces.push(part);
    return pieces;
  }

  const lines: string[] = [];
  for (const paragraph of (card.text.trim() || title).split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      const parts = splitLongWord(word);
      lines.push(...parts.slice(0, -1));
      line = parts[parts.length - 1] ?? "";
    }
    if (line) lines.push(line);
    if (!paragraph.trim()) lines.push("");
  }
  if (lines.length > 5) {
    lines.length = 5;
    lines[4] = `${lines[4]?.trimEnd() ?? ""}…`;
  }
  const fontSize = Math.min(baseFont, (H * 0.68) / Math.max(1, lines.length * 1.25));
  const lineHeight = fontSize * 1.25;
  const textColor = theme.text;
  const outlineColor = getLyricOutlineColor(lyricStyle.color ?? textColor);

  return function paintCard() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (photoBackground) {
      ctx.drawImage(photoBackground, 0, 0);
    } else if (videoBackground) {
      drawBackgroundMedia(ctx, videoBackground, W, H);
    } else {
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = textColor;
    ctx.shadowOffsetX = 0;
    if (lyricStyle.readability === "theme") {
      ctx.shadowColor = lyricStyle.color ?? textColor;
      ctx.shadowBlur = 14 * u * sizeScale;
      ctx.shadowOffsetY = 0;
    } else if (lyricStyle.readability === "shadow") {
      ctx.shadowColor = "rgba(0,0,0,0.95)";
      ctx.shadowBlur = 9 * u * sizeScale;
      ctx.shadowOffsetY = 2 * u * sizeScale;
    } else {
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = Math.max(2 * u, 4 * u * sizeScale);
      ctx.lineJoin = "round";
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const firstY = H / 2 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, index) => {
      const y = firstY + index * lineHeight;
      if (lyricStyle.readability === "outline") ctx.strokeText(line, W / 2, y, maxWidth);
      ctx.fillText(line, W / 2, y, maxWidth);
    });
    ctx.restore();
  };
}

function createPainter(
  canvas: HTMLCanvasElement,
  lines: CodeLine[],
  title: string,
  duration: number,
  themeId: ThemeId,
  audio: AudioBuffer,
  backgroundMedia: BackgroundFrameSource | null,
  lyricStyle: LyricStyle,
  showDefaultOutroCard: boolean,
) {
  const theme = getTheme(themeId);
  const colors = getThemeRoleColors(theme);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
  const ctx: CanvasRenderingContext2D = context;
  const W = canvas.width;
  const H = canvas.height;
  const photoBackground = backgroundMedia && !(backgroundMedia instanceof HTMLVideoElement)
    ? prepareBackgroundImage(backgroundMedia, W, H)
    : null;
  const videoBackground = backgroundMedia instanceof HTMLVideoElement ? backgroundMedia : null;
  const u = Math.min(W, H) / 720;
  const sizeScale = lyricStyle.size / 100;
  const baseFont = 62 * u;
  const baseLineH = 118 * u;
  const font = baseFont * sizeScale;
  const lineH = baseLineH * sizeScale;
  const fontFamily = getLyricFontFamily(lyricStyle.font);
  ctx.font = `700 ${font}px ${fontFamily}`;
  const charW = ctx.measureText("M").width;
  ctx.font = `700 ${baseFont}px ${MONO}`;
  const chromeCharW = ctx.measureText("M").width;
  const canBlur = "filter" in ctx;
  const grain = makeGrain();
  const tab = `${slug(title)}.js`;
  const lastEnd = lines[lines.length - 1]?.end ?? 0;
  const cardStart = Math.max(lastEnd + 2.4, duration - 3);
  const hasCard = showDefaultOutroCard && cardStart < duration - 0.6;

  let camX = -0.13 * W;
  let camY = -(ANCHORS[0] ?? 0.27) * H;
  let started = false;

  const pad = Math.ceil(30 * u * sizeScale);
  const chromePad = Math.ceil(30 * u);
  type CachedLine = { typed: number; sharp: HTMLCanvasElement; blurred: Map<number, HTMLCanvasElement> };
  const cache = new Map<number, CachedLine>();

  function newCanvas(width: number, height: number) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(width));
    c.height = Math.max(1, Math.ceil(height));
    const c2d = c.getContext("2d");
    if (!c2d) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
    return { c, c2d };
  }

  function measureLineWidth(line: CodeLine, count: number): number {
    ctx.font = `700 ${font}px ${fontFamily}`;
    let width = 0;
    let left = count;
    for (const piece of line.pieces) {
      if (left <= 0) break;
      const n = Math.min(left, piece.chars.length);
      width += ctx.measureText(piece.chars.slice(0, n).join("")).width;
      left -= n;
    }
    return width;
  }

  function lineBitmap(index: number, line: CodeLine, count: number, dist: number): HTMLCanvasElement {
    let entry = cache.get(index);
    if (!entry || entry.typed !== count) {
      const { c, c2d } = newCanvas(measureLineWidth(line, count) + charW + pad * 2, lineH + pad * 2);
      c2d.font = `700 ${font}px ${fontFamily}`;
      c2d.textBaseline = "middle";
      let x = pad;
      let left = count;
      for (const piece of line.pieces) {
        if (left <= 0) break;
        const n = Math.min(left, piece.chars.length);
        const text = piece.chars.slice(0, n).join("");
        const color = lyricStyle.color ?? colors[piece.role];
        c2d.fillStyle = color;
        c2d.shadowOffsetX = 0;
        if (lyricStyle.readability === "theme") {
          c2d.shadowColor = color;
          c2d.shadowBlur = 14 * u * sizeScale;
          c2d.shadowOffsetY = 0;
        } else if (lyricStyle.readability === "shadow") {
          c2d.shadowColor = "rgba(0,0,0,0.95)";
          c2d.shadowBlur = 9 * u * sizeScale;
          c2d.shadowOffsetY = 2 * u * sizeScale;
        } else {
          c2d.shadowBlur = 0;
          c2d.shadowOffsetY = 0;
          c2d.strokeStyle = getLyricOutlineColor(color);
          c2d.lineWidth = Math.max(2 * u, 4 * u * sizeScale);
          c2d.lineJoin = "round";
          c2d.strokeText(text, x, c.height / 2);
        }
        c2d.fillText(text, x, c.height / 2);
        x += c2d.measureText(text).width;
        left -= n;
      }
      entry = { typed: count, sharp: c, blurred: new Map() };
      cache.set(index, entry);
      for (const key of cache.keys()) if (key < index - 8) cache.delete(key);
    }
    const blur = (LINE_BLUR[dist] ?? 7) * u * sizeScale;
    if (blur <= 0 || !canBlur) return entry.sharp;
    let soft = entry.blurred.get(dist);
    if (!soft) {
      const { c, c2d } = newCanvas(entry.sharp.width, entry.sharp.height);
      c2d.filter = `blur(${blur.toFixed(1)}px)`;
      c2d.drawImage(entry.sharp, 0, 0);
      soft = c;
      entry.blurred.set(dist, soft);
    }
    return soft;
  }

  function cursorSprite(lit: boolean): HTMLCanvasElement {
    const tagW = font * 0.66;
    const tagH = font * 0.44;
    const { c, c2d } = newCanvas(tagW + pad * 2, font * 1.08 + tagH + 2 * u + pad * 2);
    c2d.fillStyle = theme.accent;
    if (lit) {
      c2d.shadowColor = theme.accent;
      c2d.shadowBlur = 26 * u;
      c2d.fillRect(pad, pad + tagH + 2 * u, charW * 0.62, font * 1.08);
      c2d.shadowBlur = 0;
    }
    c2d.beginPath();
    if (typeof c2d.roundRect === "function") c2d.roundRect(pad - tagW * 0.18, pad, tagW, tagH, 5 * u);
    else c2d.rect(pad - tagW * 0.18, pad, tagW, tagH);
    c2d.fill();
    c2d.fillStyle = "#3a0009";
    c2d.font = `700 ${font * 0.27}px ${MONO}`;
    c2d.textAlign = "center";
    c2d.textBaseline = "middle";
    c2d.fillText("me", pad - tagW * 0.18 + tagW / 2, pad + tagH / 2);
    return c;
  }
  const cursorOn = cursorSprite(true);
  const cursorOff = cursorSprite(false);
  const audioChannels = Array.from(
    { length: Math.min(2, audio.numberOfChannels) },
    (_, channel) => audio.getChannelData(channel),
  );

  function paintBackground() {
    if (photoBackground) {
      ctx.drawImage(photoBackground, 0, 0);
    } else if (videoBackground) {
      drawBackgroundMedia(ctx, videoBackground, W, H);
    } else {
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawVisualizer(frame: number) {
    const start = Math.floor((frame * audio.sampleRate) / FPS);
    const end = Math.min(audio.length, Math.floor(((frame + 1) * audio.sampleRate) / FPS));
    if (end <= start) return;
    const totalWidth = W * 0.82;
    const gap = 3 * u;
    const barWidth = (totalWidth - gap * (VISUALIZER_BARS - 1)) / VISUALIZER_BARS;
    const left = (W - totalWidth) / 2;
    const baseline = H * 0.925;
    const maxHeight = H * 0.038;
    ctx.save();
    ctx.fillStyle = theme.accent;
    ctx.shadowColor = theme.glow;
    ctx.shadowBlur = 8 * u;
    ctx.globalAlpha = 0.78;
    for (let bar = 0; bar < VISUALIZER_BARS; bar++) {
      const from = start + Math.floor((bar * (end - start)) / VISUALIZER_BARS);
      const to = Math.max(from + 1, start + Math.floor(((bar + 1) * (end - start)) / VISUALIZER_BARS));
      let sum = 0;
      let samples = 0;
      for (const channel of audioChannels) {
        for (let i = from; i < Math.min(end, to); i++) {
          const value = channel[i] ?? 0;
          sum += value * value;
          samples++;
        }
      }
      const rms = samples > 0 ? Math.sqrt(sum / samples) : 0;
      const height = Math.max(2 * u, maxHeight * Math.min(1, Math.sqrt(rms) * 1.75));
      roundRect(ctx, left + bar * (barWidth + gap), baseline - height, barWidth, height, barWidth / 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function typed(line: CodeLine, t: number): number {
    let n = 0;
    for (const piece of line.pieces) n += visibleChars(piece, t);
    return n;
  }

  function currentIndex(t: number): number {
    let index = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line && line.start <= t) index = i;
      else break;
    }
    return index;
  }

  function drawScene(t: number, cx: number, cy: number, cur: number, weight = 1) {
    const alpha = (value: number) => {
      ctx.globalAlpha = value * weight;
    };
    alpha(1);
    const curLine = lines[cur];
    const curTyped = curLine ? typed(curLine, t) : 0;
    const currentTextWidth = curLine ? measureLineWidth(curLine, curTyped) : 0;

    // editor tab
    const tabY = -2.7 * lineH - cy;
    if (tabY > -lineH && tabY < H) {
      ctx.fillStyle = theme.accent;
      alpha(0.7);
      ctx.fillRect(-0.6 * chromeCharW - cx, tabY - 0.5 * baseLineH, chromeCharW * 9, 3 * u);
      alpha(0.55);
      ctx.fillStyle = "#f2c94c";
      ctx.fillRect(-0.3 * chromeCharW - cx, tabY - 0.16 * baseFont, 0.3 * baseFont, 0.3 * baseFont);
      ctx.fillStyle = "#c9ced9";
      ctx.font = `500 ${baseFont * 0.52}px ${MONO}`;
      ctx.fillText(tab, 0.5 * chromeCharW - cx, tabY);
      alpha(1);
    }

    // active line bar
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(-0.7 * charW - cx, cur * lineH - cy - lineH * 0.46, W * 4, lineH * 0.92);

    for (let i = Math.max(0, cur - 6); i <= cur; i++) {
      const line = lines[i];
      if (!line) continue;
      const dist = cur - i;
      const y = i * lineH - cy;
      if (y < -lineH || y > H + lineH) continue;
      alpha(LINE_ALPHA[dist] ?? 0.16);
      ctx.font = `500 ${font * 0.5}px ${MONO}`;
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.textAlign = "right";
      ctx.fillText(String(i + 1), -1.5 * charW - cx, y);
      ctx.textAlign = "left";
      const bitmap = lineBitmap(i, line, dist === 0 ? curTyped : line.length, dist);
      ctx.drawImage(bitmap, -pad - cx, y - bitmap.height / 2);
    }
    alpha(1);

    // cursor with its "me" tag
    const cursorX = currentTextWidth + 0.12 * charW - cx;
    const cursorY = cur * lineH - cy;
    const typing = curLine ? t <= curLine.end + 0.5 : false;
    const sprite = typing || t % 1 < 0.6 ? cursorOn : cursorOff;
    ctx.drawImage(sprite, cursorX - pad, cursorY - font * 0.56 - (pad + font * 0.44 + 2 * u));

    // closing toast
    const toastAt = lastEnd + 0.9;
    if (lines.length > 0 && t > toastAt) {
      const a = Math.min(1, (t - toastAt) / 0.4);
      const w = chromeCharW * 13.2;
      const margin = Math.max(chromePad, W * 0.08);
      const x = Math.max(margin, Math.min(0.4 * chromeCharW - cx, W - w - margin));
      const y = cur * lineH - cy + lineH * 0.62 + (1 - a) * 14 * u;
      const h = baseLineH * 1.12;
      alpha(a);
      ctx.fillStyle = "rgba(22,22,26,0.92)";
      roundRect(ctx, x, y, w, h, 14 * u);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1.5 * u;
      ctx.stroke();
      ctx.font = `500 ${baseFont * 0.4}px ${MONO}`;
      ctx.fillStyle = "rgba(255,255,255,0.42)";
      ctx.fillText("● live share", x + 0.5 * chromeCharW, y + h * 0.3);
      ctx.textAlign = "right";
      ctx.fillText("now", x + w - 0.5 * chromeCharW, y + h * 0.3);
      ctx.textAlign = "left";
      ctx.font = `700 ${baseFont * 0.54}px ${MONO}`;
      ctx.fillStyle = "#f1f3f8";
      ctx.fillText("you left the session.", x + 0.5 * charW, y + h * 0.68);
      alpha(1);
    }
  }

  function drawCard(alpha: number) {
    ctx.globalAlpha = alpha;
    paintBackground();
    const cx = W / 2;
    const cy = H * 0.52;
    const r = Math.min(W, H) * 0.19;
    const halo = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 3.2);
    halo.addColorStop(0, theme.glow);
    halo.addColorStop(1, "rgba(255,45,70,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(40,0,6,0.55)";
    ctx.lineWidth = 3 * u;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#2a0006";
    const bars = [0.3, 0.62, 1, 0.74, 0.42];
    bars.forEach((b, i) => {
      const bw = r * 0.13;
      const bh = r * 0.9 * b;
      roundRect(ctx, cx + (i - 2) * bw * 1.7 - bw / 2, cy - bh / 2, bw, bh, bw / 2);
      ctx.fill();
    });
    const label = [...title.toUpperCase().slice(0, 20)];
    ctx.font = `700 ${baseFont * 0.42}px ${MONO}`;
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    ctx.textAlign = "center";
    const step = baseFont * 0.42;
    label.forEach((ch, i) => ctx.fillText(ch, cx + (i - (label.length - 1) / 2) * step, cy + r * 1.75));
    ctx.font = `500 ${baseFont * 0.24}px ${MONO}`;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillText("made with justcup", cx, cy + r * 2.05);
    ctx.textAlign = "left";
    ctx.globalAlpha = 1;
  }

  return function paint(t: number, frame: number) {
    const cur = currentIndex(t);
    const line = lines[cur];
    const anchor = ANCHORS[Math.floor(cur / 4) % ANCHORS.length] ?? 0.27;
    const lineWidth = line ? measureLineWidth(line, line.length) : 0;
    const typedWidth = line ? measureLineWidth(line, typed(line, t)) : 0;
    const lineNumberWidth = (String(cur + 1).length + 1.5) * charW;
    const cursorWidth = charW * 1.1;
    const centeredContentWidth = lineWidth + lineNumberWidth + cursorWidth;
    const alignment = getLyricTextAlignment(lyricStyle.alignment, W >= H);
    const canAlign = centeredContentWidth <= W * 0.82;
    const leftMargin = 0.13 * W;
    const targetX = !canAlign
      ? Math.max(-leftMargin, typedWidth - 0.62 * W)
      : alignment === "left"
        ? -leftMargin
        : alignment === "center"
          ? (lineWidth - W) / 2
          : lineWidth - W + leftMargin;
    const targetY = cur * lineH - anchor * H;
    const prevX = camX;
    const prevY = camY;
    if (!started) {
      camX = targetX;
      camY = targetY;
      started = true;
    } else {
      camX += (targetX - camX) * (1 - Math.exp(-5 / FPS));
      camY += (targetY - camY) * (1 - Math.exp(-7 / FPS));
    }
    const speed = Math.hypot(camX - prevX, camY - prevY);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    paintBackground();
    ctx.textBaseline = "middle";

    const rot = Math.sin(t * 0.4) * 0.035 + Math.sin(t * 0.17 + 1) * 0.02;
    const zoom = 1.05 + 0.05 * Math.sin(t * 0.23);
    const px = W / 2;
    const py = H * 0.3;
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.scale(zoom, zoom);
    ctx.translate(-px, -py);

    if (speed > 12 * u) {
      // whip between lines: average a few camera positions for motion blur
      const samples = 5;
      ctx.globalCompositeOperation = "lighter";
      for (let k = 1; k <= samples; k++) {
        const f = k / samples;
        drawScene(t, prevX + (camX - prevX) * f, prevY + (camY - prevY) * f, cur, 1 / samples);
      }
      ctx.globalCompositeOperation = "source-over";
    } else {
      drawScene(t, camX, camY, cur);
    }

    if (hasCard && t > cardStart) drawCard(Math.min(1, (t - cardStart) / 0.6));
    drawVisualizer(frame);

    ctx.globalAlpha = 0.045;
    const ox = (frame * 73) % 256;
    const oy = (frame * 151) % 256;
    const tile = 256 * Math.max(1, Math.round(u));
    for (let y = -oy; y < H; y += tile) {
      for (let x = -ox; x < W; x += tile) ctx.drawImage(grain, x, y, tile, tile);
    }
    ctx.globalAlpha = 1;
  };
}

function sliceAudio(
  audio: AudioBuffer,
  from: number,
  to: number,
  channels: number,
  fadeInDuration: number,
  fadeOutDuration: number,
): AudioBuffer {
  const out = new AudioBuffer({
    length: to - from,
    numberOfChannels: channels,
    sampleRate: audio.sampleRate,
  });
  for (let c = 0; c < channels; c++) {
    out.copyToChannel(
      audio.getChannelData(Math.min(c, audio.numberOfChannels - 1)).subarray(from, to),
      c,
    );
    applySongFadeToSamples(
      out.getChannelData(c),
      from,
      audio.sampleRate,
      audio.duration,
      fadeInDuration,
      fadeOutDuration,
    );
  }
  return out;
}

function silenceAudio(duration: number, channels: number, sampleRate: number): AudioBuffer | null {
  const length = Math.round(duration * sampleRate);
  return length > 0 ? new AudioBuffer({ length, numberOfChannels: channels, sampleRate }) : null;
}

async function waitForVideoFrame(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new StudioError("Fon videosini ochib bo‘lmadi.", "Video dekoderi xatolik qaytardi"));
    };
    video.addEventListener("loadeddata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
  if (!video.videoWidth || !video.videoHeight) {
    throw new StudioError("Fon videosini ochib bo‘lmadi.", "Video o‘lchami aniqlanmadi");
  }
}

async function seekBackgroundVideo(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new StudioError("Fon videosining davomiyligini aniqlab bo‘lmadi.");
  }
  const target = time % duration;
  if (Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new StudioError("Fon videosini o‘qishda xatolik yuz berdi."));
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    try {
      video.currentTime = target;
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export async function renderVideo(options: RenderOptions): Promise<Blob> {
  const { audio, width, height, bitrate, onProgress, signal } = options;
  if (typeof VideoEncoder === "undefined") {
    throw new StudioError(
      "Bu brauzer video eksportni qo‘llab-quvvatlamaydi. Chrome, Edge yoki yangi Safari’da ochib ko‘ring.",
      "WebCodecs (VideoEncoder) mavjud emas",
    );
  }
  const lyricStyle = options.lyricStyle ?? DEFAULT_LYRIC_STYLE;
  const fontFamily = getLyricFontFamily(lyricStyle.font);
  await Promise.all(
    ["500", "700"].map((weight) => document.fonts.load(`${weight} 40px ${fontFamily}`).catch(() => [])),
  );

  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  const channels = Math.min(2, audio.numberOfChannels);
  const audioFadeInDuration = options.audioFadeInDuration ?? DEFAULT_AUDIO_FADE_DURATION;
  const audioFadeOutDuration = options.audioFadeOutDuration ?? DEFAULT_AUDIO_FADE_DURATION;
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height, bitrate });
  if (!videoCodec) {
    throw new StudioError(
      "Qurilmangiz bu sifatda video yoza olmadi. Pastroq sifatni tanlab ko‘ring.",
      `${width}×${height} uchun video kodek topilmadi`,
    );
  }
  const audioCodec = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
    numberOfChannels: channels,
    sampleRate: audio.sampleRate,
  });
  if (!audioCodec) {
    throw new StudioError("Brauzer ovozni MP4 ga yoza olmadi.", `${audio.sampleRate} Hz, ${channels} kanal uchun audio kodek topilmadi`);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const videoCards = options.videoCards ?? DEFAULT_VIDEO_CARDS;
  const videoTransition = options.videoTransition ?? DEFAULT_VIDEO_CARD_TRANSITION;
  const openingFrames = videoCards.opening.enabled
    ? Math.round(videoCards.opening.duration * FPS)
    : 0;
  const closingFrames = videoCards.closing.enabled
    ? Math.round(videoCards.closing.duration * FPS)
    : 0;
  const openingDuration = openingFrames / FPS;
  const closingDuration = closingFrames / FPS;
  const themeId = options.theme ?? DEFAULT_THEME;
  const backgroundImage = options.backgroundImage ?? null;
  const backgroundVideo = options.backgroundVideo ?? null;
  if (backgroundVideo) {
    backgroundVideo.pause();
    await waitForVideoFrame(backgroundVideo);
  }
  const backgroundMedia = backgroundVideo ?? backgroundImage;
  const paint = createPainter(
    canvas,
    options.lines,
    options.title,
    audio.duration,
    themeId,
    audio,
    backgroundMedia,
    lyricStyle,
    !videoCards.closing.enabled,
  );
  const paintOpeningCard = videoCards.opening.enabled
    ? createVideoCardPainter(canvas, videoCards.opening, options.title, themeId, backgroundMedia, lyricStyle)
    : null;
  const paintClosingCard = videoCards.closing.enabled
    ? createVideoCardPainter(canvas, videoCards.closing, options.title, themeId, backgroundMedia, lyricStyle)
    : null;
  const frameContext = canvas.getContext("2d");
  if (!frameContext) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");

  const output = new Output({ format, target: new BufferTarget() });
  const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2 });
  const audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: RENDER_AUDIO_BITRATE });
  output.addVideoTrack(videoSource, { frameRate: FPS });
  output.addAudioTrack(audioSource);

  try {
    await output.start();
    const openingSilence = silenceAudio(openingDuration, channels, audio.sampleRate);
    if (openingSilence) await audioSource.add(openingSilence);
    const lyricFrames = Math.max(1, Math.ceil(audio.duration * FPS));
    const frames = Math.max(1, openingFrames + lyricFrames + closingFrames);
    let audioPos = 0;
    for (let frame = 0; frame < frames; frame++) {
      if (signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError");
      if (backgroundVideo) await seekBackgroundVideo(backgroundVideo, frame / FPS);
      const lyricFrame = frame - openingFrames;
      const isLyricFrame = lyricFrame >= 0 && lyricFrame < lyricFrames;
      if (isLyricFrame && lyricFrame % FPS === 0 && audioPos < audio.length) {
        const to = Math.min(audio.length, audioPos + audio.sampleRate);
        await audioSource.add(
          sliceAudio(
            audio,
            audioPos,
            to,
            channels,
            audioFadeInDuration,
            audioFadeOutDuration,
          ),
        );
        audioPos = to;
      }
      if (frame < openingFrames) {
        paintOpeningCard?.();
      } else if (isLyricFrame) {
        paint(lyricFrame / FPS, lyricFrame);
      } else {
        paintClosingCard?.();
      }
      const fadeOpacity = getVideoSequenceFadeOpacity(
        frame / FPS,
        audio.duration,
        videoCards,
        videoTransition,
      );
      if (fadeOpacity > 0) {
        frameContext.setTransform(1, 0, 0, 1, 0, 0);
        frameContext.globalAlpha = 1;
        frameContext.globalCompositeOperation = "source-over";
        frameContext.fillStyle = `rgba(0, 0, 0, ${fadeOpacity})`;
        frameContext.fillRect(0, 0, width, height);
      }
      await videoSource.add(frame / FPS, 1 / FPS);
      if (frame % 6 === 0) {
        onProgress(frame / frames);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (audioPos < audio.length) {
      await audioSource.add(
        sliceAudio(
          audio,
          audioPos,
          audio.length,
          channels,
          audioFadeInDuration,
          audioFadeOutDuration,
        ),
      );
    }
    const closingSilence = silenceAudio(closingDuration, channels, audio.sampleRate);
    if (closingSilence) await audioSource.add(closingSilence);
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    if (error instanceof StudioError || (error instanceof DOMException && error.name === "AbortError")) throw error;
    throw new StudioError(
      "Videoni yozishda xatolik yuz berdi. Pastroq sifatni tanlab qayta urinib ko‘ring.",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  }
  onProgress(1);
  const buffer = output.target.buffer;
  if (!buffer) throw new StudioError("Video fayli bo‘sh chiqdi.", "BufferTarget.buffer null");
  return new Blob([buffer], { type: "video/mp4" });
}

function wrapCaptionText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || context.measureText(candidate).width <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawTextCaption(
  context: CanvasRenderingContext2D,
  text: string,
  time: number,
  style: CaptionStylePreset,
  textSize: number,
  position: { x: number; y: number },
  width: number,
  height: number,
): void {
  const displayedText = style.uppercase ? text.toLocaleUpperCase() : text;
  const characters = [...displayedText];
  const visibleCharacterCount =
    style.motion === "typewriter" ? Math.ceil(characters.length * Math.min(1, time / 1.1)) : characters.length;
  const captionText =
    style.motion === "typewriter" && visibleCharacterCount < characters.length
      ? `${characters.slice(0, visibleCharacterCount).join("")}▏`
      : displayedText;
  const maxWidth = width * 0.84;
  const baseFontSize = Math.min(width * 0.075, height * 0.045) * (textSize / 100);
  const fontWeight = style.fontWeight;
  const fontStyle = style.italic ? "italic " : "";
  let fontSize = baseFontSize;
  let lines: string[] = [];

  for (let attempt = 0; attempt < 8; attempt++) {
    context.font = `${fontStyle}${fontWeight} ${fontSize}px ${style.fontFamily}`;
    lines = wrapCaptionText(context, captionText, maxWidth);
    if (lines.length <= 10) break;
    fontSize *= 0.88;
  }
  if (lines.length > 10) {
    lines.length = 10;
    lines[9] = `${lines[9]?.trimEnd() ?? ""}…`;
  }
  if (lines.length === 0) return;

  const lineHeight = fontSize * 1.2;
  const textHeight = Math.max(fontSize, lines.length * lineHeight);
  const centerX = width * Math.max(0, Math.min(100, position.x)) / 100;
  const centerY = height * Math.max(0, Math.min(100, position.y)) / 100;
  const firstY = centerY - textHeight / 2 + lineHeight / 2;
  const contentLeft = centerX - maxWidth / 2;
  const anchorX =
    style.alignment === "left"
      ? contentLeft
      : style.alignment === "right"
        ? contentLeft + maxWidth
        : centerX;
  const lineWidths = lines.map((line) => context.measureText(line).width);
  const boxWidth = Math.min(maxWidth, Math.max(...lineWidths, fontSize));
  const paddingX = fontSize * 0.28;
  const paddingY = fontSize * 0.2;
  const boxX =
    style.alignment === "left"
      ? anchorX - paddingX
      : style.alignment === "right"
        ? anchorX - boxWidth - paddingX
        : anchorX - boxWidth / 2 - paddingX;
  const boxY = firstY - lineHeight / 2 - paddingY;
  const boxHeight = lineHeight * lines.length + paddingY * 2;
  const scaleProgress = Math.min(1, time / 0.38);
  const easedScale = 1 - (1 - scaleProgress) ** 3;
  const scale =
    style.motion === "bounce"
      ? 0.78 + 0.22 * easedScale + Math.sin(Math.min(1, time / 0.38) * Math.PI) * 0.08
      : style.motion === "scale"
        ? 0.66 + 0.34 * easedScale
        : 1;
  const introOffset = style.motion === "rise" ? (1 - easedScale) * height * 0.035 : 0;
  const flickerAlpha =
    style.motion === "flicker" && time < 0.8 ? 0.65 + 0.35 * Math.abs(Math.sin(time * 27)) : 1;

  context.save();
  context.globalAlpha = flickerAlpha;
  context.translate(width / 2, centerY);
  context.scale(scale, scale);
  context.translate(-width / 2, -centerY + introOffset);

  if (style.motion === "spotlight" || style.effect === "glow") {
    const glow = context.createRadialGradient(anchorX, centerY, fontSize * 0.1, anchorX, centerY, width * 0.38);
    glow.addColorStop(0, `${style.accentColor}44`);
    glow.addColorStop(1, `${style.accentColor}00`);
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
  }

  if (style.motion === "spotlight") {
    const light = context.createRadialGradient(anchorX, centerY, 0, anchorX, centerY, width * 0.26);
    light.addColorStop(0, `${style.accentColor}33`);
    light.addColorStop(1, `${style.accentColor}00`);
    context.fillStyle = light;
    context.fillRect(0, 0, width, height);
  }

  const hasPlate = ["pill", "marker", "comic", "terminal", "sticker"].includes(style.effect);
  if (hasPlate && style.effect === "marker") {
    lines.forEach((line, index) => {
      const lineWidth = Math.min(maxWidth, lineWidths[index] ?? 0);
      const lineX =
        style.alignment === "left"
          ? anchorX - paddingX
          : style.alignment === "right"
            ? anchorX - lineWidth - paddingX
            : anchorX - lineWidth / 2 - paddingX;
      const lineY = firstY + index * lineHeight - fontSize * 0.56;
      context.fillStyle = style.accentColor;
      roundRect(context, lineX, lineY, lineWidth + paddingX * 2, fontSize * 1.12, fontSize * 0.08);
      context.fill();
    });
  } else if (hasPlate) {
    context.save();
    context.shadowColor = "rgba(0,0,0,0.5)";
    context.shadowBlur = fontSize * 0.18;
    context.shadowOffsetY = fontSize * 0.06;
    context.fillStyle = style.effect === "comic" ? style.accentColor : style.effect === "sticker" ? "#fffdf7" : style.plateColor;
    roundRect(
      context,
      boxX,
      boxY,
      boxWidth + paddingX * 2,
      boxHeight,
      style.effect === "pill" ? fontSize * 0.58 : fontSize * 0.16,
    );
    context.fill();
    context.restore();
    if (style.effect === "terminal" || style.effect === "comic") {
      context.strokeStyle = style.effect === "comic" ? "#101114" : style.accentColor;
      context.lineWidth = Math.max(2, fontSize * 0.045);
      roundRect(
        context,
        boxX,
        boxY,
        boxWidth + paddingX * 2,
        boxHeight,
        style.effect === "comic" ? fontSize * 0.08 : fontSize * 0.16,
      );
      context.stroke();
    }
  }

  context.font = `${fontStyle}${fontWeight} ${fontSize}px ${style.fontFamily}`;
  context.textAlign = style.alignment;
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.shadowOffsetX = 0;
  context.shadowOffsetY = Math.max(2, fontSize * 0.04);
  context.shadowBlur = style.motion === "glow" ? fontSize * (0.24 + Math.sin(time * 4) * 0.08) : fontSize * 0.09;
  context.shadowColor = style.effect === "glow" ? style.accentColor : "rgba(0,0,0,0.88)";

  lines.forEach((line, index) => {
    const y = firstY + index * lineHeight;
    const waveOffset = style.motion === "wave" ? Math.sin(time * 5 + index * 0.8) * fontSize * 0.06 : 0;
    const isDarkPlate = ["comic", "marker", "sticker"].includes(style.effect);
    context.fillStyle = isDarkPlate ? "#111111" : style.textColor;
    if (style.effect === "gradient" || style.motion === "rainbow") {
      const gradientStartX =
        style.alignment === "left"
          ? anchorX
          : style.alignment === "right"
            ? anchorX - boxWidth
            : anchorX - boxWidth / 2;
      const gradient = context.createLinearGradient(gradientStartX, y, gradientStartX + boxWidth, y);
      if (style.motion === "rainbow") {
        const hue = Math.round((time * 84) % 360);
        gradient.addColorStop(0, `hsl(${hue}, 100%, 70%)`);
        gradient.addColorStop(0.5, `hsl(${(hue + 120) % 360}, 100%, 82%)`);
        gradient.addColorStop(1, `hsl(${(hue + 240) % 360}, 100%, 70%)`);
      } else {
        gradient.addColorStop(0, style.accentColor);
        gradient.addColorStop(0.5, "#fffdf7");
        gradient.addColorStop(1, style.accentColor);
      }
      context.fillStyle = gradient;
    }
    if (style.motion === "blur") {
      const blur = Math.max(0, 1 - Math.min(1, time / 0.65)) * fontSize * 0.45;
      context.filter = blur > 0 ? `blur(${blur.toFixed(1)}px)` : "none";
    }
    if (style.effect === "outline") {
      context.strokeStyle = style.accentColor;
      context.lineWidth = Math.max(3, fontSize * 0.1);
      context.strokeText(line, anchorX, y + waveOffset, maxWidth);
    }
    if (style.motion === "karaoke" && line.trim()) {
      const words = line.split(/\s+/);
      const lastWord = words.pop() ?? "";
      const baseText = words.length > 0 ? `${words.join(" ")} ` : "";
      const baseWidth = context.measureText(baseText).width;
      const lastWordWidth = context.measureText(lastWord).width;
      const textStart =
        style.alignment === "left"
          ? anchorX
          : style.alignment === "right"
            ? anchorX - baseWidth - lastWordWidth
            : anchorX - (baseWidth + lastWordWidth) / 2;
      context.textAlign = "left";
      if (baseText) context.fillText(baseText, textStart, y + waveOffset, maxWidth);
      context.fillStyle = style.accentColor;
      context.fillText(lastWord, textStart + baseWidth, y + waveOffset, maxWidth - baseWidth);
      context.textAlign = style.alignment;
    } else {
      context.fillText(line, anchorX, y + waveOffset, maxWidth);
    }
  });
  context.restore();
}

export async function renderTextVideo(options: TextRenderOptions): Promise<Blob> {
  const {
    text,
    width,
    height,
    duration,
    bitrate,
    textSize,
    position,
    audio = null,
    style,
    onProgress,
    signal,
  } = options;
  if (typeof VideoEncoder === "undefined") {
    throw new StudioError(
      "Bu brauzer video eksportni qo‘llab-quvvatlamaydi. Chrome, Edge yoki yangi Safari’da ochib ko‘ring.",
      "WebCodecs (VideoEncoder) mavjud emas",
    );
  }
  const fontStyle = style.italic ? "italic " : "";
  await document.fonts.load(`${fontStyle}${style.fontWeight} 40px ${style.fontFamily}`).catch(() => []);

  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), {
    width,
    height,
    bitrate,
  });
  if (!videoCodec) {
    throw new StudioError(
      "Qurilmangiz bu sifatda video yoza olmadi. Pastroq sifatni tanlang.",
      `${width}×${height} uchun video kodek topilmadi`,
    );
  }
  const audioChannels = audio ? Math.min(2, audio.numberOfChannels) : 0;
  const audioCodec = audio
    ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
        numberOfChannels: audioChannels,
        sampleRate: audio.sampleRate,
      })
    : null;
  if (audio && !audioCodec) {
    throw new StudioError("Brauzer ovozni MP4 ga yoza olmadi.", `${audio.sampleRate} Hz, ${audioChannels} kanal uchun audio kodek topilmadi`);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
  const backgroundImage = options.backgroundImage ?? null;
  const backgroundVideo = options.backgroundVideo ?? null;
  if (backgroundVideo) {
    backgroundVideo.pause();
    await waitForVideoFrame(backgroundVideo);
  }

  const output = new Output({ format, target: new BufferTarget() });
  const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2 });
  const audioSource = audio && audioCodec
    ? new AudioBufferSource({ codec: audioCodec, bitrate: RENDER_AUDIO_BITRATE })
    : null;
  output.addVideoTrack(videoSource, { frameRate: FPS });
  if (audioSource) output.addAudioTrack(audioSource);
  const frames = Math.max(1, Math.ceil(duration * FPS));

  try {
    await output.start();
    for (let frame = 0; frame < frames; frame++) {
      if (signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError");
      const time = frame / FPS;
      if (backgroundVideo) await seekBackgroundVideo(backgroundVideo, time);
      if (backgroundVideo) {
        drawBackgroundMedia(context, backgroundVideo, width, height);
      } else if (backgroundImage) {
        drawBackgroundMedia(context, backgroundImage, width, height);
      } else {
        const fill = context.createLinearGradient(0, 0, width, height);
        fill.addColorStop(0, "#171921");
        fill.addColorStop(1, "#08090c");
        context.fillStyle = fill;
        context.fillRect(0, 0, width, height);
      }
      if (options.captions) {
        const caption = getActiveTimedCaption(options.captions, time);
        if (caption) {
          drawTextCaption(context, caption.text, time - caption.start, style, textSize, position, width, height);
        }
      } else {
        drawTextCaption(context, text, time, style, textSize, position, width, height);
      }
      await videoSource.add(time, 1 / FPS);
      if (frame % 6 === 0) {
        onProgress(frame / frames);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (audioSource && audio) {
      const audioLength = Math.min(audio.length, Math.floor(duration * audio.sampleRate));
      if (audioLength > 0) {
        await audioSource.add(sliceAudio(audio, 0, audioLength, audioChannels, 0, 0));
      }
      const audioDuration = audioLength / audio.sampleRate;
      const trailingSilence = silenceAudio(duration - audioDuration, audioChannels, audio.sampleRate);
      if (trailingSilence) await audioSource.add(trailingSilence);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    if (error instanceof StudioError || (error instanceof DOMException && error.name === "AbortError")) throw error;
    throw new StudioError(
      "Videoni yozishda xatolik yuz berdi. Pastroq sifatni tanlab qayta urinib ko‘ring.",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  }
  onProgress(1);
  const buffer = output.target.buffer;
  if (!buffer) throw new StudioError("Video fayli bo‘sh chiqdi.", "BufferTarget.buffer null");
  return new Blob([buffer], { type: "video/mp4" });
}
