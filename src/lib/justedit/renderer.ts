import {
  evaluateEasing,
  clamp,
  computeLayerMatrix,
  resolveTransformAt,
  seededUnit,
  textAnimationProgress,
  type Mat,
} from "./timeline";
import {
  type JustEditCaptionLayer,
  type JustEditLayer,
  type JustEditMediaAsset,
  type JustEditParticleLayer,
  type JustEditProject,
  type JustEditShapeLayer,
  type JustEditTextLayer,
  type JustEditVideoLayer,
} from "./schema";
import { getActiveCaption } from "./subtitles";

export type JustEditRuntimeMedia = {
  asset: JustEditMediaAsset;
  objectUrl: string;
  image?: HTMLImageElement | null;
  video?: HTMLVideoElement | null;
  audioBuffer?: AudioBuffer | null;
  waveform?: number[] | null;
};

export type JustEditMediaMap = Map<string, JustEditRuntimeMedia>;

export function resolveLayerSourceTime(
  layer: JustEditVideoLayer | (JustEditLayer & { kind: "audio" }),
  localTime: number,
): number {
  if (layer.kind === "image") return layer.sourceStart;
  if (layer.kind === "video" && layer.freeze) return layer.sourceStart + 0.02;
  const speed = Math.max(0.05, layer.speed || 1);
  const played = clamp(localTime, 0, layer.duration) * speed;
  const sourceTime = layer.reversed
    ? layer.sourceStart + layer.sourceDuration - played
    : layer.sourceStart + played;
  return Math.max(0, sourceTime);
}

const scratchCanvases = new Map<string, HTMLCanvasElement>();

function scratch(name: string, width: number, height: number): HTMLCanvasElement {
  const key = `${name}:${width}x${height}`;
  const existing = scratchCanvases.get(key);
  if (existing) return existing;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  scratchCanvases.set(key, canvas);
  if (scratchCanvases.size > 24) {
    const firstKey = scratchCanvases.keys().next().value;
    if (firstKey) scratchCanvases.delete(firstKey);
  }
  return canvas;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  crop: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
): void {
  if (!sourceWidth || !sourceHeight) return;
  const sx = clamp(crop.x, 0, 0.95) * sourceWidth;
  const sy = clamp(crop.y, 0, 0.95) * sourceHeight;
  const sw = Math.max(1, clamp(crop.width, 0.05, 1) * sourceWidth);
  const sh = Math.max(1, clamp(crop.height, 0.05, 1) * sourceHeight);
  const scale = Math.max(width / sw, height / sh);
  const drawWidth = sw * scale;
  const drawHeight = sh * scale;
  ctx.drawImage(source, sx, sy, sw, sh, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, width, height, radius);
  else ctx.rect(x, y, width, height);
}

function drawSpacedLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  spacing: number,
  mode: "fill" | "stroke",
): void {
  const chars = [...text];
  const widths = chars.map((char) => ctx.measureText(char).width + spacing);
  const total = widths.reduce((sum, value) => sum + value, 0) - spacing;
  let cursor = centerX - total / 2;
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index]!;
    const width = ctx.measureText(char).width;
    if (mode === "fill") ctx.fillText(char, cursor + width / 2, y);
    else ctx.strokeText(char, cursor + width / 2, y);
    cursor += widths[index] ?? width;
  }
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: JustEditTextLayer,
  localTime: number,
  width: number,
  height: number,
): void {
  const style = layer.style;
  const { inProgress, outProgress, loopPhase, visibleChars } = textAnimationProgress(layer, localTime);
  const text = [...layer.text];
  const visibleText = text.slice(0, Math.max(0, visibleChars)).join("");
  let alpha = 1;
  let offsetX = 0;
  let offsetY = 0;
  let scale = 1;
  const easeIn = evaluateEasing("ease-out", undefined, inProgress);
  const easeOut = evaluateEasing("ease-in", undefined, outProgress);
  if (layer.animationIn === "fade") alpha *= inProgress;
  else if (layer.animationIn === "slide-up") {
    offsetY += (1 - easeIn) * height * 0.1;
    alpha *= Math.min(1, inProgress * 1.6);
  } else if (layer.animationIn === "pop") {
    scale *= 0.5 + easeIn * 0.65;
    alpha *= Math.min(1, inProgress * 2.2);
  } else if (layer.animationIn === "glitch") {
    offsetX += (seededUnit(Math.floor(localTime * 24) + 7) - 0.5) * width * 0.04 * (1 - inProgress);
    alpha *= Math.min(1, inProgress * 1.8);
  }
  if (layer.animationOut !== "none" && outProgress > 0) {
    if (layer.animationOut === "fade") alpha *= 1 - outProgress;
    else if (layer.animationOut === "slide-up") offsetY -= easeOut * height * 0.08;
    else if (layer.animationOut === "pop") scale *= 1 - easeOut * 0.4;
    else if (layer.animationOut === "glitch") offsetX += (seededUnit(Math.floor(localTime * 24) + 11) - 0.5) * width * 0.05 * outProgress;
  }
  if (layer.animationLoop === "pulse") scale *= 1 + Math.sin(loopPhase * 6) * 0.04;
  else if (layer.animationLoop === "float") offsetY += Math.sin(loopPhase * 2.3) * height * 0.012;
  else if (layer.animationLoop === "shake") offsetX += Math.sin(loopPhase * 39) * width * 0.005;

  if (!visibleText && layer.animationIn === "typewriter") return;

  const fontSize = (style.fontSize / 100) * height * (style.uppercase ? 1 : 1);
  const family = style.fontFamily;
  const fontWeight = style.fontWeight;
  const fontStyle = style.italic ? "italic " : "";
  const lines = visibleText.split("\n");
  const lineHeight = fontSize * style.lineHeight;

  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);
  ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
  ctx.scale(scale, scale);
  ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let maxLineWidth = 0;
  for (const line of lines) {
    maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line).width + style.letterSpacing * Math.max(0, [...line].length - 1));
  }
  if (maxLineWidth > width * 0.9) {
    const fit = (width * 0.9) / maxLineWidth;
    ctx.scale(fit, fit);
    maxLineWidth *= fit;
  }
  const totalHeight = lines.length * lineHeight;
  const startY = -totalHeight / 2 + lineHeight / 2;

  if (style.background) {
    const padX = style.fontSize * (height / 100) * style.background.padding;
    const padY = padX * 0.5;
    ctx.save();
    ctx.globalAlpha *= style.background.opacity;
    ctx.fillStyle = style.background.color;
    roundRectPath(
      ctx,
      -maxLineWidth / 2 - padX,
      -totalHeight / 2 - padY,
      maxLineWidth + padX * 2,
      totalHeight + padY * 2,
      style.background.radius * (height / 100),
    );
    ctx.fill();
    ctx.restore();
  }

  lines.forEach((line, index) => {
    const y = startY + index * lineHeight;
    if (style.shadow) {
      ctx.save();
      ctx.shadowColor = style.shadow.color;
      ctx.shadowBlur = style.shadow.blur * (height / 1080);
      ctx.shadowOffsetX = style.shadow.offsetX * (height / 1080);
      ctx.shadowOffsetY = style.shadow.offsetY * (height / 1080);
    }
    if (style.stroke && style.stroke.width > 0) {
      ctx.lineJoin = "round";
      ctx.lineWidth = style.stroke.width * (height / 1080);
      ctx.strokeStyle = style.stroke.color;
      if (style.letterSpacing > 0) drawSpacedLine(ctx, line, 0, y, style.letterSpacing, "stroke");
      else ctx.strokeText(line, 0, y);
    }
    if (style.gradient) {
      const radians = (style.gradient.angle * Math.PI) / 180;
      const dx = Math.cos(radians) * maxLineWidth * 0.5;
      const dy = Math.sin(radians) * totalHeight * 0.5;
      const gradient = ctx.createLinearGradient(-dx, y - dy, dx, y + dy);
      gradient.addColorStop(0, style.gradient.from);
      gradient.addColorStop(1, style.gradient.to);
      ctx.fillStyle = gradient;
    } else {
      ctx.fillStyle = style.color;
    }
    if (layer.animationIn === "glitch") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = "#2FB8B0";
      ctx.fillText(line, -4 * (1 - inProgress), y);
      ctx.restore();
    }
    if (style.letterSpacing > 0) drawSpacedLine(ctx, line, 0, y, style.letterSpacing, "fill");
    else ctx.fillText(line, 0, y);
    if (style.shadow) ctx.restore();
  });
  ctx.restore();
}

function drawCaptionLayer(
  ctx: CanvasRenderingContext2D,
  layer: JustEditCaptionLayer,
  time: number,
  width: number,
  height: number,
): void {
  const caption = getActiveCaption(layer.captions, time);
  if (!caption) return;
  const style = layer.style;
  const localStart = caption.start;
  const duration = Math.max(0.1, caption.end - caption.start);
  const elapsed = time - localStart;
  const remaining = duration - elapsed;
  let alpha = 1;
  let scale = 1;
  let offsetY = 0;
  if (style.animation === "fade") alpha = Math.min(1, elapsed / 0.16) * Math.min(1, remaining / 0.14);
  else if (style.animation === "pop") {
    const pop = Math.min(1, elapsed / 0.18);
    scale = 0.72 + evaluateEasing("ease-out", undefined, pop) * 0.34;
    alpha = Math.min(1, elapsed / 0.1);
  } else if (style.animation === "slide") {
    const slide = Math.min(1, elapsed / 0.2);
    offsetY = (1 - evaluateEasing("ease-out", undefined, slide)) * height * 0.06;
    alpha = Math.min(1, elapsed / 0.14);
  }

  const fontSize = (style.fontSize / 100) * height;
  const text = style.uppercase ? caption.text.toLocaleUpperCase() : caption.text;
  const centerY = style.positionY * height + offsetY;

  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);
  ctx.translate(width / 2, centerY);
  ctx.scale(scale, scale);
  ctx.font = `${style.bold ? 700 : 500} ${fontSize}px ${style.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  const words = caption.words.length > 0 ? caption.words : [{ text, start: caption.start, end: caption.end }];
  const spacing = fontSize * 0.24;
  const wordWidths = words.map((word) => {
    const display = style.uppercase ? word.text.toLocaleUpperCase() : word.text;
    return ctx.measureText(display).width;
  });
  const totalWidth = wordWidths.reduce((sum, value) => sum + value, 0) + spacing * Math.max(0, words.length - 1);
  const fit = totalWidth > width * 0.92 ? (width * 0.92) / totalWidth : 1;
  ctx.scale(fit, fit);

  if (style.background) {
    const padX = fontSize * 0.42;
    const padY = fontSize * 0.26;
    ctx.fillStyle = style.background;
    roundRectPath(ctx, -totalWidth / 2 - padX, -fontSize * 0.62 - padY, totalWidth + padX * 2, fontSize * 1.24 + padY * 2, fontSize * 0.24);
    ctx.fill();
  }

  let cursor = -totalWidth / 2;
  for (let index = 0; index < words.length; index++) {
    const word = words[index]!;
    const display = style.uppercase ? word.text.toLocaleUpperCase() : word.text;
    const wordWidth = wordWidths[index] ?? 0;
    const isActiveWord = style.karaoke && time >= word.start && time < word.end + 0.08;
    const isSung = style.karaoke && time >= word.end + 0.08;
    if (style.outlineColor && style.outlineWidth > 0) {
      ctx.strokeStyle = style.outlineColor;
      ctx.lineWidth = style.outlineWidth * (height / 1080);
      ctx.strokeText(display, cursor + wordWidth / 2, 0);
    }
    ctx.fillStyle = isActiveWord ? style.accentColor : style.color;
    if (isActiveWord) {
      ctx.save();
      ctx.shadowColor = style.accentColor;
      ctx.shadowBlur = fontSize * 0.35;
      ctx.fillText(display, cursor + wordWidth / 2, 0);
      ctx.restore();
    } else {
      ctx.fillText(display, cursor + wordWidth / 2, 0);
      if (isSung) {
        ctx.save();
        ctx.globalAlpha *= 0.85;
        ctx.fillStyle = style.accentColor;
        ctx.fillText(display, cursor + wordWidth / 2, 0);
        ctx.restore();
      }
    }
    cursor += wordWidth + spacing;
  }
  ctx.restore();
}

function drawShapeLayer(
  ctx: CanvasRenderingContext2D,
  layer: JustEditShapeLayer,
  width: number,
  height: number,
): void {
  const shapeWidth = layer.width * width;
  const shapeHeight = layer.height * height;
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.fillStyle = layer.fill;
  ctx.strokeStyle = layer.stroke;
  ctx.lineWidth = layer.strokeWidth;
  if (layer.shape === "rect") {
    roundRectPath(ctx, -shapeWidth / 2, -shapeHeight / 2, shapeWidth, shapeHeight, layer.radius * Math.min(width, height));
    if (layer.fill !== "transparent") ctx.fill();
    if (layer.strokeWidth > 0) ctx.stroke();
  } else if (layer.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(0, 0, shapeWidth / 2, shapeHeight / 2, 0, 0, Math.PI * 2);
    if (layer.fill !== "transparent") ctx.fill();
    if (layer.strokeWidth > 0) ctx.stroke();
  } else if (layer.shape === "line") {
    ctx.beginPath();
    ctx.moveTo(-shapeWidth / 2, 0);
    ctx.lineTo(shapeWidth / 2, 0);
    ctx.lineWidth = Math.max(1, layer.strokeWidth);
    ctx.stroke();
  } else {
    if (layer.points.length < 2) return;
    ctx.beginPath();
    let first = true;
    for (const point of layer.points) {
      const x = (point.x - 0.5) * shapeWidth;
      const y = (point.y - 0.5) * shapeHeight;
      if (first) {
        ctx.moveTo(x, y);
        first = false;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    if (layer.fill !== "transparent") ctx.fill();
    if (layer.strokeWidth > 0) ctx.stroke();
  }
  ctx.restore();
}

function drawParticleLayer(
  ctx: CanvasRenderingContext2D,
  layer: JustEditParticleLayer,
  localTime: number,
  width: number,
  height: number,
): void {
  const size = Math.min(width, height);
  ctx.save();
  ctx.fillStyle = layer.particleColor;
  for (let index = 0; index < layer.count; index++) {
    const seed = layer.seed + index * 37;
    const angle = seededUnit(seed) * Math.PI * 2;
    const speed = 0.3 + seededUnit(seed + 1) * 0.9;
    const distance = ((seededUnit(seed + 2) * layer.spread + localTime * layer.speed * speed) % 1.1) * width;
    const drift = Math.sin(localTime * 1.2 + seededUnit(seed + 3) * 6) * size * 0.04;
    const x = width / 2 + Math.cos(angle) * distance + drift;
    const y = height / 2 + Math.sin(angle) * distance * (height / width) * 0.7;
    const radius = layer.size * size * (0.4 + seededUnit(seed + 4) * 0.9);
    const fade = 1 - distance / (width * 1.1);
    if (fade <= 0) continue;
    ctx.globalAlpha = Math.max(0, Math.min(1, fade)) * (0.4 + seededUnit(seed + 5) * 0.6);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function colorFilterString(layer: JustEditLayer): string {
  const grade = layer.color;
  const parts: string[] = [];
  if (grade.brightness !== 100) parts.push(`brightness(${grade.brightness}%)`);
  if (grade.contrast !== 100) parts.push(`contrast(${grade.contrast}%)`);
  if (grade.saturation !== 100) parts.push(`saturate(${grade.saturation}%)`);
  if (grade.filter === "noir") parts.push("grayscale(1) contrast(115%)");
  else if (grade.filter === "vintage") parts.push("sepia(0.5) contrast(105%)");
  else if (grade.filter === "warm") parts.push("sepia(0.22) saturate(125%) hue-rotate(-8deg)");
  else if (grade.filter === "cool") parts.push("hue-rotate(12deg) saturate(110%) brightness(103%)");
  for (const effect of layer.effects) {
    if (effect.id === "blur") parts.push(`blur(${Math.max(0, effect.intensity)}px)`);
    else if (effect.id === "brightness") parts.push(`brightness(${100 + effect.intensity}%)`);
    else if (effect.id === "contrast") parts.push(`contrast(${100 + effect.intensity}%)`);
    else if (effect.id === "saturation") parts.push(`saturate(${100 + effect.intensity}%)`);
    else if (effect.id === "grayscale") parts.push(`grayscale(${effect.intensity / 100})`);
    else if (effect.id === "sepia") parts.push(`sepia(${effect.intensity / 100})`);
  }
  return parts.length > 0 ? parts.join(" ") : "none";
}

function applyRgbSplit(canvas: HTMLCanvasElement, offset: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || offset <= 0) return;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const copy = new Uint8ClampedArray(data);
  const shift = Math.round(offset);
  const width = canvas.width;
  const height = canvas.height;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const index = (row + x) * 4;
      const leftX = Math.max(0, x - shift);
      const rightX = Math.min(width - 1, x + shift);
      const leftIndex = (row + leftX) * 4;
      const rightIndex = (row + rightX) * 4;
      data[index] = copy[leftIndex] ?? 0;
      data[index + 1] = copy[index + 1] ?? 0;
      data[index + 2] = copy[rightIndex + 2] ?? 0;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function applyChromaticAberration(canvas: HTMLCanvasElement, amount: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || amount <= 0) return;
  const width = canvas.width;
  const height = canvas.height;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const copy = new Uint8ClampedArray(data);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const dx = (x - cx) / Math.max(1, cx);
      const dy = (y - cy) / Math.max(1, cy);
      const offset = amount * Math.min(1, Math.hypot(dx, dy));
      const rx = Math.round(x + dx * offset);
      const ry = Math.round(y + dy * offset);
      const bx = Math.round(x - dx * offset);
      const by = Math.round(y - dy * offset);
      const rIndex = (clamp(ry, 0, height - 1) * width + clamp(rx, 0, width - 1)) * 4;
      const bIndex = (clamp(by, 0, height - 1) * width + clamp(bx, 0, width - 1)) * 4;
      data[index] = copy[rIndex] ?? data[index] ?? 0;
      data[index + 2] = copy[bIndex + 2] ?? data[index + 2] ?? 0;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function applyGlitch(canvas: HTMLCanvasElement, intensity: number, time: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || intensity <= 0) return;
  const width = canvas.width;
  const height = canvas.height;
  const seed = Math.floor(time * 24);
  const slices = 6 + Math.floor(intensity / 4);
  applyRgbSplit(canvas, Math.max(1, intensity * 0.5));
  for (let slice = 0; slice < slices; slice++) {
    const y = Math.floor(seededUnit(seed * 13 + slice) * height);
    const h = Math.max(2, Math.floor((0.02 + seededUnit(seed + slice * 7) * 0.06) * height));
    const offset = Math.round((seededUnit(seed + slice * 31) - 0.5) * intensity * 4);
    ctx.drawImage(canvas, 0, y, width, h, offset, y, width, h);
  }
}

function applyDistortion(canvas: HTMLCanvasElement, intensity: number, time: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || intensity <= 0) return;
  const width = canvas.width;
  const height = canvas.height;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const copy = new Uint8ClampedArray(data);
  const amplitude = intensity * (width / 1080) * 4;
  const phase = time * 3.2;
  for (let y = 0; y < height; y++) {
    const offset = Math.round(Math.sin(y * 0.04 + phase) * amplitude * Math.sin((y / height) * Math.PI));
    if (offset === 0) continue;
    for (let x = 0; x < width; x++) {
      const sourceX = clamp(x - offset, 0, width - 1);
      const index = (y * width + x) * 4;
      const sourceIndex = (y * width + sourceX) * 4;
      data[index] = copy[sourceIndex] ?? 0;
      data[index + 1] = copy[sourceIndex + 1] ?? 0;
      data[index + 2] = copy[sourceIndex + 2] ?? 0;
      data[index + 3] = copy[sourceIndex + 3] ?? 0;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function applySharpen(canvas: HTMLCanvasElement, amount: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || amount <= 0) return;
  const width = canvas.width;
  const height = canvas.height;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const copy = new Uint8ClampedArray(data);
  const strength = Math.min(1.4, amount / 6);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = (y * width + x) * 4;
      const center = (copy[index] ?? 0) + (copy[index + 1] ?? 0) + (copy[index + 2] ?? 0);
      const neighbours = [
        (copy[index - 4] ?? 0) + (copy[index - 3] ?? 0) + (copy[index - 2] ?? 0),
        (copy[index + 4] ?? 0) + (copy[index + 5] ?? 0) + (copy[index + 6] ?? 0),
        (copy[index - width * 4] ?? 0) + (copy[index - width * 4 + 1] ?? 0) + (copy[index - width * 4 + 2] ?? 0),
        (copy[index + width * 4] ?? 0) + (copy[index + width * 4 + 1] ?? 0) + (copy[index + width * 4 + 2] ?? 0),
      ];
      const average = neighbours.reduce((sum, value) => sum + value, 0) / 12;
      const diff = (center / 3 - average) * strength;
      data[index] = clamp((copy[index] ?? 0) + diff, 0, 255);
      data[index + 1] = clamp((copy[index + 1] ?? 0) + diff, 0, 255);
      data[index + 2] = clamp((copy[index + 2] ?? 0) + diff, 0, 255);
    }
  }
  ctx.putImageData(image, 0, 0);
}

function drawLayerContent(
  ctx: CanvasRenderingContext2D,
  layer: JustEditLayer,
  localTime: number,
  time: number,
  media: JustEditMediaMap,
  width: number,
  height: number,
): void {
  if (layer.kind === "video" || layer.kind === "image") {
    const runtime = media.get(layer.mediaId);
    if (!runtime) return;
    if (layer.kind === "image" && runtime.image) {
      drawCover(ctx, runtime.image, runtime.image.naturalWidth, runtime.image.naturalHeight, layer.crop, width, height);
    } else if (layer.kind === "video" && runtime.video && runtime.video.readyState >= 2 && runtime.video.videoWidth > 0) {
      drawCover(ctx, runtime.video, runtime.video.videoWidth, runtime.video.videoHeight, layer.crop, width, height);
    }
    return;
  }
  if (layer.kind === "text") {
    drawTextLayer(ctx, layer, localTime, width, height);
    return;
  }
  if (layer.kind === "captions") {
    drawCaptionLayer(ctx, layer, time, width, height);
    return;
  }
  if (layer.kind === "shape") {
    drawShapeLayer(ctx, layer, width, height);
    return;
  }
  if (layer.kind === "particles") {
    drawParticleLayer(ctx, layer, localTime, width, height);
    return;
  }
}

function applyPixelEffects(
  canvas: HTMLCanvasElement,
  layer: JustEditLayer,
  time: number,
): void {
  for (const effect of layer.effects) {
    if (effect.id === "rgb-split") applyRgbSplit(canvas, effect.intensity * (canvas.width / 540));
    else if (effect.id === "chromatic") applyChromaticAberration(canvas, effect.intensity * (canvas.width / 1080) * 2.2);
    else if (effect.id === "glitch") applyGlitch(canvas, effect.intensity * (canvas.width / 720), time);
    else if (effect.id === "distortion") applyDistortion(canvas, effect.intensity, time);
    else if (effect.id === "sharpen") applySharpen(canvas, effect.intensity);
  }
}

function matrixToArgs(matrix: Mat): [number, number, number, number, number, number] {
  return matrix;
}

type TransitionState = {
  enter: number | null;
  exit: number | null;
  entering: { kind: "fade" | "slide" | "wipe" | "zoom" | "glitch"; progress: number } | null;
  exiting: { kind: "fade" | "slide" | "wipe" | "zoom" | "glitch"; progress: number } | null;
};

function getTransitionState(
  project: JustEditProject,
  layer: JustEditLayer,
  time: number,
): TransitionState {
  const simple: TransitionState = { enter: null, exit: null, entering: null, exiting: null };
  if (layer.kind !== "video" && layer.kind !== "image") return simple;
  const sameTrack = project.layers
    .filter(
      (candidate): candidate is JustEditVideoLayer =>
        (candidate.kind === "video" || candidate.kind === "image") &&
        candidate.trackId === layer.trackId &&
        !candidate.hidden,
    )
    .sort((a, b) => a.start - b.start);
  const index = sameTrack.findIndex((candidate) => candidate.id === layer.id);
  if (index === -1) return simple;
  const previous = sameTrack[index - 1];
  const next = sameTrack[index + 1];
  const enterTransition = layer.transitionIn && previous ? layer.transitionIn : null;
  const exitTransition = next?.transitionIn ?? null;
  if (enterTransition) {
    const start = layer.start - enterTransition.duration / 2;
    const progress = clamp((time - start) / enterTransition.duration, 0, 1);
    if (progress > 0 && progress < 1) {
      simple.entering = { kind: enterTransition.kind, progress };
    }
  }
  if (exitTransition) {
    const end = layer.start + layer.duration;
    const start = end - exitTransition.duration / 2;
    const progress = clamp((time - start) / exitTransition.duration, 0, 1);
    if (progress > 0 && progress < 1) {
      simple.exiting = { kind: exitTransition.kind, progress };
    }
  }
  return simple;
}

export function drawProjectFrame(
  ctx: CanvasRenderingContext2D,
  project: JustEditProject,
  time: number,
  media: JustEditMediaMap,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.fillStyle = "#03040a";
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  const pixelScale = width / 540;
  for (const layer of project.layers) {
    if (layer.hidden || layer.kind === "audio") continue;
    const end = layer.start + layer.duration;
    const transitions = getTransitionState(project, layer, time);
    const allowBefore = transitions.entering ? true : false;
    const allowAfter = transitions.exiting ? true : false;
    if (time < layer.start && !allowBefore) continue;
    if (time >= end && !allowAfter) continue;

    const localTime = clamp(time - layer.start, 0, Math.max(0.001, layer.duration));
    const matrixInfo = computeLayerMatrix(project, layer, localTime, width, height);
    const resolved = resolveTransformAt(layer.transform, layer.keyframes, localTime);
    let alpha = clamp(matrixInfo.opacity * resolved.opacity, 0, 1);

    // Transform-based effects: shake and zoom pulse.
    let extraX = 0;
    let extraY = 0;
    let extraScale = 1;
    for (const effect of layer.effects) {
      if (effect.id === "shake") {
        const seed = Math.floor(time * 24);
        extraX += (seededUnit(seed + 91) - 0.5) * effect.intensity * pixelScale * 3;
        extraY += (seededUnit(seed + 173) - 0.5) * effect.intensity * pixelScale * 3;
      } else if (effect.id === "zoom") {
        extraScale *= 1 + (effect.intensity / 100) * (0.5 + 0.5 * Math.sin(time * 6.2));
      }
    }

    const buffer = scratch("content", width, height);
    const bufferCtx = buffer.getContext("2d");
    if (!bufferCtx) continue;
    bufferCtx.setTransform(1, 0, 0, 1, 0, 0);
    bufferCtx.clearRect(0, 0, width, height);
    bufferCtx.globalAlpha = 1;
    bufferCtx.globalCompositeOperation = "source-over";
    bufferCtx.filter = "none";
    drawLayerContent(bufferCtx, layer, localTime, time, media, width, height);
    applyPixelEffects(buffer, layer, time);

    const transition = transitions.entering ?? transitions.exiting;
    const transitionKind = transition?.kind ?? null;
    const transitionProgress = transition?.progress ?? 0;
    const isEntering = transitions.entering !== null;
    let clipRect: { x: number; y: number; width: number; height: number } | null = null;
    if (transitionKind === "fade") {
      alpha *= isEntering ? transitionProgress : 1 - transitionProgress;
    } else if (transitionKind === "slide") {
      const eased = evaluateEasing("ease-out", undefined, isEntering ? transitionProgress : 1 - transitionProgress);
      extraX += (isEntering ? 1 - eased : -(1 - eased)) * width;
    } else if (transitionKind === "wipe") {
      const reveal = isEntering ? evaluateEasing("ease-out", undefined, transitionProgress) : 1 - evaluateEasing("ease-in", undefined, transitionProgress);
      clipRect = { x: 0, y: 0, width: width * reveal, height };
    } else if (transitionKind === "zoom") {
      const eased = evaluateEasing("ease-out", undefined, transitionProgress);
      extraScale *= isEntering ? 0.55 + eased * 0.45 : 1 + transitionProgress * 0.35;
      alpha *= isEntering ? eased : 1 - transitionProgress;
    } else if (transitionKind === "glitch") {
      applyGlitch(buffer, (1 - transitionProgress) * 24, time);
      alpha *= Math.max(0.25, transitionProgress);
    }

    const filter = colorFilterString(layer);
    const animated = (["x", "y", "rotation", "scale"] as const).some(
      (prop) => (layer.keyframes[prop]?.length ?? 0) > 0,
    );
    const sampleList: { local: number; weight: number }[] =
      layer.motionBlur && animated
        ? [
            { local: Math.max(0, localTime - 0.04), weight: 0.45 },
            { local: Math.max(0, localTime - 0.02), weight: 0.45 },
            { local: localTime, weight: 0.6 },
          ]
        : [{ local: localTime, weight: 1 }];

    const glow = layer.effects.find((effect) => effect.id === "glow");
    const hasPixelFilter = filter !== "none";

    const drawBuffer = (sourceMatrix: Mat, sampleAlpha: number) => {
      ctx.save();
      ctx.globalAlpha = sampleAlpha;
      ctx.globalCompositeOperation = layer.blendMode ?? "source-over";
      ctx.filter = filter;
      const withExtras: Mat = [
        sourceMatrix[0] * extraScale,
        sourceMatrix[1] * extraScale,
        sourceMatrix[2] * extraScale,
        sourceMatrix[3] * extraScale,
        sourceMatrix[4] + extraX,
        sourceMatrix[5] + extraY,
      ];
      ctx.setTransform(...matrixToArgs(withExtras));
      if (layer.mask.shape === "rect") {
        ctx.beginPath();
        ctx.rect(layer.mask.x * width, layer.mask.y * height, layer.mask.width * width, layer.mask.height * height);
        ctx.clip();
      } else if (layer.mask.shape === "ellipse") {
        ctx.beginPath();
        ctx.ellipse(
          (layer.mask.x + layer.mask.width / 2) * width,
          (layer.mask.y + layer.mask.height / 2) * height,
          (layer.mask.width / 2) * width,
          (layer.mask.height / 2) * height,
          0,
          0,
          Math.PI * 2,
        );
        ctx.clip();
      }
      if (clipRect) {
        ctx.beginPath();
        ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
        ctx.clip();
      }
      if (glow) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.filter = `${hasPixelFilter && filter !== "none" ? `${filter} ` : ""}blur(${Math.max(1, glow.intensity * pixelScale)}px)`;
        ctx.globalAlpha = sampleAlpha * 0.65;
        ctx.drawImage(buffer, 0, 0, width, height);
        ctx.restore();
        ctx.filter = filter;
      }
      ctx.drawImage(buffer, 0, 0, width, height);
      ctx.restore();
    };

    for (const sample of sampleList) {
      const sampleMatrix =
        sample.local === localTime
          ? matrixInfo.matrix
          : computeLayerMatrix(project, layer, sample.local, width, height).matrix;
      drawBuffer(sampleMatrix, alpha * sample.weight);
    }
  }
}

export type JustEditRuntimeMediaSource = {
  asset: JustEditMediaAsset;
  objectUrl: string;
};

/** Creates and preloads the runtime image/video elements for a project's media. */
export async function createRuntimeMedia(
  assets: JustEditMediaAsset[],
  resolveUrl: (asset: JustEditMediaAsset) => Promise<string | null> | string | null,
): Promise<JustEditMediaMap> {
  const map: JustEditMediaMap = new Map();
  for (const asset of assets) {
    try {
      const url = await resolveUrl(asset);
      if (!url) continue;
      if (asset.kind === "image") {
        const image = await new Promise<HTMLImageElement | null>((resolve) => {
          const element = new Image();
          element.crossOrigin = "anonymous";
          element.onload = () => resolve(element);
          element.onerror = () => resolve(null);
          element.src = url;
        });
        if (image) map.set(asset.id, { asset, objectUrl: url, image });
      } else if (asset.kind === "video") {
        const video = document.createElement("video");
        video.src = url;
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.crossOrigin = "anonymous";
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          video.addEventListener("loadeddata", done, { once: true });
          video.addEventListener("error", done, { once: true });
          window.setTimeout(done, 8000);
        });
        map.set(asset.id, { asset, objectUrl: url, video });
      } else {
        map.set(asset.id, { asset, objectUrl: url });
      }
    } catch {
      // Skip media that cannot be loaded; the timeline still opens.
    }
  }
  return map;
}

export function disposeRuntimeMedia(map: JustEditMediaMap): void {
  for (const runtime of map.values()) {
    if (runtime.video) {
      runtime.video.pause();
      runtime.video.removeAttribute("src");
      runtime.video.load();
    }
  }
  map.clear();
}

export async function seekVideoFrame(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : time + 0.5;
  const target = clamp(time, 0, Math.max(0, duration - 0.02));
  if (Math.abs(video.currentTime - target) < 0.002 && video.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 900);
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}
