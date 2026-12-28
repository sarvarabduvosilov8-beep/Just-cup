import { z } from "zod";
import type { CodeLine } from "./code-lines";
import type { ExportLayoutId } from "./layouts";
import type { LyricStyle } from "./lyric-style";
import type { QualityId } from "./quality";
import type { ThemeId } from "./themes";
import type { VideoCards, VideoCardTransition } from "./video-cards";

export const STUDIO_LIBRARY_TOKEN_KEY = "justcup.project-library-key.v1";

const ownerTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);
const projectIdSchema = z.string().uuid();
const roleSchema = z.enum(["comment", "first", "plain", "arg", "pronoun", "punct"]);

export const savedCodeLineSchema = z.object({
  pieces: z.array(
    z.object({
      chars: z.array(z.string().min(1).max(2)).max(200),
      role: roleSchema,
      at: z.number().finite().min(0).max(600),
      dur: z.number().finite().min(0).max(1),
    }),
  ).max(200),
  start: z.number().finite().min(0).max(600),
  end: z.number().finite().min(0).max(600),
  length: z.number().int().nonnegative().max(200),
});

const savedVideoCardSchema = z.object({
  enabled: z.boolean(),
  text: z.string().max(180),
  background: z.enum(["theme", "photo"]),
  duration: z.number().finite().min(1).max(10),
});

export const savedVideoCardsSchema = z.object({
  opening: savedVideoCardSchema,
  closing: savedVideoCardSchema,
});

export const savedProjectSettingsSchema = z.object({
  quality: z.enum(["720p", "1080p", "2k"]),
  layout: z.enum(["vertical", "square", "landscape"]),
  theme: z.enum([
    "neon-red", "matrix", "cyberpunk", "ice-blue", "violet", "sunset", "emerald", "amber",
    "rose", "mono", "ocean", "synthwave", "terminal-green", "midnight", "arctic", "lava",
    "lavender", "gold", "toxic", "candy",
  ]),
  lyricStyle: z.object({
    font: z.enum(["mono", "sans", "serif"]),
    size: z.number().int().min(70).max(140),
    alignment: z.enum(["theme", "left", "center", "right"]),
    color: z.string().regex(/^#[\da-f]{6}$/i).nullable(),
    readability: z.enum(["theme", "outline", "shadow"]),
  }),
  videoCards: savedVideoCardsSchema,
  videoTransition: z.enum(["cut", "fade"]),
  audioFadeInDuration: z.number().finite().min(0).max(3),
  audioFadeOutDuration: z.number().finite().min(0).max(3),
});

const savedBackgroundSchema = z.object({
  kind: z.enum(["image", "video"]),
  path: z.string().min(1).max(400),
  fileName: z.string().min(1).max(160),
});

export const saveStudioProjectSchema = z.object({
  ownerToken: ownerTokenSchema,
  id: projectIdSchema,
  title: z.string().trim().min(1).max(100),
  sourceFileName: z.string().min(1).max(160),
  audioPath: z.string().min(1).max(400),
  background: savedBackgroundSchema.nullable(),
  lines: z.array(savedCodeLineSchema).min(1).max(6000),
  settings: savedProjectSettingsSchema,
});

export const savedProjectIdInputSchema = z.object({
  ownerToken: ownerTokenSchema,
  id: projectIdSchema,
});

export const cleanupSavedProjectAssetsInputSchema = savedProjectIdInputSchema.extend({
  paths: z.array(z.string().min(1).max(400)).max(2),
});

export const createProjectAssetInputSchema = z.object({
  ownerToken: ownerTokenSchema,
  id: projectIdSchema,
  asset: z.enum(["audio", "background"]),
  kind: z.enum(["audio", "image", "video"]),
  fileName: z.string().min(1).max(160),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive(),
}).refine(
  ({ asset, kind }) =>
    asset === "audio" ? kind === "audio" || kind === "video" : kind === "image" || kind === "video",
  { message: "Asset kind does not match the project asset.", path: ["kind"] },
);

export type SavedProjectSettings = z.infer<typeof savedProjectSettingsSchema> & {
  quality: QualityId;
  layout: ExportLayoutId;
  theme: ThemeId;
  lyricStyle: LyricStyle;
  videoCards: VideoCards;
  videoTransition: VideoCardTransition;
};
export type SavedCodeLine = z.infer<typeof savedCodeLineSchema> & CodeLine;
export type SavedBackground = z.infer<typeof savedBackgroundSchema>;
export type SaveStudioProjectInput = z.infer<typeof saveStudioProjectSchema>;
export type SavedProjectSummary = {
  id: string;
  title: string;
  sourceFileName: string;
  backgroundFileName: string | null;
  updatedAt: string;
};

export function getStudioLibraryToken(
  storage: Pick<Storage, "getItem" | "setItem">,
  cryptoSource: Pick<Crypto, "getRandomValues"> = globalThis.crypto,
): string {
  const existing = storage.getItem(STUDIO_LIBRARY_TOKEN_KEY);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;

  const bytes = cryptoSource.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  storage.setItem(STUDIO_LIBRARY_TOKEN_KEY, token);
  return token;
}
