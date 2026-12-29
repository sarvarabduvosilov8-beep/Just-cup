// Remembers the song studio's export choices in browser storage (never media or credentials).
import { DEFAULT_AUDIO_FADE_DURATION } from "./audio-fades";
import { DEFAULT_EXPORT_LAYOUT, type ExportLayoutId } from "./layouts";
import { DEFAULT_LYRIC_STYLE, type LyricStyle } from "./lyric-style";
import { DEFAULT_QUALITY, type QualityId } from "./quality";
import { savedProjectSettingsSchema } from "./saved-projects";
import { DEFAULT_THEME, type ThemeId } from "./themes";
import { DEFAULT_VIDEO_CARDS, DEFAULT_VIDEO_CARD_TRANSITION, type VideoCards, type VideoCardTransition } from "./video-cards";

export type RememberedExportSettings = {
  quality: QualityId;
  layout: ExportLayoutId;
  theme: ThemeId;
  lyricStyle: LyricStyle;
  videoCards: VideoCards;
  videoTransition: VideoCardTransition;
  audioFadeInDuration: number;
  audioFadeOutDuration: number;
};

export const EXPORT_SETTINGS_STORAGE_KEY = "justcup.export-settings.v1";

export const DEFAULT_EXPORT_SETTINGS: RememberedExportSettings = {
  quality: DEFAULT_QUALITY,
  layout: DEFAULT_EXPORT_LAYOUT,
  theme: DEFAULT_THEME,
  lyricStyle: { ...DEFAULT_LYRIC_STYLE },
  videoCards: {
    opening: { ...DEFAULT_VIDEO_CARDS.opening },
    closing: { ...DEFAULT_VIDEO_CARDS.closing },
  },
  videoTransition: DEFAULT_VIDEO_CARD_TRANSITION,
  audioFadeInDuration: DEFAULT_AUDIO_FADE_DURATION,
  audioFadeOutDuration: DEFAULT_AUDIO_FADE_DURATION,
};

function copies(settings: RememberedExportSettings): RememberedExportSettings {
  return {
    ...settings,
    lyricStyle: { ...settings.lyricStyle },
    videoCards: {
      opening: { ...settings.videoCards.opening },
      closing: { ...settings.videoCards.closing },
    },
  };
}

export function defaultExportSettings(): RememberedExportSettings {
  return copies(DEFAULT_EXPORT_SETTINGS);
}

export function readExportSettings(
  storage: Pick<Storage, "getItem">,
): RememberedExportSettings {
  const serialized = storage.getItem(EXPORT_SETTINGS_STORAGE_KEY);
  if (!serialized) return copies(DEFAULT_EXPORT_SETTINGS);

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return copies(DEFAULT_EXPORT_SETTINGS);
  }

  const result = savedProjectSettingsSchema.safeParse(parsed);
  if (!result.success) return copies(DEFAULT_EXPORT_SETTINGS);
  return copies(result.data as RememberedExportSettings);
}

export function writeExportSettings(
  storage: Pick<Storage, "setItem">,
  settings: RememberedExportSettings,
): void {
  storage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify(copies(settings)));
}

export function clearExportSettings(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(EXPORT_SETTINGS_STORAGE_KEY);
}
