export type CaptionStyleSource = "captioncat" | "remotion-captioneer" | "tscaps";
export type CaptionStyleKind = "preset" | "animation" | "template";
export type CaptionStyleEffect =
  | "plain"
  | "pill"
  | "outline"
  | "glow"
  | "marker"
  | "comic"
  | "terminal"
  | "sticker"
  | "gradient";
export type CaptionStyleMotion =
  | "none"
  | "typewriter"
  | "bounce"
  | "wave"
  | "glow"
  | "flicker"
  | "scale"
  | "rise"
  | "spotlight"
  | "blur"
  | "karaoke"
  | "rainbow";

export type CaptionStylePreset = {
  id: string;
  name: string;
  source: CaptionStyleSource;
  sourceLabel: string;
  kind: CaptionStyleKind;
  effect: CaptionStyleEffect;
  motion: CaptionStyleMotion;
  fontFamily: string;
  textColor: string;
  accentColor: string;
  plateColor: string;
  fontWeight: number;
  alignment: "left" | "center" | "right";
  position: "top" | "center" | "bottom";
  uppercase: boolean;
  italic: boolean;
};

const CAPTIONCAT_PRESET_IDS = [
  "5o",
  "apple-music",
  "avatar-dialogue",
  "banger",
  "breaking-news",
  "chic",
  "chrome-heartbreaker",
  "clean",
  "coco",
  "gamerboy",
  "go-viral",
  "goa-24",
  "golden-ticket",
  "high-alert",
  "hip-hop",
  "ig-classic-sticker-2",
  "ig-classic-sticker",
  "ig-demure",
  "ig-sticker",
  "ig-typewriter",
  "imessage",
  "impact",
  "karaoke-1",
  "love-story",
  "main-character",
  "no-context",
  "poppy",
  "presentation",
  "punch",
  "slide-with-me",
  "snapchat",
  "sour-gummy",
  "take-your-chance",
  "twitch-classic",
  "vintage",
  "youtube-classic",
] as const;

const REMOTION_STYLE_IDS = [
  "word-highlight",
  "karaoke",
  "typewriter",
  "bounce",
  "wave",
  "glow",
  "typewriter-erase",
  "pill",
  "flicker",
  "highlighter",
  "blur",
  "rainbow",
  "scale",
  "spotlight",
] as const;

const REMOTION_PRESETS = [
  { id: "tiktok", name: "TikTok", accent: "#FE2C55", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "instagram-reels", name: "Instagram Reels", accent: "#E1306C", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "youtube-shorts", name: "YouTube Shorts", accent: "#FF0000", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "twitter-clips", name: "Twitter/X Clips", accent: "#1DA1F2", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "podcast-clean", name: "Podcast Clean", accent: "#FFFFFF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "podcast-bold", name: "Podcast Bold", accent: "#FFD700", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "cinematic-gold", name: "Cinematic Gold", accent: "#D4AF37", font: "Georgia, serif", position: "bottom" },
  { id: "cinematic-white", name: "Cinematic White", accent: "#00FF88", font: "Courier New, monospace", position: "center" },
  { id: "cinematic-neon", name: "Cinematic Neon", accent: "#00FFFF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "music-karaoke", name: "Music Karaoke", accent: "#FF6B6B", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "music-wave", name: "Music Wave", accent: "#00D4FF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "tutorial-typewriter", name: "Tutorial Typewriter", accent: "#00FF88", font: "Courier New, monospace", position: "center" },
  { id: "tutorial-erase", name: "Tutorial Erase", accent: "#00FF88", font: "Courier New, monospace", position: "center" },
  { id: "minimal-white", name: "Minimal White", accent: "#FFFFFF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "minimal-subtle", name: "Minimal Subtle", accent: "#FFFFFF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "gaming-neon", name: "Gaming Neon", accent: "#00FF88", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "gaming-bold", name: "Gaming Bold", accent: "#FF0055", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "news-ticker", name: "News Ticker", accent: "#00BCD4", font: "Inter, Arial, sans-serif", position: "center" },
  { id: "documentary", name: "Documentary", accent: "#D4AF37", font: "Georgia, serif", position: "bottom" },
  { id: "education-highlighter", name: "Education Highlighter", accent: "#FFEB3B", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "education-scale", name: "Education Scale", accent: "#34D399", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "fun-rainbow", name: "Fun Rainbow", accent: "#FF00FF", font: "Inter, Arial, sans-serif", position: "bottom" },
  { id: "retro-flicker", name: "Retro Flicker", accent: "#FF9500", font: "Inter, Arial, sans-serif", position: "bottom" },
] as const;

const TSCAPS_TEMPLATE_IDS = [
  "ada",
  "anya",
  "apollo",
  "aris",
  "bean",
  "boba",
  "cleo",
  "cora",
  "dot",
  "edie",
  "elio",
  "enzo",
  "ezra",
  "freya",
  "hugo",
  "iris",
  "ivo",
  "ivy",
  "juno",
  "kel",
  "lena",
  "levi",
  "lewis",
  "loki",
  "luca",
  "luna",
  "lyra",
  "maren",
  "margo",
  "milo",
  "mira",
  "miso",
  "naya",
  "nina",
  "noor",
  "nova",
  "nyx",
  "otto",
  "pastor",
  "pepper",
  "pico",
  "pippa",
  "remi",
  "ren",
  "rhea",
  "sara",
  "selene",
  "sol",
  "suki",
  "tala",
  "theo",
  "tito",
  "vera",
  "vida",
  "yuki",
  "ziggy",
] as const;

const ACCENT_COLORS = [
  "#f4c95d",
  "#ff5263",
  "#71e0c2",
  "#92a4ff",
  "#ff8ec6",
  "#63d5ff",
  "#b4e864",
  "#c8a0ff",
] as const;

const REMOTION_EFFECTS: Record<string, CaptionStyleEffect> = {
  "word-highlight": "outline",
  karaoke: "marker",
  typewriter: "terminal",
  bounce: "outline",
  wave: "plain",
  glow: "glow",
  "typewriter-erase": "terminal",
  pill: "pill",
  flicker: "glow",
  highlighter: "marker",
  blur: "glow",
  rainbow: "gradient",
  scale: "outline",
  spotlight: "glow",
};

const REMOTION_MOTIONS: Record<string, CaptionStyleMotion> = {
  "word-highlight": "karaoke",
  karaoke: "karaoke",
  typewriter: "typewriter",
  bounce: "bounce",
  wave: "wave",
  glow: "glow",
  "typewriter-erase": "typewriter",
  pill: "none",
  flicker: "flicker",
  highlighter: "karaoke",
  blur: "blur",
  rainbow: "rainbow",
  scale: "scale",
  spotlight: "spotlight",
};

function titleCase(id: string): string {
  const specialNames: Record<string, string> = {
    "5o": "5O",
    "ig-classic-sticker-2": "IG Classic Sticker 2",
    "ig-classic-sticker": "IG Classic Sticker",
    "ig-demure": "IG Demure",
    "ig-sticker": "IG Sticker",
    "ig-typewriter": "IG Typewriter",
    imessage: "iMessage",
    "goa-24": "Goa 24",
    "twitter-clips": "Twitter/X Clips",
  };
  return (
    specialNames[id] ??
    id
      .split("-")
      .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
      .join(" ")
  );
}

function getAccentColor(id: string, override?: string): string {
  if (override) return override;
  const hash = [...id].reduce((value, character) => value + character.charCodeAt(0), 0);
  return ACCENT_COLORS[hash % ACCENT_COLORS.length] ?? ACCENT_COLORS[0];
}

function getEffect(id: string): CaptionStyleEffect {
  if (/comic|banger|impact|loki|juno|tito|bean|high-alert|go-viral|ren|naya/.test(id)) return "comic";
  if (/marker|highlighter|pippa|education-highlighter|take-your-chance/.test(id)) return "marker";
  if (/terminal|typewriter|pico|nyx|kel|tutorial|code/.test(id)) return "terminal";
  if (/sticker|boba|imessage|chat|snapchat|gamerboy|poppy|sour-gummy/.test(id)) return "sticker";
  if (/pill|bubble|clean|broadcast|otto|selene|ada|youtube-classic/.test(id)) return "pill";
  if (/chrome|rainbow|gradient|hologram|lyra|main-character|noor/.test(id)) return "gradient";
  if (/glow|neon|cyberpunk|synthwave|ziggy|flicker|spotlight|vintage/.test(id)) return "glow";
  if (/outline|breaking-news|news-ticker|twitch|bold|lewis|freya/.test(id)) return "outline";
  if (/karaoke|music|apple-music|nina|miso|theo/.test(id)) return "marker";
  return "plain";
}

function getMotion(id: string): CaptionStyleMotion {
  if (/typewriter|pico|nyx/.test(id)) return "typewriter";
  if (/bounce|banger|loki|juno|tito|ren|naya|bean|boba/.test(id)) return "bounce";
  if (/wave|music-wave|sol/.test(id)) return "wave";
  if (/flicker|ziggy|retro-flicker/.test(id)) return "flicker";
  if (/rainbow|fun-rainbow/.test(id)) return "rainbow";
  if (/spotlight|documentary/.test(id)) return "spotlight";
  if (/blur|maren/.test(id)) return "blur";
  if (/glow|neon/.test(id)) return "glow";
  if (/scale|education-scale|nova/.test(id)) return "scale";
  if (/karaoke|highlighter|marker|pippa|nina|miso/.test(id)) return "karaoke";
  if (/rise|fade|slide|luna|pepper/.test(id)) return "rise";
  return "none";
}

function getFontFamily(id: string, override?: string): string {
  if (override) return override;
  if (/serif|cinematic-gold|documentary|love-story|margo|anya|cleo|sara|vida/.test(id)) {
    return "Georgia, 'Times New Roman', serif";
  }
  if (/mono|terminal|typewriter|pico|nyx|kel|tutorial|code/.test(id)) {
    return "'Courier New', ui-monospace, monospace";
  }
  if (/comic|banger|impact|gaming|loki|juno|tito|freya|elio|loki|tala/.test(id)) {
    return "Impact, 'Arial Narrow', sans-serif";
  }
  return "Arial, 'Helvetica Neue', sans-serif";
}

function createPreset(
  source: CaptionStyleSource,
  kind: CaptionStyleKind,
  id: string,
  name: string,
  overrides: Partial<Pick<CaptionStylePreset, "effect" | "motion" | "fontFamily" | "accentColor" | "position" | "alignment" | "uppercase" | "italic" | "fontWeight">> = {},
): CaptionStylePreset {
  const effect = overrides.effect ?? getEffect(id);
  return {
    id: `${source}:${kind}:${id}`,
    name,
    source,
    sourceLabel: source === "captioncat" ? "Captioncat" : source === "tscaps" ? "Tscaps" : "Remotion Captioneer",
    kind,
    effect,
    motion: overrides.motion ?? getMotion(id),
    fontFamily: getFontFamily(id, overrides.fontFamily),
    textColor: effect === "comic" || effect === "marker" ? "#101114" : "#fffdf7",
    accentColor: getAccentColor(id, overrides.accentColor),
    plateColor: effect === "terminal" ? "rgba(4, 13, 10, 0.92)" : "rgba(8, 10, 15, 0.78)",
    fontWeight: overrides.fontWeight ?? (/minimal|clean|subtle|yuki/.test(id) ? 600 : 800),
    alignment: overrides.alignment ?? (/left|news|terminal|karaoke|chat|lena|kel|nina/.test(id) ? "left" : "center"),
    position: overrides.position ?? (/headline|hook|poster|levi|luna|pastor/.test(id) ? "top" : "bottom"),
    uppercase: overrides.uppercase ?? /comic|banger|impact|gaming|neon|hormozi|viral|loki|juno|tito|freya|ren|naya|elio/.test(id),
    italic: overrides.italic ?? /serif|cinematic-gold|documentary|love-story|margo|anya|cleo|sara|vida/.test(id),
  };
}

const captioncatPresets = CAPTIONCAT_PRESET_IDS.map((id) =>
  createPreset("captioncat", "preset", id, titleCase(id)),
);

const remotionStyles = REMOTION_STYLE_IDS.map((id) =>
  createPreset("remotion-captioneer", "animation", id, titleCase(id), {
    effect: REMOTION_EFFECTS[id] ?? "plain",
    motion: REMOTION_MOTIONS[id] ?? "none",
    ...(id === "karaoke" || id === "highlighter" ? { accentColor: "#f4d54c" } : {}),
    ...(id === "rainbow" ? { uppercase: false } : {}),
  }),
);

const remotionPresets = REMOTION_PRESETS.map((preset) =>
  createPreset("remotion-captioneer", "preset", preset.id, preset.name, {
    accentColor: preset.accent,
    fontFamily: preset.font,
    position: preset.position,
    ...(preset.id.includes("karaoke") ? { effect: "marker" as const, motion: "karaoke" as const } : {}),
  }),
);

const tscapsTemplates = TSCAPS_TEMPLATE_IDS.map((id) =>
  createPreset("tscaps", "template", id, titleCase(id)),
);

export const CAPTION_STYLE_PRESETS: readonly CaptionStylePreset[] = [
  ...captioncatPresets,
  ...remotionStyles,
  ...remotionPresets,
  ...tscapsTemplates,
];

export const CAPTION_STYLE_COUNTS = {
  captioncat: captioncatPresets.length,
  "remotion-captioneer": remotionStyles.length + remotionPresets.length,
  tscaps: tscapsTemplates.length,
} as const;

export const CAPTION_STYLE_SOURCES: readonly { id: CaptionStyleSource | "all"; label: string }[] = [
  { id: "all", label: "Hammasi" },
  { id: "captioncat", label: "Captioncat" },
  { id: "remotion-captioneer", label: "Remotion" },
  { id: "tscaps", label: "Tscaps" },
];

export function getCaptionStylePreset(id: string): CaptionStylePreset | undefined {
  return CAPTION_STYLE_PRESETS.find((preset) => preset.id === id);
}
