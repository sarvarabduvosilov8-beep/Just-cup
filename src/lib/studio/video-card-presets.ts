import {
  VIDEO_CARD_DURATION_MAX,
  VIDEO_CARD_DURATION_MIN,
  copyVideoCards,
  type VideoCards,
} from "./video-cards";

export type VideoCardPreset = {
  id: string;
  name: string;
  cards: VideoCards;
};

export const VIDEO_CARD_PRESETS_STORAGE_KEY = "justcup.video-card-presets.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isVideoCard(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.enabled === "boolean" &&
    typeof value.text === "string" &&
    (value.background === "theme" || value.background === "photo") &&
    typeof value.duration === "number" &&
    Number.isFinite(value.duration) &&
    value.duration >= VIDEO_CARD_DURATION_MIN &&
    value.duration <= VIDEO_CARD_DURATION_MAX
  );
}

function isVideoCards(value: unknown): value is VideoCards {
  return isRecord(value) && isVideoCard(value.opening) && isVideoCard(value.closing);
}

function isVideoCardPreset(value: unknown): value is VideoCardPreset {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    value.name.trim().length > 0 &&
    isVideoCards(value.cards)
  );
}

export function readVideoCardPresets(storage: Pick<Storage, "getItem">): VideoCardPreset[] {
  const serialized = storage.getItem(VIDEO_CARD_PRESETS_STORAGE_KEY);
  if (!serialized) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isVideoCardPreset).map((preset) => ({
    id: preset.id,
    name: preset.name,
    cards: copyVideoCards(preset.cards),
  }));
}

export function writeVideoCardPresets(
  storage: Pick<Storage, "setItem">,
  presets: VideoCardPreset[],
): void {
  storage.setItem(VIDEO_CARD_PRESETS_STORAGE_KEY, JSON.stringify(presets));
}
