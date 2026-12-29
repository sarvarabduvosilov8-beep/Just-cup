// Pure render configuration shared by the editor UI and the browser render adapters.
import { getAspectDimensions, type JustEditAspectId } from "./schema";

export type JustEditRenderQuality = "720p" | "1080p" | "2k" | "4k";
export type JustEditRenderFormat = "mp4" | "webm";

export const JUSTEDIT_RENDER_QUALITIES: readonly {
  id: JustEditRenderQuality;
  label: string;
  longSide: number;
  bitrate: number;
}[] = [
  { id: "720p", label: "HD 720p", longSide: 1280, bitrate: 3_000_000 },
  { id: "1080p", label: "FHD 1080p", longSide: 1920, bitrate: 6_000_000 },
  { id: "2k", label: "2K", longSide: 2560, bitrate: 12_000_000 },
  { id: "4k", label: "4K UHD", longSide: 3840, bitrate: 24_000_000 },
];

export const JUSTEDIT_RENDER_FORMATS: readonly { id: JustEditRenderFormat; label: string }[] = [
  { id: "mp4", label: "MP4 (H.264)" },
  { id: "webm", label: "WebM (VP9)" },
];

export function normalizeRenderQuality(value: unknown): JustEditRenderQuality {
  return JUSTEDIT_RENDER_QUALITIES.some((quality) => quality.id === value)
    ? (value as JustEditRenderQuality)
    : "1080p";
}

export function normalizeRenderFormat(value: unknown): JustEditRenderFormat {
  return value === "webm" ? "webm" : "mp4";
}

export function getRenderBitrate(quality: JustEditRenderQuality): number {
  return JUSTEDIT_RENDER_QUALITIES.find((item) => item.id === quality)?.bitrate ?? 6_000_000;
}

export function getRenderDimensions(
  aspect: JustEditAspectId,
  quality: JustEditRenderQuality,
): { width: number; height: number } {
  const base = getAspectDimensions(aspect);
  const long = JUSTEDIT_RENDER_QUALITIES.find((item) => item.id === quality)?.longSide ?? 1920;
  if (base.height >= base.width) {
    const height = long;
    const width = Math.round((height * base.width) / base.height / 2) * 2;
    return { width, height };
  }
  const width = long;
  const height = Math.round((width * base.height) / base.width / 2) * 2;
  return { width, height };
}

export function getRenderMimeType(format: JustEditRenderFormat): string {
  return format === "webm" ? "video/webm" : "video/mp4";
}

export function getRenderFileExtension(format: JustEditRenderFormat): string {
  return format === "webm" ? "webm" : "mp4";
}
