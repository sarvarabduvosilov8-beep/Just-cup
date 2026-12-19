import type { Role } from "./code-lines";
import type { VideoTheme } from "./themes";

export type LyricFontId = "mono" | "sans" | "serif";
export type LyricAlignment = "theme" | "left" | "center" | "right";
export type LyricReadability = "theme" | "outline" | "shadow";

export type LyricStyle = {
  font: LyricFontId;
  size: number;
  alignment: LyricAlignment;
  color: string | null;
  readability: LyricReadability;
};

export const LYRIC_FONTS: readonly { id: LyricFontId; label: string; family: string }[] = [
  {
    id: "mono",
    label: "Kod",
    family: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  { id: "sans", label: "Sora", family: '"Sora", ui-sans-serif, system-ui, sans-serif' },
  { id: "serif", label: "Serif", family: 'Georgia, "Times New Roman", serif' },
];

export const LYRIC_ALIGNMENT_OPTIONS: readonly { id: LyricAlignment; label: string }[] = [
  { id: "theme", label: "Tema" },
  { id: "left", label: "Chap" },
  { id: "center", label: "Markaz" },
  { id: "right", label: "O‘ng" },
];

export const LYRIC_READABILITY_OPTIONS: readonly { id: LyricReadability; label: string }[] = [
  { id: "theme", label: "Tema" },
  { id: "outline", label: "Kontur" },
  { id: "shadow", label: "Soya" },
];

export const LYRIC_SIZE_MIN = 70;
export const LYRIC_SIZE_MAX = 140;

export const DEFAULT_LYRIC_STYLE: LyricStyle = {
  font: "mono",
  size: 100,
  alignment: "theme",
  color: null,
  readability: "theme",
};

export function getLyricFontFamily(font: LyricFontId): string {
  return LYRIC_FONTS.find((preset) => preset.id === font)?.family ?? LYRIC_FONTS[0]!.family;
}

export function getLyricTextAlignment(
  alignment: LyricAlignment,
  isWide: boolean,
): Exclude<LyricAlignment, "theme"> {
  return alignment === "theme" ? (isWide ? "center" : "left") : alignment;
}

export function getThemeRoleColors(theme: VideoTheme): Record<Role, string> {
  return {
    comment: theme.muted,
    first: theme.text,
    plain: theme.text,
    arg: theme.argument,
    pronoun: theme.accent,
    punct: theme.punctuation,
  };
}

export function getLyricOutlineColor(color: string): string {
  const hex = /^#([\da-f]{6})$/i.exec(color)?.[1];
  if (!hex) return "#05070d";
  const channels = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const luminance = channels.reduce((sum, value, index) => {
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return sum + linear * ([0.2126, 0.7152, 0.0722][index] ?? 0);
  }, 0);
  return luminance > 0.52 ? "#05070d" : "#ffffff";
}

export function getLyricPreviewEffect(
  style: LyricStyle,
  color: string,
  scale: number,
): { textShadow: string; WebkitTextStroke: string } {
  if (style.readability === "outline") {
    return {
      textShadow: "none",
      WebkitTextStroke: `${Math.max(0.75, 1.4 * scale)}px ${getLyricOutlineColor(color)}`,
    };
  }
  if (style.readability === "shadow") {
    return {
      textShadow: `0 ${2 * scale}px ${8 * scale}px rgba(0,0,0,0.95)`,
      WebkitTextStroke: "0 transparent",
    };
  }
  return {
    textShadow: `0 0 ${6 * scale}px ${color}`,
    WebkitTextStroke: "0 transparent",
  };
}

export function areLyricStylesEqual(a: LyricStyle, b: LyricStyle): boolean {
  return (
    a.font === b.font &&
    a.size === b.size &&
    a.alignment === b.alignment &&
    a.color === b.color &&
    a.readability === b.readability
  );
}
