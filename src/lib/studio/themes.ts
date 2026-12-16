/** Built-in visual palettes for the code-lyrics video renderer. */
export type ThemeId =
  | "neon-red" | "matrix" | "cyberpunk" | "ice-blue" | "violet" | "sunset"
  | "emerald" | "amber" | "rose" | "mono" | "ocean" | "synthwave"
  | "terminal-green" | "midnight" | "arctic" | "lava" | "lavender"
  | "gold" | "toxic" | "candy";

export type VideoTheme = {
  id: ThemeId;
  name: string;
  background: string;
  accent: string;
  text: string;
  muted: string;
  argument: string;
  punctuation: string;
  glow: string;
};

export const VIDEO_THEMES: readonly VideoTheme[] = [
  { id: "neon-red", name: "Neon Red", background: "#070708", accent: "#ff2d46", text: "#fff3d4", muted: "#8d919c", argument: "#ffe0ad", punctuation: "#a3abbd", glow: "rgba(255,45,70,0.34)" },
  { id: "matrix", name: "Matrix", background: "#020905", accent: "#19ff75", text: "#d8ffe6", muted: "#648d72", argument: "#aaffc4", punctuation: "#80c99b", glow: "rgba(25,255,117,0.30)" },
  { id: "cyberpunk", name: "Cyberpunk", background: "#090515", accent: "#ff3bd4", text: "#fff0fb", muted: "#9280a8", argument: "#54f7ff", punctuation: "#c7a9ff", glow: "rgba(255,59,212,0.32)" },
  { id: "ice-blue", name: "Ice Blue", background: "#04101b", accent: "#42c9ff", text: "#e8f8ff", muted: "#7898aa", argument: "#b2ecff", punctuation: "#9ac8dd", glow: "rgba(66,201,255,0.30)" },
  { id: "violet", name: "Violet", background: "#0a0614", accent: "#a879ff", text: "#f3eaff", muted: "#9383a8", argument: "#d7c0ff", punctuation: "#bba4e8", glow: "rgba(168,121,255,0.32)" },
  { id: "sunset", name: "Sunset", background: "#160907", accent: "#ff784e", text: "#fff0df", muted: "#a88a79", argument: "#ffd08a", punctuation: "#e5aa8b", glow: "rgba(255,120,78,0.30)" },
  { id: "emerald", name: "Emerald", background: "#04100c", accent: "#34d399", text: "#e5fff4", muted: "#729b89", argument: "#a7f3d0", punctuation: "#9ccbb5", glow: "rgba(52,211,153,0.30)" },
  { id: "amber", name: "Amber", background: "#120d03", accent: "#fbbf24", text: "#fff8df", muted: "#9c8b62", argument: "#fde68a", punctuation: "#d8c58e", glow: "rgba(251,191,36,0.28)" },
  { id: "rose", name: "Rose", background: "#14070d", accent: "#fb7185", text: "#fff0f3", muted: "#a7838c", argument: "#fecdd3", punctuation: "#e5aab6", glow: "rgba(251,113,133,0.30)" },
  { id: "mono", name: "Monochrome", background: "#080808", accent: "#f5f5f5", text: "#ffffff", muted: "#858585", argument: "#d4d4d4", punctuation: "#a3a3a3", glow: "rgba(245,245,245,0.22)" },
  { id: "ocean", name: "Ocean", background: "#031018", accent: "#2dd4bf", text: "#e6fffb", muted: "#729b9b", argument: "#99f6e4", punctuation: "#8bc9c5", glow: "rgba(45,212,191,0.28)" },
  { id: "synthwave", name: "Synthwave", background: "#10051b", accent: "#fb4cff", text: "#fff0ff", muted: "#9c80ad", argument: "#f0abfc", punctuation: "#c7a0e0", glow: "rgba(251,76,255,0.32)" },
  { id: "terminal-green", name: "Terminal", background: "#030a03", accent: "#9cff57", text: "#eaffd9", muted: "#78936c", argument: "#c8ff9e", punctuation: "#a9d78c", glow: "rgba(156,255,87,0.25)" },
  { id: "midnight", name: "Midnight", background: "#080d1b", accent: "#818cf8", text: "#eef0ff", muted: "#7f89aa", argument: "#c7d2fe", punctuation: "#a5b4fc", glow: "rgba(129,140,248,0.28)" },
  { id: "arctic", name: "Arctic", background: "#07131a", accent: "#a5f3fc", text: "#f0fdff", muted: "#7f9ca3", argument: "#cffafe", punctuation: "#a5dce3", glow: "rgba(165,243,252,0.25)" },
  { id: "lava", name: "Lava", background: "#160603", accent: "#ff4d00", text: "#fff1e8", muted: "#a77d6b", argument: "#ffb36b", punctuation: "#e29a78", glow: "rgba(255,77,0,0.30)" },
  { id: "lavender", name: "Lavender", background: "#100b18", accent: "#c4a7ff", text: "#f7f1ff", muted: "#9589a8", argument: "#e9d5ff", punctuation: "#c8b7e3", glow: "rgba(196,167,255,0.28)" },
  { id: "gold", name: "Gold", background: "#100d05", accent: "#eab308", text: "#fffbea", muted: "#978b61", argument: "#fde68a", punctuation: "#d6c47d", glow: "rgba(234,179,8,0.28)" },
  { id: "toxic", name: "Toxic", background: "#080d02", accent: "#c6ff00", text: "#f7ffd9", muted: "#89945f", argument: "#e4ff7a", punctuation: "#b9d77a", glow: "rgba(198,255,0,0.24)" },
  { id: "candy", name: "Candy", background: "#100817", accent: "#ff8bd1", text: "#fff1fa", muted: "#a58aa0", argument: "#ffd1ec", punctuation: "#e5b2d5", glow: "rgba(255,139,209,0.28)" },
] as const;

export const DEFAULT_THEME: ThemeId = "neon-red";

export function getTheme(id: ThemeId): VideoTheme {
  return VIDEO_THEMES.find((theme) => theme.id === id) ?? VIDEO_THEMES[0]!;
}
