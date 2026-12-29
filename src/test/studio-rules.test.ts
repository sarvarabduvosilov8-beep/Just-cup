import { describe, expect, it } from "vitest";
import { buildCodeLines, replaceCodeLineText, shiftCodeLineStart } from "@/lib/studio/code-lines";
import { buildLyricSrt } from "@/lib/studio/lyric-srt";
import {
  canRedoTiming,
  canUndoTiming,
  createTimingHistory,
  pushTimingHistory,
  redoLyricTiming,
  undoLyricTiming,
} from "@/lib/studio/timing-history";
import {
  clearExportSettings,
  DEFAULT_EXPORT_SETTINGS,
  EXPORT_SETTINGS_STORAGE_KEY,
  readExportSettings,
  writeExportSettings,
} from "@/lib/studio/export-settings";
import {
  getStudioLibraryToken,
  STUDIO_LIBRARY_TOKEN_KEY,
  MAX_SAVED_RENDER_VIDEO_BYTES,
  createProjectAssetInputSchema,
  saveStudioProjectSchema,
  savedProjectSettingsSchema,
  saveTextVideoInputSchema,
} from "@/lib/studio/saved-projects";
import {
  applySongFadeToSamples,
  AUDIO_FADE_DURATION_MAX,
  DEFAULT_AUDIO_FADE_DURATION,
  getSongFadeGain,
} from "@/lib/studio/audio-fades";
import { DAILY_LIMIT, canCreateVideo } from "@/lib/studio/limits";
import { DEFAULT_EXPORT_LAYOUT, EXPORT_LAYOUTS, getLayoutDimensions } from "@/lib/studio/layouts";
import { getQuality, QUALITY_PRESETS } from "@/lib/studio/quality";
import { getRenderVideoBitrate, RENDER_AUDIO_BITRATE } from "@/lib/studio/render-limits";
import {
  areLyricStylesEqual,
  DEFAULT_LYRIC_STYLE,
  getLyricFontFamily,
  getLyricOutlineColor,
  getLyricPreviewEffect,
  getLyricTextAlignment,
  getThemeRoleColors,
} from "@/lib/studio/lyric-style";
import { getTheme } from "@/lib/studio/themes";
import {
  areVideoCardsEqual,
  DEFAULT_VIDEO_CARD_TRANSITION,
  DEFAULT_VIDEO_CARDS,
  getVideoSequenceDuration,
  getVideoSequenceFadeOpacity,
  getVideoSequencePosition,
} from "@/lib/studio/video-cards";
import {
  readVideoCardPresets,
  VIDEO_CARD_PRESETS_STORAGE_KEY,
  writeVideoCardPresets,
} from "@/lib/studio/video-card-presets";

describe("song audio fades", () => {
  it("defaults to no fade and clamps each duration to three seconds", () => {
    expect(DEFAULT_AUDIO_FADE_DURATION).toBe(0);
    expect(AUDIO_FADE_DURATION_MAX).toBe(3);
    expect(getSongFadeGain(0, 10, 0, 0)).toBe(1);
    expect(getSongFadeGain(0.5, 10, 8, 8)).toBeCloseTo(1 / 6);
  });

  it("fades the beginning and end of the song with a shared preview envelope", () => {
    expect(getSongFadeGain(0, 10, 2, 2)).toBe(0);
    expect(getSongFadeGain(1, 10, 2, 2)).toBeCloseTo(0.5);
    expect(getSongFadeGain(2, 10, 2, 2)).toBe(1);
    expect(getSongFadeGain(9, 10, 2, 2)).toBeCloseTo(0.5);
    expect(getSongFadeGain(10, 10, 2, 2)).toBe(0);
    expect(getSongFadeGain(2, 4, 3, 3)).toBeCloseTo(2 / 3);
  });

  it("applies the same envelope to exported audio samples across chunk boundaries", () => {
    const samples = new Float32Array([1, 1, 1, 1]);
    applySongFadeToSamples(samples, 8, 10, 1.2, 1, 0);
    expect(samples[0]).toBeCloseTo(0.8);
    expect(samples[1]).toBeCloseTo(0.9);
    expect(samples[2]).toBe(1);
    expect(samples[3]).toBe(1);

    const endSamples = new Float32Array([1, 1, 1]);
    applySongFadeToSamples(endSamples, 9, 10, 1.2, 0, 0.5);
    expect(endSamples[0]).toBeCloseTo(0.6);
    expect(endSamples[1]).toBeCloseTo(0.4);
    expect(endSamples[2]).toBeCloseTo(0.2);
  });
});

describe("daily limit", () => {
  it("lets a visitor create 3 videos a day and blocks the 4th", () => {
    expect(DAILY_LIMIT).toBe(3);
    expect(canCreateVideo({ isAdmin: false, usedToday: 2 })).toBe(true);
    expect(canCreateVideo({ isAdmin: false, usedToday: 3 })).toBe(false);
  });

  it("blocks uploads when the usage database is unavailable", () => {
    expect(canCreateVideo({ isAdmin: false, usedToday: 0, backendReady: false })).toBe(false);
  });

  it("never limits an admin", () => {
    expect(canCreateVideo({ isAdmin: true, usedToday: 500 })).toBe(true);
  });
});

describe("export quality", () => {
  it("offers 720p, 1080p and 2K vertical sizes", () => {
    expect(QUALITY_PRESETS.map((q) => [q.id, q.width, q.height])).toEqual([
      ["720p", 720, 1280],
      ["1080p", 1080, 1920],
      ["2k", 1440, 2560],
    ]);
    expect(getQuality("2k").bitrate).toBe(12_000_000);
  });

  it("raises 2K bitrate for short videos and fits longer exports below the library limit", () => {
    const shortVideoBitrate = getRenderVideoBitrate(getQuality("2k"), 180);
    const longVideoBitrate = getRenderVideoBitrate(getQuality("2k"), 620);

    expect(shortVideoBitrate).toBe(12_000_000);
    expect(longVideoBitrate).toBeLessThan(shortVideoBitrate);
    expect(((longVideoBitrate + RENDER_AUDIO_BITRATE) * 620) / 8).toBeLessThanOrEqual(
      MAX_SAVED_RENDER_VIDEO_BYTES * 0.9,
    );
  });
});

describe("export layouts", () => {
  it("offers vertical, square and landscape frames at each quality", () => {
    expect(DEFAULT_EXPORT_LAYOUT).toBe("vertical");
    expect(EXPORT_LAYOUTS.map((layout) => layout.ratio)).toEqual(["9:16", "1:1", "16:9"]);
    expect(
      QUALITY_PRESETS.map((quality) => [
        getLayoutDimensions(quality, "vertical"),
        getLayoutDimensions(quality, "square"),
        getLayoutDimensions(quality, "landscape"),
      ]),
    ).toEqual([
      [
        { width: 720, height: 1280 },
        { width: 720, height: 720 },
        { width: 1280, height: 720 },
      ],
      [
        { width: 1080, height: 1920 },
        { width: 1080, height: 1080 },
        { width: 1920, height: 1080 },
      ],
      [
        { width: 1440, height: 2560 },
        { width: 1440, height: 1440 },
        { width: 2560, height: 1440 },
      ],
    ]);
  });
});

describe("lyric styling", () => {
  it("uses the existing theme typography and theme-based alignment by default", () => {
    expect(DEFAULT_LYRIC_STYLE).toEqual({
      font: "mono",
      size: 100,
      alignment: "theme",
      color: null,
      readability: "theme",
    });
    expect(getLyricFontFamily("mono")).toContain("JetBrains Mono");
    expect(getLyricTextAlignment("theme", false)).toBe("left");
    expect(getLyricTextAlignment("theme", true)).toBe("center");
  });

  it("maps theme lyric roles and detects style edits", () => {
    const colors = getThemeRoleColors(getTheme("matrix"));
    expect(colors.comment).toBe(getTheme("matrix").muted);
    expect(colors.pronoun).toBe(getTheme("matrix").accent);
    expect(areLyricStylesEqual(DEFAULT_LYRIC_STYLE, { ...DEFAULT_LYRIC_STYLE })).toBe(true);
    expect(areLyricStylesEqual(DEFAULT_LYRIC_STYLE, { ...DEFAULT_LYRIC_STYLE, size: 105 })).toBe(false);
  });

  it("chooses a contrasting outline and previews outline or shadow effects", () => {
    expect(getLyricOutlineColor("#ffffff")).toBe("#05070d");
    expect(getLyricOutlineColor("#000000")).toBe("#ffffff");
    expect(
      getLyricPreviewEffect({ ...DEFAULT_LYRIC_STYLE, readability: "outline" }, "#ffffff", 1)
        .WebkitTextStroke,
    ).toContain("#05070d");
    expect(
      getLyricPreviewEffect({ ...DEFAULT_LYRIC_STYLE, readability: "shadow" }, "#ffffff", 1).textShadow,
    ).toContain("rgba(0,0,0,0.95)");
  });
});

describe("opening and closing video cards", () => {
  it("keeps the original video duration and lyric timeline when cards are unused", () => {
    expect(getVideoSequenceDuration(12, DEFAULT_VIDEO_CARDS)).toBe(12);
    expect(getVideoSequencePosition(4, 12, DEFAULT_VIDEO_CARDS)).toEqual({ kind: "lyrics", time: 4 });
  });

  it("ignores edits to disabled cards when deciding whether a render is stale", () => {
    const untouched = {
      opening: { ...DEFAULT_VIDEO_CARDS.opening, text: "Ignored while disabled", duration: 8 },
      closing: { ...DEFAULT_VIDEO_CARDS.closing, background: "photo" as const },
    };
    expect(areVideoCardsEqual(DEFAULT_VIDEO_CARDS, untouched)).toBe(true);
  });

  it("places enabled cards before and after the lyric segment", () => {
    const cards = {
      opening: { enabled: true, text: "Song title", background: "theme" as const, duration: 2 },
      closing: { enabled: true, text: "Thanks", background: "photo" as const, duration: 4 },
    };
    expect(getVideoSequenceDuration(12, cards)).toBe(18);
    expect(getVideoSequencePosition(1, 12, cards)).toMatchObject({ kind: "opening", time: 1 });
    expect(getVideoSequencePosition(2, 12, cards)).toMatchObject({ kind: "lyrics", time: 0 });
    expect(getVideoSequencePosition(14, 12, cards)).toMatchObject({ kind: "closing", time: 0 });
  });
});

describe("video card transitions", () => {
  const cards = {
    opening: { enabled: true, text: "Title", background: "theme" as const, duration: 2 },
    closing: { enabled: true, text: "Thanks", background: "theme" as const, duration: 4 },
  };

  it("uses cuts by default and fades through black at both card boundaries", () => {
    expect(DEFAULT_VIDEO_CARD_TRANSITION).toBe("cut");
    expect(getVideoSequenceFadeOpacity(2, 12, cards, "cut")).toBe(0);
    expect(getVideoSequenceFadeOpacity(1.85, 12, cards, "fade")).toBeCloseTo(0.5);
    expect(getVideoSequenceFadeOpacity(2, 12, cards, "fade")).toBe(1);
    expect(getVideoSequenceFadeOpacity(2.15, 12, cards, "fade")).toBeCloseTo(0.5);
    expect(getVideoSequenceFadeOpacity(13.85, 12, cards, "fade")).toBeCloseTo(0.5);
    expect(getVideoSequenceFadeOpacity(14, 12, cards, "fade")).toBe(1);
    expect(getVideoSequenceFadeOpacity(14.15, 12, cards, "fade")).toBeCloseTo(0.5);
  });

  it("does not fade when the sequence has no card boundaries", () => {
    expect(getVideoSequenceFadeOpacity(4, 12, DEFAULT_VIDEO_CARDS, "fade")).toBe(0);
  });
});

describe("saved video card presets", () => {
  it("persists named card settings and reloads them from browser storage", () => {
    const values = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
    };
    const preset = {
      id: "preset-1",
      name: "Opening and closing",
      cards: {
        opening: { enabled: true, text: "Welcome", background: "photo" as const, duration: 2.5 },
        closing: { enabled: false, text: "Thanks", background: "theme" as const, duration: 4 },
      },
    };

    writeVideoCardPresets(storage, [preset]);

    expect(values.get(VIDEO_CARD_PRESETS_STORAGE_KEY)).toContain("Opening and closing");
    expect(readVideoCardPresets(storage)).toEqual([preset]);
  });

  it("ignores malformed or invalid saved entries", () => {
    const storage: Pick<Storage, "getItem"> = {
      getItem: () =>
        JSON.stringify([
          {
            id: "invalid",
            name: "Invalid",
            cards: {
              ...DEFAULT_VIDEO_CARDS,
              opening: { ...DEFAULT_VIDEO_CARDS.opening, duration: 50 },
            },
          },
        ]),
    };
    expect(readVideoCardPresets(storage)).toEqual([]);
    expect(readVideoCardPresets({ getItem: () => "{" })).toEqual([]);
  });
});

describe("lyrics as code", () => {
  it("keeps Uzbek apostrophes and lets users correct a line without shifting its timing", () => {
    const [line] = buildCodeLines([
      { text: "oʻzbekiston", start: 1.2, end: 1.5 },
      { text: "g‘ururi", start: 1.6, end: 1.9 },
    ]);
    expect(line).toBeDefined();
    if (!line) return;

    const originalStart = line.start;
    const originalEnd = line.end;
    const edited = replaceCodeLineText(line, "Oʻzbekiston tili", 0);
    const text = edited.pieces.map((piece) => piece.chars.join("")).join("");

    expect(text).toContain("oʻzbekiston");
    expect(text).toContain("tili");
    expect(edited.start).toBe(originalStart);
    expect(edited.end).toBe(originalEnd);
  });

  it("writes a lyric line as a method chain", () => {
    const text = (words: string[]) => {
      const timed = words.map((w, i) => ({ text: w, start: 10 + i * 0.3, end: 10.25 + i * 0.3 }));
      // line 0 is always a comment, so put a one-word line in front
      const lines = buildCodeLines([{ text: "Hey.", start: 0, end: 0.3 }, ...timed]);
      return lines.map((l) => l.pieces.map((p) => p.chars.join("")).join(""));
    };
    expect(text(["how", "can", "we", "go", "back", "to"])).toEqual(["// hey.", "how.canWe.goBack(to);"]);
  });

  it("shifts a lyric line and all its typing times by the same offset", () => {
    const [line] = buildCodeLines([
      { text: "sing", start: 2, end: 2.3 },
      { text: "now", start: 2.3, end: 2.6 },
    ]);
    expect(line).toBeDefined();
    if (!line) return;

    const shifted = shiftCodeLineStart(line, 5.5);
    expect(shifted.start).toBe(5.5);
    expect(shifted.end).toBeCloseTo(line.end + 3.5);
    expect(shifted.pieces.map((piece) => piece.at)).toEqual(line.pieces.map((piece) => piece.at + 3.5));
    expect(shifted.pieces.map((piece) => piece.dur)).toEqual(line.pieces.map((piece) => piece.dur));
    expect(shiftCodeLineStart(line, -2).start).toBe(0);
  });
});

describe("telegram launch data", () => {
  it("accepts data signed by Telegram's key and rejects tampered data", async () => {
    const { dataCheckString, verifyInitData } = await import("@/lib/studio/telegram-init-data");
    const botId = 42;
    const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const publicHex = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString("hex");
    const now = Date.now();
    const params = new URLSearchParams({
      auth_date: String(Math.floor(now / 1000)),
      user: JSON.stringify({ id: 777, first_name: "A" }),
      query_id: "q1",
    });
    const signature = await crypto.subtle.sign(
      "Ed25519",
      keys.privateKey,
      new TextEncoder().encode(dataCheckString(params.toString(), botId)),
    );
    params.set("signature", Buffer.from(signature).toString("base64url"));
    params.set("hash", "abc");

    expect(await verifyInitData(params.toString(), botId, publicHex, now)).toBe(777);
    const forged = new URLSearchParams(params);
    forged.set("user", JSON.stringify({ id: 999 }));
    expect(await verifyInitData(forged.toString(), botId, publicHex, now)).toBeNull();
    expect(await verifyInitData(params.toString(), botId, publicHex, now + 2 * 86_400_000)).toBeNull();
    expect(await verifyInitData(params.toString(), botId, publicHex, now - 10 * 60_000)).toBeNull();
  });
});

describe("telegram bot replies", () => {
  const app = "https://example.test/";
  const chat = { id: 5, type: "private" };

  it("answers a song with a button that opens the studio with that song", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate({ message: { chat, audio: { file_id: "AbC_123-xyz", file_size: 1000, title: "My Song" } } }, app);
    const button = reply?.reply_markup && "inline_keyboard" in reply.reply_markup ? reply.reply_markup.inline_keyboard[0]?.[0] : undefined;
    expect(button && "web_app" in button ? button.web_app.url : null).toBe(`${app}?tgfile=AbC_123-xyz&tgname=My%20Song.mp3`);
  });

  it("does not offer files over 20 MB, and stays silent in groups", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const big = replyForUpdate({ message: { chat, audio: { file_id: "AbC_123-xyz", file_size: 21 * 1024 * 1024 } } }, app);
    expect(JSON.stringify(big)).not.toContain("tgfile");
    expect(replyForUpdate({ message: { chat: { id: 5, type: "group" }, text: "/start" } }, app)).toBeNull();
  });

  it("opens a compact studio and library menu on /start", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate({ message: { chat, text: "/start" } }, app);
    const markup = reply?.reply_markup;
    expect(markup && "keyboard" in markup ? markup.keyboard[0] : []).toEqual([
      { text: "🎬 Studiya", web_app: { url: app } },
      { text: "📚 Kutubxona", web_app: { url: `${app}?library=send` } },
    ]);
  });

  it("shows admin-only controls only in the admin keyboard and routes /library", async () => {
    const { botActionForText, replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate({ message: { chat, text: "/start" } }, app, true);
    const markup = reply?.reply_markup;
    expect(markup && "keyboard" in markup ? markup.keyboard[1] : []).toEqual([
      { text: "📊 7 kunlik statistika" },
      { text: "⚙️ Botni sozlash" },
    ]);
    expect(botActionForText("📊 7 kunlik statistika")).toBe("/stats");
    expect(botActionForText("⚙️ Botni sozlash")).toBe("/setup");
    const library = replyForUpdate({ message: { chat, text: "/library" } }, app);
    expect(library?.text).toContain("tayyor MP4");
  });
});

describe("video themes", () => {
  it("provides 20 distinct built-in visual themes", async () => {
    const { VIDEO_THEMES, DEFAULT_THEME, getTheme } = await import("@/lib/studio/themes");
    expect(VIDEO_THEMES).toHaveLength(20);
    expect(new Set(VIDEO_THEMES.map((theme) => theme.id)).size).toBe(20);
    expect(getTheme(DEFAULT_THEME).id).toBe("neon-red");
  });

  it("uses the default theme when an unknown value is passed", async () => {
    const { getTheme } = await import("@/lib/studio/themes");
    expect(getTheme("not-a-theme" as never).id).toBe("neon-red");
  });
});

it("accepts audio and video documents by filename when Telegram omits MIME type", async () => {
  const { replyForUpdate } = await import("@/lib/studio/bot-replies");
  const reply = replyForUpdate(
    { message: { chat: { id: 9, type: "private" }, document: { file_id: "document_file_id_123", file_name: "track.mp3" } } },
    "https://example.test/",
  );
  expect(reply?.text).toContain("Qabul qildim");
  expect(reply?.reply_markup && "inline_keyboard" in reply.reply_markup ? reply.reply_markup.inline_keyboard[0]?.[0] : undefined).toEqual({
    text: "🎬 Videoni yasash",
    web_app: { url: "https://example.test/?tgfile=document_file_id_123&tgname=track.mp3" },
  });
});


describe("telegram media filenames", () => {
  it("adds an audio extension when Telegram only provides a track title", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate(
      { message: { chat: { id: 12, type: "private" }, audio: { file_id: "audio_file_12345", title: "My Track", mime_type: "audio/mpeg" } } },
      "https://example.test/",
    );
    const button = reply?.reply_markup && "inline_keyboard" in reply.reply_markup ? reply.reply_markup.inline_keyboard[0]?.[0] : undefined;
    expect(button && "web_app" in button ? button.web_app.url : "").toContain("tgname=My%20Track.mp3");
  });

  it("sanitizes document filenames before putting them in the Mini App URL", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate(
      { message: { chat: { id: 12, type: "private" }, document: { file_id: "audio_file_12345", file_name: "../../bad name.mp3", mime_type: "audio/mpeg" } } },
      "https://example.test/",
    );
    const button = reply?.reply_markup && "inline_keyboard" in reply.reply_markup ? reply.reply_markup.inline_keyboard[0]?.[0] : undefined;
    const url = button && "web_app" in button ? button.web_app.url : "";
    expect(url).toContain("tgname=..-..-bad%20name.mp3");
    expect(url).not.toContain("%2F");
  });
});


describe("bounded Telegram downloads", () => {
  it("rejects a response whose declared size is over the limit", async () => {
    const { boundedTelegramDownload } = await import("@/lib/telegram-bot.server");
    const response = await boundedTelegramDownload(
      new Response("12345", { headers: { "content-length": "5" } }),
      4,
    );
    expect(response.status).toBe(413);
  });

  it("enforces the limit when Content-Length is missing", async () => {
    const { boundedTelegramDownload } = await import("@/lib/telegram-bot.server");
    const response = await boundedTelegramDownload(new Response("12345"), 4);
    expect(response.status).toBe(413);
  });

  it("returns a small file with private cache headers", async () => {
    const { boundedTelegramDownload } = await import("@/lib/telegram-bot.server");
    const response = await boundedTelegramDownload(
      new Response("song", { headers: { "content-type": "audio/mpeg" } }),
      8,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(await response.text()).toBe("song");
  });
});


describe("Telegram bot command and file identifiers", () => {
  it("recognizes commands addressed to the bot username", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate(
      { message: { chat: { id: 5, type: "private" }, text: "/start@justcup_stage_test_bot" } },
      "https://example.test/",
    );
    expect(reply?.text).toContain("Men JustCup");
  });

  it("URL-encodes opaque Telegram file identifiers", async () => {
    const { replyForUpdate } = await import("@/lib/studio/bot-replies");
    const reply = replyForUpdate(
      { message: { chat: { id: 5, type: "private" }, audio: { file_id: "file+id=with/chars_123", title: "Track" } } },
      "https://example.test/",
    );
    const button = reply?.reply_markup && "inline_keyboard" in reply.reply_markup ? reply.reply_markup.inline_keyboard[0]?.[0] : undefined;
    expect(button && "web_app" in button ? button.web_app.url : "").toContain("tgfile=file%2Bid%3Dwith%2Fchars_123");
  });
});



describe("saved studio project library", () => {
  it("recognizes saved video source filenames", async () => {
    const { isSavedSourceVideo } = await import("@/lib/studio/saved-projects");
    expect(isSavedSourceVideo("clip.mp4")).toBe(true);
    expect(isSavedSourceVideo("clip.MOV")).toBe(true);
    expect(isSavedSourceVideo("song.mp3")).toBe(false);
  });

  it("creates one random library token per browser storage and reuses it", () => {
    const values = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    };

    const token = getStudioLibraryToken(storage);

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(values.get(STUDIO_LIBRARY_TOKEN_KEY)).toBe(token);
    expect(getStudioLibraryToken(storage)).toBe(token);
  });

  it("accepts valid saved settings and optional image or video backgrounds", () => {
    const base = {
      ownerToken: "a".repeat(64),
      id: crypto.randomUUID(),
      title: "Saved song",
      sourceFileName: "song.mp3",
      audioPath: `projects/${"b".repeat(64)}/${crypto.randomUUID()}/audio-${crypto.randomUUID()}`,
      lines: buildCodeLines([{ text: "hello", start: 0, end: 0.3 }]),
      settings: {
        quality: "1080p",
        layout: DEFAULT_EXPORT_LAYOUT,
        theme: "neon-red",
        lyricStyle: DEFAULT_LYRIC_STYLE,
        videoCards: DEFAULT_VIDEO_CARDS,
        videoTransition: DEFAULT_VIDEO_CARD_TRANSITION,
        audioFadeInDuration: DEFAULT_AUDIO_FADE_DURATION,
        audioFadeOutDuration: DEFAULT_AUDIO_FADE_DURATION,
      },
    };

    expect(savedProjectSettingsSchema.safeParse(base.settings).success).toBe(true);
    expect(saveStudioProjectSchema.safeParse({ ...base, background: null }).success).toBe(true);
    for (const kind of ["image", "video"] as const) {
      expect(
        saveStudioProjectSchema.safeParse({
          ...base,
          background: {
            kind,
            path: `projects/${"b".repeat(64)}/${base.id}/background-${crypto.randomUUID()}`,
            fileName: kind === "image" ? "cover.jpg" : "loop.mp4",
          },
        }).success,
      ).toBe(true);
    }
  });

  it("accepts standalone text-video records and requires an MP4 within the library size limit", () => {
    const id = crypto.randomUUID();
    const base = {
      ownerToken: "a".repeat(64),
      id,
      title: "Caption video",
      path: `projects/${"b".repeat(64)}/${id}/render-${crypto.randomUUID()}`,
      fileName: "caption.mp4",
      size: 1024,
    };

    expect(saveTextVideoInputSchema.safeParse(base).success).toBe(true);
    expect(saveTextVideoInputSchema.safeParse({ ...base, fileName: "caption.webm" }).success).toBe(false);
    expect(
      saveTextVideoInputSchema.safeParse({ ...base, size: MAX_SAVED_RENDER_VIDEO_BYTES + 1 }).success,
    ).toBe(false);
  });

  it("rejects invalid asset-kind combinations and malformed owner tokens", () => {
    const common = {
      ownerToken: "a".repeat(64),
      id: crypto.randomUUID(),
      fileName: "cover.jpg",
      contentType: "image/jpeg",
      size: 1024,
    };

    expect(
      createProjectAssetInputSchema.safeParse({ ...common, asset: "background", kind: "image" }).success,
    ).toBe(true);
    expect(
      createProjectAssetInputSchema.safeParse({
        ...common,
        contentType: "video/mp4",
        asset: "background",
        kind: "video",
      }).success,
    ).toBe(true);
    expect(
      createProjectAssetInputSchema.safeParse({ ...common, asset: "background", kind: "audio" }).success,
    ).toBe(false);
    expect(
      createProjectAssetInputSchema.safeParse({
        ...common,
        fileName: "render.mp4",
        contentType: "video/mp4",
        asset: "render",
        kind: "video",
      }).success,
    ).toBe(true);
    expect(
      createProjectAssetInputSchema.safeParse({
        ...common,
        fileName: "render.mp4",
        contentType: "video/mp4",
        size: MAX_SAVED_RENDER_VIDEO_BYTES + 1,
        asset: "render",
        kind: "video",
      }).success,
    ).toBe(false);
    expect(
      createProjectAssetInputSchema.safeParse({
        ...common,
        fileName: "render.mp4",
        contentType: "video/webm",
        asset: "render",
        kind: "video",
      }).success,
    ).toBe(false);
    expect(
      createProjectAssetInputSchema.safeParse({
        ...common,
        contentType: "video/mp4",
        asset: "render",
        kind: "video",
      }).success,
    ).toBe(false);
    expect(
      createProjectAssetInputSchema.safeParse({ ...common, ownerToken: "not-a-token", asset: "audio", kind: "audio" }).success,
    ).toBe(false);
  });
});

describe("editable caption style catalog", () => {
  it("includes every imported Captioncat, Remotion Captioneer and Tscaps style", async () => {
    const { CAPTION_STYLE_COUNTS, CAPTION_STYLE_PRESETS, getCaptionStylePreset } = await import(
      "@/lib/studio/caption-style-catalog"
    );
    const ids = CAPTION_STYLE_PRESETS.map((preset) => preset.id);

    expect(CAPTION_STYLE_COUNTS).toEqual({
      captioncat: 36,
      "remotion-captioneer": 37,
      tscaps: 56,
    });
    expect(CAPTION_STYLE_PRESETS).toHaveLength(129);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getCaptionStylePreset("captioncat:preset:apple-music")?.name).toBe("Apple Music");
    expect(getCaptionStylePreset("remotion-captioneer:animation:word-highlight")).toBeDefined();
    expect(getCaptionStylePreset("tscaps:template:ziggy")?.name).toBe("Ziggy");
  });
});


describe("remembered export settings", () => {
  function memoryStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
      read: (key: string) => values.get(key) ?? null,
      size: () => values.size,
    };
  }

  it("round-trips export choices in browser storage", () => {
    const storage = memoryStorage();
    const settings = {
      ...DEFAULT_EXPORT_SETTINGS,
      quality: "2k" as const,
      layout: "landscape" as const,
      theme: "synthwave" as const,
      lyricStyle: { ...DEFAULT_EXPORT_SETTINGS.lyricStyle, size: 120, color: "#ff0000" },
      videoCards: {
        opening: { enabled: true, text: "Intro", background: "photo" as const, duration: 2 },
        closing: { enabled: false, text: "", background: "theme" as const, duration: 3 },
      },
      videoTransition: "fade" as const,
      audioFadeInDuration: 2,
      audioFadeOutDuration: 1.5,
    };

    writeExportSettings(storage, settings);
    const restored = readExportSettings(storage);

    expect(restored).toEqual(settings);
    expect(storage.read(EXPORT_SETTINGS_STORAGE_KEY)).not.toContain("audioBase64");
  });

  it("falls back to defaults for missing, malformed or invalid storage", () => {
    expect(readExportSettings(memoryStorage())).toEqual(DEFAULT_EXPORT_SETTINGS);

    const malformed = memoryStorage({ [EXPORT_SETTINGS_STORAGE_KEY]: "{not json" });
    expect(readExportSettings(malformed)).toEqual(DEFAULT_EXPORT_SETTINGS);

    const invalid = memoryStorage({
      [EXPORT_SETTINGS_STORAGE_KEY]: JSON.stringify({ ...DEFAULT_EXPORT_SETTINGS, quality: "8k" }),
    });
    expect(readExportSettings(invalid)).toEqual(DEFAULT_EXPORT_SETTINGS);
  });

  it("clears the saved choices when defaults are restored", () => {
    const storage = memoryStorage();
    writeExportSettings(storage, { ...DEFAULT_EXPORT_SETTINGS, quality: "720p" });
    clearExportSettings(storage);

    expect(storage.read(EXPORT_SETTINGS_STORAGE_KEY)).toBe(null);
    expect(readExportSettings(storage)).toEqual(DEFAULT_EXPORT_SETTINGS);
  });
});

describe("lyric SRT export", () => {
  const lines = buildCodeLines([
    { text: "Salom", start: 1, end: 1.4 },
    { text: "dunyo", start: 3, end: 3.4 },
  ]);

  it("uses edited lyric text and timings", () => {
    const srt = buildLyricSrt(lines, { audioDuration: 6 });

    expect(srt).toContain("00:00:01,000 --> 00:00:03,000");
    expect(srt).toContain("// salom.");
    expect(srt).toContain("dunyo();");
    expect(srt).toContain("00:00:03,000 --> 00:00:06,000");
    expect(srt.endsWith("\n")).toBe(true);
  });

  it("shifts every cue by the opening card duration", () => {
    const srt = buildLyricSrt(lines, { openingOffset: 2, audioDuration: 6 });

    expect(srt.startsWith("1\n00:00:03,000 --> 00:00:05,000")).toBe(true);
    expect(srt).toContain("00:00:05,000 --> 00:00:08,000");
  });

  it("returns an empty string when there is nothing to export", () => {
    expect(buildLyricSrt([], { audioDuration: 4 })).toBe("");
  });
});

describe("lyric timing history", () => {
  const first = buildCodeLines([{ text: "bir", start: 0, end: 0.4 }]);
  const second = buildCodeLines([{ text: "bir", start: 1, end: 1.4 }]);

  it("undoes and redoes start-time adjustments", () => {
    const history = pushTimingHistory(createTimingHistory(), first);

    expect(canUndoTiming(history)).toBe(true);
    expect(canRedoTiming(history)).toBe(false);

    const undone = undoLyricTiming(history, second);
    expect(undone?.lines).toBe(first);
    expect(canRedoTiming(undone!.history)).toBe(true);

    const redone = redoLyricTiming(undone!.history, undone!.lines);
    expect(redone?.lines).toBe(second);
    expect(canUndoTiming(redone!.history)).toBe(true);
  });

  it("clears the redo branch after a new edit", () => {
    const undone = undoLyricTiming(pushTimingHistory(createTimingHistory(), first), second)!;
    const edited = pushTimingHistory(undone.history, undone.lines);

    expect(canRedoTiming(edited)).toBe(false);
    expect(edited.past).toHaveLength(1);
  });

  it("does nothing when there is no history", () => {
    expect(undoLyricTiming(createTimingHistory(), first)).toBe(null);
    expect(redoLyricTiming(createTimingHistory(), first)).toBe(null);
  });
});
