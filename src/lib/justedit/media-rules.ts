// Shared JustEDIT media validation rules (no browser or server imports).
export type JustEditMediaKind = "video" | "image" | "audio";

export const JUSTEDIT_MEDIA_BYTES: Record<JustEditMediaKind, number> = {
  video: 500 * 1024 * 1024,
  image: 25 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
};

const MIME_KINDS: Record<string, JustEditMediaKind> = {
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
  "video/x-m4v": "video",
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/gif": "image",
  "audio/mpeg": "audio",
  "audio/mp3": "audio",
  "audio/wav": "audio",
  "audio/x-wav": "audio",
  "audio/mp4": "audio",
  "audio/aac": "audio",
  "audio/ogg": "audio",
  "audio/webm": "audio",
  "audio/flac": "audio",
  "audio/x-flac": "audio",
};

/** Maps an accepted MIME type to the media kind it belongs to. */
export function justEditMediaKindForType(contentType: string): JustEditMediaKind | null {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return MIME_KINDS[normalized] ?? null;
}

export function justEditMediaSizeLimit(contentType: string): number {
  const kind = justEditMediaKindForType(contentType);
  return kind ? JUSTEDIT_MEDIA_BYTES[kind] : 0;
}

/** Returns a localized reason when a MIME type or size is not allowed. */
export function validateJustEditMedia(contentType: string, size: number): string | null {
  const kind = justEditMediaKindForType(contentType);
  if (!kind) return "Faqat MP4, MOV, WebM, PNG, JPG, WebP, GIF, MP3, WAV, AAC, OGG yoki FLAC fayllar qabul qilinadi.";
  if (!Number.isInteger(size) || size < 1) return "Fayl hajmi noto‘g‘ri.";
  if (size > JUSTEDIT_MEDIA_BYTES[kind]) {
    const limitMb = Math.round(JUSTEDIT_MEDIA_BYTES[kind] / (1024 * 1024));
    return `${kind === "video" ? "Video" : kind === "image" ? "Rasm" : "Audio"} ${limitMb} MB dan kichik bo‘lishi kerak.`;
  }
  return null;
}
