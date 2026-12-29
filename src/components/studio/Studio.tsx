import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  ChevronDown,
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Redo2,
  RefreshCw,
  Search,
  RotateCcw,
  Send,
  Trash2,
  TriangleAlert,
  Undo2,
  UploadCloud,
} from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cleanupSavedStudioProjectAssets,
  createMediaUpload,
  createSavedProjectAssetUploadPath,
  deleteSavedStudioProject,
  deleteSavedStudioTextVideo,
  deleteTempMedia,
  getSavedStudioProjectVideoPreview,
  getSavedStudioTextVideoPreview,
  getSavedStudioProjects,
  loadSavedStudioProject,
  saveRenderedStudioProject,
  saveStudioProject,
  sendSavedStudioProjectVideo,
  sendToTelegram,
  transcribeAudio,
} from "@/lib/studio.functions";
import {
  buildCodeLines,
  replaceCodeLineText,
  shiftCodeLineStart,
  visibleChars,
  type CodeLine,
} from "@/lib/studio/code-lines";
import { canCreateVideo, type StudioStatus } from "@/lib/studio/limits";
import {
  AUDIO_FADE_DURATION_MAX,
  getSongFadeGain,
} from "@/lib/studio/audio-fades";
import {
  EXPORT_LAYOUTS,
  getLayoutDimensions,
  type ExportLayoutId,
} from "@/lib/studio/layouts";
import { QUALITY_PRESETS, getQuality, type QualityId } from "@/lib/studio/quality";
import {
  getRenderVideoBitrate,
  MAX_SAVED_RENDER_VIDEO_BYTES,
} from "@/lib/studio/render-limits";
import type { TranscriptionLanguage } from "@/lib/studio/transcription";
import { studioStatusQuery } from "@/lib/studio/status-query";
import { TELEGRAM_MAX_BYTES, telegramInitData } from "@/lib/studio/telegram";
import {
  areLyricStylesEqual,
  DEFAULT_LYRIC_STYLE,
  getLyricFontFamily,
  getLyricPreviewEffect,
  getLyricTextAlignment,
  getThemeRoleColors,
  LYRIC_ALIGNMENT_OPTIONS,
  LYRIC_FONTS,
  LYRIC_READABILITY_OPTIONS,
  LYRIC_SIZE_MAX,
  LYRIC_SIZE_MIN,
  type LyricStyle,
} from "@/lib/studio/lyric-style";
import {
  areVideoCardsEqual,
  copyVideoCards,
  getVideoSequenceDuration,
  getVideoSequenceFadeOpacity,
  getVideoSequencePosition,
  VIDEO_CARD_DURATION_MAX,
  VIDEO_CARD_DURATION_MIN,
  type VideoCardBackground,
  type VideoCardId,
  type VideoCards,
  type VideoCardTransition,
} from "@/lib/studio/video-cards";
import {
  getStudioLibraryToken,
  isSavedSourceVideo,
  type SavedProjectSettings,
  type SavedProjectSummary,
} from "@/lib/studio/saved-projects";
import {
  readVideoCardPresets,
  writeVideoCardPresets,
  type VideoCardPreset,
} from "@/lib/studio/video-card-presets";
import {
  clearExportSettings,
  defaultExportSettings,
  readExportSettings,
  writeExportSettings,
  type RememberedExportSettings,
} from "@/lib/studio/export-settings";
import { buildLyricSrt } from "@/lib/studio/lyric-srt";
import {
  canRedoTiming,
  canUndoTiming,
  createTimingHistory,
  pushTimingHistory,
  redoLyricTiming,
  undoLyricTiming,
  type TimingHistory,
} from "@/lib/studio/timing-history";
import { getTheme, VIDEO_THEMES, type ThemeId } from "@/lib/studio/themes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { cn } from "@/lib/utils";
import { JustEditStudio } from "@/components/justedit/JustEditStudio";
import { TextStudio } from "./TextStudio";

type Step = "decode" | "subtitles" | "render";
type Phase =
  | { kind: "idle" }
  | { kind: "ready" }
  | { kind: "working"; step: Step; progress: number }
  | { kind: "done" }
  | { kind: "error"; step: Step; message: string; detail: string | null };
type Project = {
  title: string;
  audio: AudioBuffer;
  lines: CodeLine[];
  automaticStarts: number[];
  sourceFile: File;
  savedId?: string;
  savedAudioPath?: string;
};
type Result = {
  url: string;
  blob: Blob;
  title: string;
  fileName: string;
  quality: QualityId;
  theme: ThemeId;
  layout: ExportLayoutId;
  lyricStyle: LyricStyle;
  videoCards: VideoCards;
  videoTransition: VideoCardTransition;
  audioFadeInDuration: number;
  audioFadeOutDuration: number;
  lineStarts: number[];
  lineTexts: string[];
  sizeMb: string;
  sourceFile: File;
  sourceFileName: string;
  backgroundKey: string | null;
};
type BotState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string; detail: string | null };
type BackgroundSelection =
  | {
      kind: "image";
      image: HTMLImageElement;
      file: File;
      url: string;
      fileName: string;
      key: string;
      savedPath?: string;
    }
  | {
      kind: "video";
      file: File;
      url: string;
      fileName: string;
      key: string;
      savedPath?: string;
    };
type FlowStage = "upload" | "style" | "result";

/** Cap the preview box height so a vertical frame does not push the controls off-screen. */
function previewFrame(layout: (typeof EXPORT_LAYOUTS)[number]): { maxWidth: string } {
  const maxHeight = 380;
  if (layout.id === "landscape") return { maxWidth: "100%" };
  return {
    maxWidth: `${Math.round((maxHeight * layout.aspectWidth) / layout.aspectHeight)}px`,
  };
}

type ExtraSection = {
  id: string;
  label: string;
  summary: string;
  ready?: boolean;
  render: () => ReactNode;
};

const FLOW_STAGES: { id: FlowStage; label: string }[] = [
  { id: "upload", label: "Yuklash" },
  { id: "style", label: "Uslub" },
  { id: "result", label: "Natija" },
];

/** Short description of the current lyric style for the collapsed settings row. */
function lyricStyleSummary(style: LyricStyle): string {
  const parts: string[] = [];
  if (style.font !== DEFAULT_LYRIC_STYLE.font) {
    parts.push(LYRIC_FONTS.find((font) => font.id === style.font)?.label ?? style.font);
  }
  if (style.size !== DEFAULT_LYRIC_STYLE.size) parts.push(`${style.size}%`);
  const alignment = LYRIC_ALIGNMENT_OPTIONS.find((option) => option.id === style.alignment);
  if (style.alignment !== DEFAULT_LYRIC_STYLE.alignment && alignment) parts.push(alignment.label);
  const readability = LYRIC_READABILITY_OPTIONS.find((option) => option.id === style.readability);
  if (style.readability !== DEFAULT_LYRIC_STYLE.readability && readability) parts.push(readability.label);
  if (style.color !== null) parts.push("Maxsus rang");
  return parts.length > 0 ? parts.join(" · ") : "Tema uslubi";
}

const MAX_BACKGROUND_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_BACKGROUND_VIDEO_BYTES = 49 * 1024 * 1024;
const MULTIPART_UPLOAD_THRESHOLD_BYTES = 16 * 1024 * 1024;

const STEPS: { id: Step; label: string }[] = [
  { id: "decode", label: "Ovoz o‘qilmoqda" },
  { id: "subtitles", label: "Whisper so‘zlarni yozmoqda" },
  { id: "render", label: "Video chizilmoqda" },
];

const VIDEO_CARD_CONTROLS: { id: VideoCardId; label: string }[] = [
  { id: "opening", label: "Kirish kartasi" },
  { id: "closing", label: "Yakun kartasi" },
];

function fileContentType(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  const types: Record<string, string> = {
    aac: "audio/aac",
    flac: "audio/flac",
    m4a: "audio/mp4",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    mov: "video/quicktime",
    ogg: "audio/ogg",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webm: "video/webm",
    wav: "audio/wav",
    webp: "image/webp",
  };
  return types[extension ?? ""] ?? "application/octet-stream";
}

function backgroundKindForFile(file: File): "image" | "video" | null {
  const type = fileContentType(file);
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  return null;
}

function titleOf(file: File): string {
  return (
    file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[\\/]/g, " ")
      .replace(/\p{Cc}/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40) || "song"
  );
}

function safeDownloadName(name: string): string {
  const cleaned = name
    .replace(/[/\\<>:"|?*]/g, "-")
    .replace(/\p{Cc}/gu, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return cleaned || "justcup-audio";
}

/** Reads the remembered export choices, falling back to defaults during SSR or blocked storage. */
function loadRememberedExportSettings(): RememberedExportSettings {
  if (typeof window === "undefined") return defaultExportSettings();
  try {
    return readExportSettings(window.localStorage);
  } catch {
    return defaultExportSettings();
  }
}

function downloadTextFile(content: string, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function formatTime(seconds: number): string {
  const centiseconds = Math.floor(Math.max(0, seconds) * 100);
  const minutes = Math.floor(centiseconds / 6000);
  const remaining = centiseconds - minutes * 6000;
  const wholeSeconds = Math.floor(remaining / 100);
  const fraction = remaining % 100;
  const clock = `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}`;
  return `${clock}.${String(fraction).padStart(2, "0")}`;
}

function lineText(line: CodeLine): string {
  return line.pieces.map((piece) => piece.chars.join("")).join("");
}

type StudioMode = "song" | "text" | "edit";

export function Studio({ status }: { status: StudioStatus }) {
  const [mode, setMode] = useState<StudioMode>("song");
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Video yaratish usuli" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/45 p-1">
        {([
          { id: "song", label: "Qo‘shiqdan video" },
          { id: "text", label: "Subtitrli Video" },
          { id: "edit", label: "Video tahrirlash" },
        ] as const).map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={mode === option.id}
            onClick={() => setMode(option.id)}
            className={cn(
              "rounded-lg px-2 py-2.5 text-xs font-semibold transition sm:px-3 sm:text-sm",
              mode === option.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div hidden={mode !== "song"}>
        <SongStudio status={status} />
      </div>
      <div hidden={mode !== "text"}>
        <TextStudio />
      </div>
      <div hidden={mode !== "edit"}>
        <JustEditStudio status={status} />
      </div>
    </div>
  );
}

function SongStudio({ status }: { status: StudioStatus }) {
  const queryClient = useQueryClient();
  const createUploadFn = useServerFn(createMediaUpload);
  const requestSavedAssetPathFn = useServerFn(createSavedProjectAssetUploadPath);
  const deleteSavedProjectFn = useServerFn(deleteSavedStudioProject);
  const deleteSavedTextVideoFn = useServerFn(deleteSavedStudioTextVideo);
  const getSavedProjectsFn = useServerFn(getSavedStudioProjects);
  const loadSavedProjectFn = useServerFn(loadSavedStudioProject);
  const getSavedVideoPreviewFn = useServerFn(getSavedStudioProjectVideoPreview);
  const getSavedTextVideoPreviewFn = useServerFn(getSavedStudioTextVideoPreview);
  const saveSavedProjectFn = useServerFn(saveStudioProject);
  const saveSavedProjectRenderFn = useServerFn(saveRenderedStudioProject);
  const sendSavedProjectVideoFn = useServerFn(sendSavedStudioProjectVideo);
  const deleteTempMediaFn = useServerFn(deleteTempMedia);
  const transcribeFn = useServerFn(transcribeAudio);
  const [transcriptionLanguage, setTranscriptionLanguage] = useState<TranscriptionLanguage>("auto");
  const transcribe = useMutation({
    mutationFn: (data: { path: string; language: TranscriptionLanguage }) => transcribeFn({ data }),
  });
  const [initialSettings] = useState<RememberedExportSettings>(() => loadRememberedExportSettings());
  const [quality, setQuality] = useState<QualityId>(initialSettings.quality);
  const [layout, setLayout] = useState<ExportLayoutId>(initialSettings.layout);
  const [audioFadeInDuration, setAudioFadeInDuration] = useState(initialSettings.audioFadeInDuration);
  const [audioFadeOutDuration, setAudioFadeOutDuration] = useState(initialSettings.audioFadeOutDuration);
  const [theme, setTheme] = useState<ThemeId>(initialSettings.theme);
  const [lyricStyle, setLyricStyle] = useState<LyricStyle>(initialSettings.lyricStyle);
  const [videoCards, setVideoCards] = useState<VideoCards>(initialSettings.videoCards);
  const [videoTransition, setVideoTransition] = useState<VideoCardTransition>(
    initialSettings.videoTransition,
  );
  const [videoCardPresets, setVideoCardPresets] = useState<VideoCardPreset[]>([]);
  const [videoCardPresetName, setVideoCardPresetName] = useState("");
  const [selectedVideoCardPresetId, setSelectedVideoCardPresetId] = useState("");
  const [videoCardPresetMessage, setVideoCardPresetMessage] = useState<string | null>(null);
  const [sequencePreviewTime, setSequencePreviewTime] = useState(0);
  const [sequencePreviewPlaying, setSequencePreviewPlaying] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [fileName, setFileName] = useState<string | null>(null);
  const [lines, setLines] = useState<CodeLine[]>([]);
  const [lineTextDrafts, setLineTextDrafts] = useState<Record<number, string>>({});
  const [previewTime, setPreviewTime] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [stage, setStage] = useState<FlowStage>("upload");
  const [openSection, setOpenSection] = useState<string | null>(null);
  const project = useRef<Project | null>(null);
  const flowTop = useRef<HTMLDivElement>(null);
  const resultUrl = useRef<string | null>(null);
  const sourceUrl = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioPreviewContextRef = useRef<AudioContext | null>(null);
  const audioPreviewSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const audioPreviewGainRef = useRef<GainNode | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const backgroundVideoRef = useRef<HTMLVideoElement>(null);
  const backgroundUrlRef = useRef<string | null>(null);
  const sequencePreviewTimeRef = useRef(0);
  const [timingHistory, setTimingHistory] = useState<TimingHistory>(() => createTimingHistory());
  const [background, setBackground] = useState<BackgroundSelection | null>(null);
  const [backgroundLoading, setBackgroundLoading] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const [libraryToken, setLibraryToken] = useState<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectSummary[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [librarySaving, setLibrarySaving] = useState(false);
  const [loadingSavedProjectId, setLoadingSavedProjectId] = useState<string | null>(null);
  const [loadingSavedVideoId, setLoadingSavedVideoId] = useState<string | null>(null);
  const [savedVideoPreview, setSavedVideoPreview] = useState<{
    id: string;
    title: string;
    fileName: string;
    url: string;
  } | null>(null);
  const [savingRenderedVideo, setSavingRenderedVideo] = useState(false);
  const [renderLibraryMessage, setRenderLibraryMessage] = useState<string | null>(null);
  const [sendingSavedProjectVideoId, setSendingSavedProjectVideoId] = useState<string | null>(null);
  const [deletingSavedProjectId, setDeletingSavedProjectId] = useState<string | null>(null);
  const [libraryName, setLibraryName] = useState("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null);
  const [initData, setInitData] = useState<string | null>(null);
  const [bot, setBot] = useState<BotState>({ kind: "idle" });
  const sendFn = useServerFn(sendToTelegram);
  const send = useMutation({
    mutationFn: (data: {
      path: string;
      initData: string;
      title: string;
      width: number;
      height: number;
    }) => sendFn({ data }),
  });
  const ready = true;
  useEffect(() => {
    setInitData(telegramInitData());
    if (new URLSearchParams(window.location.search).get("library") === "send") {
      setLibraryOpen(true);
    }
  }, []);

  useEffect(() => {
    try {
      setVideoCardPresets(readVideoCardPresets(window.localStorage));
    } catch {
      setVideoCardPresetMessage("Saqlangan presetlarni brauzer xotirasidan o‘qib bo‘lmadi.");
    }
  }, []);

  // Persist export choices; uploaded media and Telegram credentials are never stored here.
  useEffect(() => {
    try {
      writeExportSettings(window.localStorage, {
        quality,
        layout,
        theme,
        lyricStyle,
        videoCards,
        videoTransition,
        audioFadeInDuration,
        audioFadeOutDuration,
      });
    } catch {
      // Private browsing can block storage; the current session still keeps the choices.
    }
  }, [
    audioFadeInDuration,
    audioFadeOutDuration,
    layout,
    lyricStyle,
    quality,
    theme,
    videoCards,
    videoTransition,
  ]);

  useEffect(() => {
    try {
      const token = getStudioLibraryToken(window.localStorage);
      setLibraryToken(token);
      setLibraryLoading(true);
      void getSavedProjectsFn({ data: { ownerToken: token } })
        .then(setSavedProjects)
        .catch((error: unknown) => {
          setLibraryError(error instanceof Error ? error.message : "Loyihalarni yuklab bo‘lmadi.");
        })
        .finally(() => setLibraryLoading(false));
    } catch {
      setLibraryError("Loyiha kutubxonasi uchun brauzer xotirasidan foydalanib bo‘lmadi.");
    }
  }, [getSavedProjectsFn]);

  async function uploadTemporaryMedia(
    file: File,
    kind: "audio" | "video",
    launchData?: string,
  ): Promise<string> {
    const contentType = file.type || (kind === "audio" ? "audio/wav" : "video/mp4");
    const ticket = await createUploadFn({
      data: {
        kind,
        fileName: file.name,
        contentType,
        size: file.size,
        ...(launchData ? { initData: launchData } : {}),
      },
    });
    const response = await fetch(ticket.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: file,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(
        `Faylni vaqtinchalik saqlashda xatolik: ${detail || `HTTP ${response.status}`}`,
      );
    }
    return ticket.path;
  }

  async function uploadSavedProjectAsset(
    ownerToken: string,
    projectId: string,
    file: File,
    asset: "audio" | "background" | "render",
    kind: "audio" | "image" | "video",
    createdPaths: string[],
  ): Promise<string> {
    const contentType = fileContentType(file);
    const ticket = await requestSavedAssetPathFn({
      data: {
        ownerToken,
        id: projectId,
        asset,
        kind,
        fileName: file.name.slice(0, 160),
        contentType,
        size: file.size,
      },
    });
    createdPaths.push(ticket.path);
    const { uploadPresigned } = await import("@vercel/blob/client");
    try {
      await uploadPresigned(ticket.path, file, {
        access: "private",
        contentType,
        multipart: file.size >= MULTIPART_UPLOAD_THRESHOLD_BYTES,
        handleUploadUrl: "/api/studio/project-asset-upload",
        clientPayload: JSON.stringify({
          ownerToken,
          id: projectId,
          asset,
          kind,
          fileName: file.name.slice(0, 160),
          contentType,
          size: file.size,
        }),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Yuklashda noma’lum xatolik.";
      throw new Error(`Loyiha faylini saqlab bo‘lmadi: ${detail}`);
    }
    return ticket.path;
  }

  async function saveRenderedProjectToLibrary(
    ownerToken: string,
    projectId: string,
    blob: Blob,
    fileName: string,
  ): Promise<void> {
    if (blob.size > MAX_SAVED_RENDER_VIDEO_BYTES) {
      throw new Error("Yaratilgan MP4 300 MB dan kichik bo‘lishi kerak.");
    }
    const file = new File([blob], safeDownloadName(fileName), { type: "video/mp4" });
    const createdPaths: string[] = [];
    try {
      const path = await uploadSavedProjectAsset(
        ownerToken,
        projectId,
        file,
        "render",
        "video",
        createdPaths,
      );
      await saveSavedProjectRenderFn({
        data: { ownerToken, id: projectId, path, fileName: file.name, size: file.size },
      });
    } catch (error) {
      if (createdPaths.length > 0) {
        await cleanupSavedStudioProjectAssets({
          data: { ownerToken, id: projectId, paths: createdPaths },
        }).catch(() => undefined);
      }
      throw error;
    }
  }

  async function refreshSavedProjects(ownerToken: string | null = libraryToken): Promise<void> {
    if (!ownerToken) return;
    setLibraryLoading(true);
    try {
      setSavedProjects(await getSavedProjectsFn({ data: { ownerToken } }));
      setLibraryError(null);
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Loyihalarni yuklab bo‘lmadi.");
    } finally {
      setLibraryLoading(false);
    }
  }

  async function saveProjectSnapshotToLibrary(
    ownerToken: string,
    current: Project,
    requestedTitle: string,
  ): Promise<{ id: string; title: string }> {
    const id = current.savedId ?? crypto.randomUUID();
    const title = requestedTitle.trim() || current.title;
    const createdPaths: string[] = [];

    try {
      const sourceKind = fileContentType(current.sourceFile).startsWith("video/") ? "video" : "audio";
      const audioUpload = current.savedAudioPath
        ? Promise.resolve(current.savedAudioPath)
        : uploadSavedProjectAsset(ownerToken, id, current.sourceFile, "audio", sourceKind, createdPaths);
      const backgroundUpload = background
        ? background.savedPath
          ? Promise.resolve(background.savedPath)
          : uploadSavedProjectAsset(
              ownerToken,
              id,
              background.file,
              "background",
              background.kind,
              createdPaths,
            )
        : Promise.resolve(null);
      const [audioResult, backgroundResult] = await Promise.allSettled([audioUpload, backgroundUpload]);
      if (audioResult.status === "rejected") throw audioResult.reason;
      if (backgroundResult.status === "rejected") throw backgroundResult.reason;

      const settings: SavedProjectSettings = {
        quality,
        layout,
        theme,
        lyricStyle: { ...lyricStyle },
        videoCards: copyVideoCards(videoCards),
        videoTransition,
        audioFadeInDuration,
        audioFadeOutDuration,
      };
      await saveSavedProjectFn({
        data: {
          ownerToken,
          id,
          title,
          sourceFileName: current.sourceFile.name.slice(0, 160),
          audioPath: audioResult.value,
          background:
            background && backgroundResult.value
              ? {
                  kind: background.kind,
                  path: backgroundResult.value,
                  fileName: background.fileName.slice(0, 160),
                }
              : null,
          lines: current.lines,
          settings,
        },
      });
      createdPaths.length = 0;

      current.savedId = id;
      current.savedAudioPath = audioResult.value;
      if (background && backgroundResult.value && !background.savedPath) {
        const savedPath = backgroundResult.value;
        setBackground((selected) =>
          selected?.key === background.key ? { ...selected, savedPath } : selected,
        );
      }
      setLibraryName(title);
      return { id, title };
    } catch (error) {
      if (createdPaths.length > 0) {
        await cleanupSavedStudioProjectAssets({
          data: { ownerToken, id, paths: createdPaths },
        }).catch(() => undefined);
      }
      throw error;
    }
  }

  async function saveProjectToLibrary(): Promise<void> {
    const current = project.current;
    const ownerToken = libraryToken;
    if (!current || !ownerToken || librarySaving) return;

    const title = libraryName.trim() || current.title;
    setLibrarySaving(true);
    setLibraryError(null);
    setLibraryNotice(null);

    try {
      const saved = await saveProjectSnapshotToLibrary(ownerToken, current, title);
      setRenderLibraryMessage(null);
      if (result && !resultNeedsRender) {
        setSavingRenderedVideo(true);
        try {
          await saveRenderedProjectToLibrary(ownerToken, saved.id, result.blob, result.fileName);
          setRenderLibraryMessage("MP4 loyiha bilan saqlandi.");
          setLibraryNotice(`“${saved.title}” va tayyor MP4 kutubxonaga saqlandi.`);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Yaratilgan MP4 saqlanmadi.";
          setRenderLibraryMessage(message);
          setLibraryError(message);
          setLibraryNotice("Loyiha saqlandi, lekin MP4 ni saqlab bo‘lmadi.");
        } finally {
          setSavingRenderedVideo(false);
        }
      } else {
        setLibraryNotice(
          result
            ? `“${saved.title}” saqlandi. MP4 ni yangilash uchun videoni qayta yarating.`
            : `“${saved.title}” saqlandi. MP4 yaratgach, uni shu yerda saqlashingiz mumkin.`,
        );
      }
      await refreshSavedProjects(ownerToken);
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Loyihani saqlab bo‘lmadi.");
    } finally {
      setLibrarySaving(false);
    }
  }

  async function openSavedProject(id: string): Promise<void> {
    const ownerToken = libraryToken;
    if (!ownerToken || busy || librarySaving) return;
    setLoadingSavedProjectId(id);
    setLibraryError(null);
    setLibraryNotice(null);

    try {
      const saved = await loadSavedProjectFn({ data: { ownerToken, id } });
      const [audioResponse, backgroundResponse] = await Promise.all([
        fetch(saved.audioUrl),
        saved.background ? fetch(saved.background.url) : Promise.resolve(null),
      ]);
      if (!audioResponse.ok) throw new Error("Saqlangan audio faylni yuklab bo‘lmadi.");
      if (saved.background && !backgroundResponse?.ok) {
        throw new Error("Saqlangan fon faylini yuklab bo‘lmadi.");
      }
      const [audioBlob, backgroundBlob] = await Promise.all([
        audioResponse.blob(),
        backgroundResponse ? backgroundResponse.blob() : Promise.resolve(null),
      ]);
      const sourceFile = new File([audioBlob], saved.sourceFileName ?? "audio", { type: audioBlob.type });
      const { decodeAudio } = await import("@/lib/studio/audio");
      const audio = await decodeAudio(sourceFile);

      if (saved.background && backgroundBlob) {
        const backgroundFile = new File([backgroundBlob], saved.background.fileName, {
          type: backgroundBlob.type,
        });
        if (!(await chooseBackground(backgroundFile, saved.background.path))) {
          throw new Error("Saqlangan fon faylini ochib bo‘lmadi.");
        }
      } else {
        removeBackground();
      }

      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
      if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
      resultUrl.current = null;
      sourceUrl.current = URL.createObjectURL(sourceFile);
      const loadedLines = saved.lines;
      project.current = {
        title: saved.title,
        audio,
        lines: loadedLines,
        automaticStarts: loadedLines.map((line) => line.start),
        sourceFile,
        savedId: saved.id,
        savedAudioPath: saved.audioPath,
      };
      setFileName(saved.sourceFileName);
      setLibraryName(saved.title);
      setLines(loadedLines);
      setTimingHistory(createTimingHistory());
      setLineTextDrafts({});
      setQuality(saved.settings.quality);
      setLayout(saved.settings.layout);
      setTheme(saved.settings.theme);
      setLyricStyle({ ...saved.settings.lyricStyle });
      setVideoCards(copyVideoCards(saved.settings.videoCards));
      setVideoTransition(saved.settings.videoTransition);
      setAudioFadeInDuration(saved.settings.audioFadeInDuration);
      setAudioFadeOutDuration(saved.settings.audioFadeOutDuration);
      setResult(null);
      setPhase({ kind: "ready" });
      setStage("style");
      setOpenSection(null);
      setPreviewTime(0);
      setSequencePreviewTime(0);
      sequencePreviewTimeRef.current = 0;
      setSequencePreviewPlaying(false);
      setLibraryNotice(null);
      setSavedVideoPreview(null);
      setLibraryOpen(false);
      requestAnimationFrame(() => flowTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Loyihani ochib bo‘lmadi.");
    } finally {
      setLoadingSavedProjectId(null);
    }
  }

  async function previewSavedVideo(id: string): Promise<void> {
    if (savedVideoPreview?.id === id) {
      setSavedVideoPreview(null);
      return;
    }
    const ownerToken = libraryToken;
    if (!ownerToken || loadingSavedVideoId) return;
    setLoadingSavedVideoId(id);
    setLibraryError(null);
    setSavedVideoPreview(null);

    try {
      const saved = savedProjects.find((project) => project.id === id);
      if (!saved) throw new Error("Loyiha kutubxonada topilmadi.");
      const preview =
        saved.kind === "text"
          ? await getSavedTextVideoPreviewFn({ data: { ownerToken, id } })
          : await getSavedVideoPreviewFn({ data: { ownerToken, id } });
      setSavedVideoPreview({ ...preview, id });
      requestAnimationFrame(() =>
        document.getElementById(`saved-video-preview-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
      );
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Videoni ochib bo‘lmadi.");
    } finally {
      setLoadingSavedVideoId(null);
    }
  }

  async function sendSavedVideoToTelegram(id: string, title: string): Promise<void> {
    const ownerToken = libraryToken;
    const launchData = initData;
    if (!ownerToken || !launchData || sendingSavedProjectVideoId) return;
    setSendingSavedProjectVideoId(id);
    setLibraryError(null);
    setLibraryNotice(null);

    try {
      const response = await sendSavedProjectVideoFn({ data: { ownerToken, id, initData: launchData } });
      if (response.ok) setLibraryNotice(`“${title}” videosi Telegram chatiga yuborildi.`);
      else setLibraryError(response.error);
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Saqlangan MP4 ni botga yuborib bo‘lmadi.");
    } finally {
      setSendingSavedProjectVideoId(null);
    }
  }

  async function deleteProjectFromLibrary(id: string): Promise<void> {
    const ownerToken = libraryToken;
    if (!ownerToken || deletingSavedProjectId) return;
    setDeletingSavedProjectId(id);
    setLibraryError(null);
    setLibraryNotice(null);

    try {
      const saved = savedProjects.find((project) => project.id === id);
      if (saved?.kind === "text") {
        await deleteSavedTextVideoFn({ data: { ownerToken, id } });
      } else {
        await deleteSavedProjectFn({ data: { ownerToken, id } });
      }
      setSavedProjects((current) => current.filter((project) => project.id !== id));
      if (project.current?.savedId === id) {
        delete project.current.savedId;
        delete project.current.savedAudioPath;
        setBackground((current) => {
          if (!current?.savedPath) return current;
          const { savedPath: _savedPath, ...localBackground } = current;
          return { ...localBackground, key: crypto.randomUUID() };
        });
      }
      setLibraryNotice("Loyiha o‘chirildi. Ochiq audio va sozlamalar shu qurilmada qoladi.");
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : "Loyihani o‘chirib bo‘lmadi.");
    } finally {
      setDeletingSavedProjectId(null);
    }
  }

  async function sendToBot(
    target: Pick<Result, "blob" | "title" | "quality" | "layout">,
    launchData: string,
  ) {
    if (target.blob.size > TELEGRAM_MAX_BYTES) {
      setBot({
        kind: "error",
        message: "Video Telegram uchun juda katta (50 MB gacha). 720p sifatni tanlab qayta yasang.",
        detail: `${(target.blob.size / 1048576).toFixed(1)} MB`,
      });
      return;
    }
    setBot({ kind: "sending" });
    try {
      const preset = getQuality(target.quality);
      const dimensions = getLayoutDimensions(preset, target.layout);
      const videoFile = new File([target.blob], "justcup.mp4", { type: "video/mp4" });
      const path = await uploadTemporaryMedia(videoFile, "video", launchData);
      const response = await send.mutateAsync({
        path,
        initData: launchData,
        title: target.title.slice(0, 60),
        width: dimensions.width,
        height: dimensions.height,
      });
      setBot(
        response.ok
          ? { kind: "sent" }
          : { kind: "error", message: response.error, detail: response.detail },
      );
    } catch {
      setBot({ kind: "error", message: "Botga yuborishda xatolik yuz berdi.", detail: null });
    }
  }

  useEffect(
    () => () => {
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
      if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
      if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
      if (audioPreviewContextRef.current) {
        void audioPreviewContextRef.current.close().catch(() => undefined);
      }
    },
    [],
  );

  const busy = phase.kind === "working";
  const allowed = canCreateVideo(status);
  const currentProject = project.current;
  const normalizedLibrarySearch = librarySearch.trim().toLocaleLowerCase();
  const filteredSavedProjects = normalizedLibrarySearch
    ? savedProjects.filter((saved) =>
        [saved.title, saved.sourceFileName, saved.backgroundFileName ?? ""]
          .join(" ")
          .toLocaleLowerCase()
          .includes(normalizedLibrarySearch),
      )
    : savedProjects;
  const duration = currentProject?.audio.duration ?? 0;
  const activeLineIndex = lines.reduce(
    (active, line, index) => (line.start <= previewTime ? index : active),
    0,
  );
  const previewLine = lines[activeLineIndex];
  const previewText = previewLine?.pieces
    .map((piece) => piece.chars.slice(0, visibleChars(piece, previewTime)).join(""))
    .join("") ?? "";
  const timingEdited =
    currentProject?.lines.some(
      (line, index) =>
        Math.abs(line.start - (currentProject.automaticStarts[index] ?? line.start)) > 0.001,
    ) ?? false;
  const resultNeedsRender =
    result !== null &&
    (result.quality !== quality ||
      result.theme !== theme ||
      result.layout !== layout ||
      result.backgroundKey !== (background?.key ?? null) ||
      !areLyricStylesEqual(result.lyricStyle, lyricStyle) ||
      !areVideoCardsEqual(result.videoCards, videoCards) ||
      ((videoCards.opening.enabled || videoCards.closing.enabled) &&
        result.videoTransition !== videoTransition) ||
      result.audioFadeInDuration !== audioFadeInDuration ||
      result.audioFadeOutDuration !== audioFadeOutDuration ||
      result.lineStarts.some(
        (start, index) =>
          Math.abs(start - (currentProject?.lines[index]?.start ?? start)) > 0.001,
      ) ||
      result.lineTexts.length !== (currentProject?.lines.length ?? 0) ||
      result.lineTexts.some((text, index) => {
        const currentLine = currentProject?.lines[index];
        return text !== (currentLine ? lineText(currentLine) : "");
      }));
  const previewPosition =
    duration > 0 ? Math.min(100, Math.max(0, (previewTime / duration) * 100)) : 0;
  const selectedLayout =
    EXPORT_LAYOUTS.find((preset) => preset.id === layout) ?? EXPORT_LAYOUTS[0]!;
  const previewTheme = getTheme(theme);
  const previewColors = getThemeRoleColors(previewTheme);
  const previewColor = lyricStyle.color ?? previewColors.first;
  const previewEffect = getLyricPreviewEffect(lyricStyle, previewColor, 0.62);
  const previewAlignment = getLyricTextAlignment(
    lyricStyle.alignment,
    selectedLayout.aspectWidth >= selectedLayout.aspectHeight,
  );
  const previewFont = getLyricFontFamily(lyricStyle.font);
  const previewPieces =
    previewLine?.pieces
      .map((piece) => ({
        text: piece.chars.slice(0, visibleChars(piece, previewTime)).join(""),
        color: lyricStyle.color ?? previewColors[piece.role],
      }))
      .filter((piece) => piece.text.length > 0) ?? [];
  const resultDimensions = result
    ? getLayoutDimensions(getQuality(result.quality), result.layout)
    : null;
  const sequenceDuration = getVideoSequenceDuration(duration, videoCards);
  const sequencePosition = getVideoSequencePosition(sequencePreviewTime, duration, videoCards);
  const sequenceFadeOpacity = getVideoSequenceFadeOpacity(
    sequencePreviewTime,
    duration,
    videoCards,
    videoTransition,
  );
  const sequenceCard = sequencePosition.kind === "lyrics" ? null : sequencePosition.card;
  const sequenceBackground =
    sequencePosition.kind === "lyrics" || sequenceCard?.background === "photo" ? background : null;
  const hasVideoCards = videoCards.opening.enabled || videoCards.closing.enabled;
  const sequenceLabel =
    sequencePosition.kind === "opening"
      ? "Kirish kartasi"
      : sequencePosition.kind === "closing"
        ? "Yakun kartasi"
        : "Qo‘shiq matni";
  const frame = previewFrame(selectedLayout);
  const hasProject = lines.length > 0 && currentProject !== null;
  const extraSections: ExtraSection[] = [
    {
      id: "background",
      label: "Fon rasmi yoki video",
      summary: background ? background.fileName : "Tanlanmagan",
      render: () => (
        <div className="rounded-xl border border-border p-3">
          <input
            ref={backgroundInputRef}
            type="file"
            accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            className="sr-only"
            aria-label="Video uchun orqa fon rasmi yoki video"
            disabled={busy || librarySaving || backgroundLoading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void chooseBackground(file);
            }}
          />
          <p className="truncate text-sm">
            {backgroundLoading
              ? "Fon yuklanmoqda…"
              : background
                ? background.fileName
                : "Rasm 20 MB, video 49 MB gacha · ixtiyoriy"}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || librarySaving || backgroundLoading}
              onClick={() => backgroundInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
            >
              {background?.kind === "video" ? (
                <Film className="size-3.5" aria-hidden="true" />
              ) : (
                <ImagePlus className="size-3.5" aria-hidden="true" />
              )}
              {background ? "Fon faylini almashtirish" : "Rasm yoki video tanlash"}
            </button>
            {background && (
              <button
                type="button"
                disabled={busy || librarySaving}
                onClick={removeBackground}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
              >
                <Trash2 className="size-3.5" aria-hidden="true" /> Olib tashlash
              </button>
            )}
          </div>
          {backgroundError && <p role="alert" className="mt-2 text-sm text-destructive">{backgroundError}</p>}
        </div>
      ),
    },
    {
      id: "text",
      label: "Matn ko‘rinishi",
      summary: lyricStyleSummary(lyricStyle),
      render: () => textControls(),
    },
    {
      id: "cards",
      label: "Kirish va yakun kartalari",
      summary: cardsSummary(),
      render: () => (
        <fieldset disabled={busy || sequencePreviewPlaying} className="min-w-0">
          <div className="space-y-3">
            {VIDEO_CARD_CONTROLS.map(({ id, label }) => {
              const card = videoCards[id];
              const textId = `video-card-${id}-text`;
              const backgroundId = `video-card-${id}-background`;
              return (
                <article key={id} className="rounded-xl border border-border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold">{label}</h3>
                    <button
                      type="button"
                      aria-pressed={card.enabled}
                      aria-label={`${label} ${card.enabled ? "o‘chirish" : "yoqish"}`}
                      onClick={() => updateVideoCard(id, { enabled: !card.enabled })}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                        card.enabled
                          ? "bg-primary text-primary-foreground"
                          : "border border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {card.enabled ? "Yoqilgan" : "Qo‘shish"}
                    </button>
                  </div>
                  <label htmlFor={textId} className="mt-3 block">
                    <span className="mb-1 block text-xs text-muted-foreground">Kartadagi matn</span>
                    <textarea
                      id={textId}
                      rows={2}
                      maxLength={180}
                      value={card.text}
                      placeholder={currentProject?.title ?? "Qo‘shiq nomi"}
                      onChange={(event) => updateVideoCard(id, { text: event.currentTarget.value })}
                      className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label htmlFor={backgroundId} className="min-w-0">
                      <span className="mb-1 block text-xs text-muted-foreground">Fon</span>
                      <select
                        id={backgroundId}
                        value={card.background}
                        onChange={(event) =>
                          updateVideoCard(id, {
                            background: event.currentTarget.value as VideoCardBackground,
                          })
                        }
                        className="w-full rounded-lg border border-border bg-background px-2 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="theme">Joriy tema</option>
                        <option value="photo" disabled={!background}>Tanlangan fon</option>
                      </select>
                    </label>
                    <label className="min-w-0">
                      <span className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>Davomiyligi</span>
                        <span className="font-mono text-foreground">{card.duration.toFixed(1)} s</span>
                      </span>
                      <input
                        type="range"
                        min={VIDEO_CARD_DURATION_MIN}
                        max={VIDEO_CARD_DURATION_MAX}
                        step={0.5}
                        value={card.duration}
                        aria-label={`${label} davomiyligi`}
                        onChange={(event) =>
                          updateVideoCard(id, { duration: Number(event.currentTarget.value) })
                        }
                        className="mt-1 w-full accent-primary"
                      />
                    </label>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="mt-4">
            <label htmlFor="video-card-transition" className="block text-xs text-muted-foreground">
              O‘tish uslubi
            </label>
            <select
              id="video-card-transition"
              disabled={busy}
              value={videoTransition}
              onChange={(event) =>
                changeSetting(() => setVideoTransition(event.currentTarget.value as VideoCardTransition))
              }
              className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="cut">Keskin almashish</option>
              <option value="fade">Fade</option>
            </select>
          </div>
          <div className="mt-4 border-t border-border pt-4">
            <label htmlFor="video-card-preset-name" className="block text-xs text-muted-foreground">
              Saqlash uchun preset nomi
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="video-card-preset-name"
                type="text"
                maxLength={40}
                value={videoCardPresetName}
                onChange={(event) => {
                  setVideoCardPresetName(event.currentTarget.value);
                  setVideoCardPresetMessage(null);
                }}
                placeholder="Masalan, Bayramona"
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <button
                type="button"
                disabled={!videoCardPresetName.trim()}
                onClick={saveVideoCardPreset}
                className="btn-primary shrink-0 rounded-lg px-3 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                Presetni saqlash
              </button>
            </div>
            <label htmlFor="video-card-preset-select" className="mt-3 block text-xs text-muted-foreground">
              Saqlangan presetlar
            </label>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <select
                id="video-card-preset-select"
                value={selectedVideoCardPresetId}
                onChange={(event) => {
                  setSelectedVideoCardPresetId(event.currentTarget.value);
                  setVideoCardPresetMessage(null);
                }}
                className="min-w-0 rounded-lg border border-border bg-background px-2 py-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Preset tanlang</option>
                {videoCardPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>{preset.name}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedVideoCardPresetId}
                onClick={applyVideoCardPreset}
                className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                Qo‘llash
              </button>
            </div>
            {videoCardPresetMessage && (
              <p className="mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">
                {videoCardPresetMessage}
              </p>
            )}
          </div>
        </fieldset>
      ),
    },
    {
      id: "music",
      label: "Musiqa effektlari",
      summary: `Yumshoq boshlanish ${audioFadeInDuration.toFixed(1)} s · yakun ${audioFadeOutDuration.toFixed(1)} s`,
      render: () => (
        <fieldset disabled={busy} className="min-w-0">
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="song-fade-in" className="min-w-0">
              <span className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Yumshoq boshlanish</span>
                <span className="shrink-0 font-mono text-foreground">{audioFadeInDuration.toFixed(1)} s</span>
              </span>
              <input
                id="song-fade-in"
                type="range"
                min={0}
                max={AUDIO_FADE_DURATION_MAX}
                step={0.1}
                value={audioFadeInDuration}
                aria-label="Qo‘shiq fade-in davomiyligi"
                onChange={(event) =>
                  changeSetting(() => setAudioFadeInDuration(Number(event.currentTarget.value)))
                }
                className="w-full accent-primary"
              />
            </label>
            <label htmlFor="song-fade-out" className="min-w-0">
              <span className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Yumshoq yakunlanish</span>
                <span className="shrink-0 font-mono text-foreground">{audioFadeOutDuration.toFixed(1)} s</span>
              </span>
              <input
                id="song-fade-out"
                type="range"
                min={0}
                max={AUDIO_FADE_DURATION_MAX}
                step={0.1}
                value={audioFadeOutDuration}
                aria-label="Qo‘shiq fade-out davomiyligi"
                onChange={(event) =>
                  changeSetting(() => setAudioFadeOutDuration(Number(event.currentTarget.value)))
                }
                className="w-full accent-primary"
              />
            </label>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Ovoz tinglash va eksport paytida eshitiladi; kartalar orasidagi sukunat o‘zgarmaydi.
          </p>
        </fieldset>
      ),
    },
    {
      id: "timing",
      label: "Matn vaqtlarini sozlash",
      ready: hasProject,
      summary: `${lines.length} satr · ${timingEdited ? "Tahrirlangan" : "Avtomatik"}`,
      render: () => (
        <div className="min-w-0">
          <div className="rounded-lg border border-border p-3">
            <p className="text-[10px] font-medium text-muted-foreground">
              Sinxron ko‘rinish · satr {activeLineIndex + 1}
            </p>
            <p className="mt-1 min-h-5 overflow-hidden font-mono text-xs text-foreground" aria-live="off">
              {previewText || "…"}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !canUndoTiming(timingHistory)}
              aria-label="Vaqt o‘zgarishini orqaga qaytarish"
              onClick={undoTimingEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 className="size-3.5" aria-hidden="true" /> Orqaga
            </button>
            <button
              type="button"
              disabled={busy || !canRedoTiming(timingHistory)}
              aria-label="Vaqt o‘zgarishini oldinga qaytarish"
              onClick={redoTimingEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 className="size-3.5" aria-hidden="true" /> Oldinga
            </button>
            <button
              type="button"
              disabled={busy || lines.length === 0}
              aria-label="Subtitrlarni SRT fayl sifatida yuklab olish"
              onClick={downloadLyricSrt}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="size-3.5" aria-hidden="true" /> SRT
            </button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Whisper matnini shu yerda tuzating va satr boshlanishini audio bilan tekshirib suring.
          </p>
          <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
            {lines.map((line, index) => {
              const minimum = lines[index - 1]?.start ?? 0;
              const maximum = lines[index + 1]?.start ?? duration;
              const active = index === activeLineIndex;
              return (
                <article
                  key={index}
                  className={cn(
                    "rounded-xl border p-3 transition-colors",
                    active ? "border-primary/50 bg-primary/5" : "border-border",
                  )}
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_2.25rem] items-center gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] text-muted-foreground">Satr {index + 1}</p>
                      <input
                        type="text"
                        maxLength={180}
                        value={lineTextDrafts[index] ?? lineText(line)}
                        disabled={busy}
                        aria-label={`Satr ${index + 1} matni`}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setLineTextDrafts((drafts) => ({ ...drafts, [index]: value }));
                        }}
                        onBlur={() => {
                          const draft = lineTextDrafts[index];
                          if (draft === undefined) return;
                          updateLineText(index, draft);
                          setLineTextDrafts((drafts) => {
                            const nextDrafts = { ...drafts };
                            delete nextDrafts[index];
                            return nextDrafts;
                          });
                        }}
                        className="mt-1 w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                    <label className="min-w-0">
                      <span className="block text-[9px] text-muted-foreground">Boshlanish (s)</span>
                      <input
                        type="number"
                        min={minimum}
                        max={maximum}
                        step={0.01}
                        value={line.start.toFixed(2)}
                        disabled={busy}
                        aria-label={`Satr ${index + 1} boshlanish vaqti, soniya`}
                        onChange={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          if (Number.isFinite(value)) updateLineStart(index, value);
                        }}
                        className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1 font-mono text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Satr ${index + 1} dan tinglash`}
                      onClick={() => {
                        const audio = audioRef.current;
                        if (!audio) return;
                        seekPreview(line.start);
                        void audio.play().catch(() => undefined);
                      }}
                      className="grid size-9 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Play className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration}
                    step={0.01}
                    value={Math.min(line.start, duration)}
                    disabled={busy}
                    aria-label={`Satr ${index + 1} vaqt jadvalidagi boshlanishi`}
                    onChange={(event) => updateLineStart(index, Number(event.currentTarget.value))}
                    className="mt-2 w-full accent-primary"
                  />
                  <p className="mt-1 text-right font-mono text-[9px] text-muted-foreground">
                    {formatTime(minimum)} – {formatTime(maximum)}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      ),
    },
  ];


  const connectAudioPreviewGraph = useCallback((audio: HTMLAudioElement) => {
    const existingContext = audioPreviewContextRef.current;
    if (audioPreviewGainRef.current && existingContext) {
      if (existingContext.state === "suspended") {
        void existingContext.resume().catch(() => undefined);
      }
      return;
    }
    if (typeof AudioContext === "undefined") return;

    try {
      const context = new AudioContext();
      const source = context.createMediaElementSource(audio);
      const gain = context.createGain();
      source.connect(gain);
      gain.connect(context.destination);
      audioPreviewContextRef.current = context;
      audioPreviewSourceRef.current = source;
      audioPreviewGainRef.current = gain;
      void context.resume().catch(() => undefined);
    } catch {
      // The audio element remains playable with its native volume as a fallback.
    }
  }, []);

  const updateAudioPreviewGain = useCallback(
    (audio: HTMLAudioElement, time: number) => {
      const gain = getSongFadeGain(time, duration, audioFadeInDuration, audioFadeOutDuration);
      const context = audioPreviewContextRef.current;
      const gainNode = audioPreviewGainRef.current;
      if (context && gainNode) {
        gainNode.gain.setValueAtTime(gain, context.currentTime);
      } else if (!audio.paused) {
        audio.volume = gain;
      }
    },
    [duration, audioFadeInDuration, audioFadeOutDuration],
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    let animationFrame = 0;
    const applyGain = () => updateAudioPreviewGain(audio, audio.currentTime);
    const tick = () => {
      applyGain();
      if (!audio.paused && !audio.ended) animationFrame = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      connectAudioPreviewGraph(audio);
      applyGain();
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(tick);
    };
    const onPause = () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      applyGain();
    };
    const onSeek = () => applyGain();
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onSeek);
    audio.addEventListener("seeking", onSeek);
    audio.addEventListener("seeked", onSeek);
    if (!audio.paused && !audio.ended) onPlay();
    else applyGain();
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onSeek);
      audio.removeEventListener("seeking", onSeek);
      audio.removeEventListener("seeked", onSeek);
      if (animationFrame) cancelAnimationFrame(animationFrame);
    };
  }, [connectAudioPreviewGraph, updateAudioPreviewGain]);

  useEffect(() => {
    sequencePreviewTimeRef.current = sequencePreviewTime;
  }, [sequencePreviewTime]);

  useEffect(() => {
    if (!result) return;
    setStage("result");
    requestAnimationFrame(() => flowTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [result]);

  useEffect(() => {
    if (!sequencePreviewPlaying) return;
    const startedAt = performance.now() - sequencePreviewTimeRef.current * 1000;
    const timer = window.setInterval(() => {
      const nextTime = Math.min(sequenceDuration, (performance.now() - startedAt) / 1000);
      setSequencePreviewTime(nextTime);
      const position = getVideoSequencePosition(nextTime, duration, videoCards);
      const audio = audioRef.current;
      if (position.kind === "lyrics") {
        setPreviewTime(position.time);
        if (audio) {
          audio.pause();
          if (Math.abs(audio.currentTime - position.time) > 0.12) audio.currentTime = position.time;
        }
      } else {
        audio?.pause();
      }
      if (nextTime >= sequenceDuration) setSequencePreviewPlaying(false);
    }, 80);
    return () => window.clearInterval(timer);
  }, [sequencePreviewPlaying, sequenceDuration, duration, videoCards]);

  async function chooseBackground(file: File, savedPath?: string): Promise<boolean> {
    setBackgroundError(null);
    const kind = backgroundKindForFile(file);
    if (!kind) {
      setBackgroundError("Fon uchun rasm yoki video faylini tanlang.");
      return false;
    }
    if (kind === "image" && file.size > MAX_BACKGROUND_IMAGE_BYTES) {
      setBackgroundError("Rasm hajmi 20 MB dan oshmasin.");
      return false;
    }
    if (kind === "video" && file.size > MAX_BACKGROUND_VIDEO_BYTES) {
      setBackgroundError("Fon videosi 49 MB dan kichik bo‘lishi kerak.");
      return false;
    }

    setBackgroundLoading(true);
    const url = URL.createObjectURL(file);
    try {
      if (kind === "image") {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("Rasmni ochib bo‘lmadi."));
          image.src = url;
        });
        if (image.naturalWidth * image.naturalHeight > 40_000_000) {
          throw new Error("Rasm o‘lchami juda katta. Kichikroq rasm tanlang.");
        }
        if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
        backgroundUrlRef.current = url;
        setBackground({
          kind,
          image,
          file,
          url,
          fileName: file.name,
          key: savedPath ?? crypto.randomUUID(),
          ...(savedPath ? { savedPath } : {}),
        });
        return true;
      }

      const video = document.createElement("video");
      video.preload = "metadata";
      video.muted = true;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          video.removeEventListener("loadedmetadata", onLoadedMetadata);
          video.removeEventListener("error", onError);
        };
        const onLoadedMetadata = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve();
        };
        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error("Videoni ochib bo‘lmadi. MP4 yoki WebM faylini tanlang."));
        };
        video.addEventListener("loadedmetadata", onLoadedMetadata, { once: true });
        video.addEventListener("error", onError, { once: true });
        video.src = url;
        video.load();
        if (video.readyState >= HTMLMediaElement.HAVE_METADATA) onLoadedMetadata();
      });
      if (!video.videoWidth || !video.videoHeight || video.videoWidth * video.videoHeight > 40_000_000) {
        throw new Error("Video o‘lchami qo‘llab-quvvatlanmaydi. Kichikroq video tanlang.");
      }
      video.removeAttribute("src");
      video.load();
      if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
      backgroundUrlRef.current = url;
      setBackground({
        kind,
        file,
        url,
        fileName: file.name,
        key: savedPath ?? crypto.randomUUID(),
        ...(savedPath ? { savedPath } : {}),
      });
      return true;
    } catch (error) {
      URL.revokeObjectURL(url);
      setBackgroundError(error instanceof Error ? error.message : "Fon faylini ochib bo‘lmadi.");
      return false;
    } finally {
      setBackgroundLoading(false);
    }
  }

  function removeBackground() {
    if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
    backgroundUrlRef.current = null;
    setBackground(null);
    setBackgroundError(null);
  }

  async function render(
    current: Project,
    target: QualityId,
    targetTheme: ThemeId = theme,
    targetBackground?: BackgroundSelection | null,
    targetLayout: ExportLayoutId = layout,
    targetLyricStyle: LyricStyle = lyricStyle,
    targetVideoCards: VideoCards = videoCards,
    targetVideoTransition: VideoCardTransition = videoTransition,
    targetAudioFadeInDuration: number = audioFadeInDuration,
    targetAudioFadeOutDuration: number = audioFadeOutDuration,
  ) {
    setSequencePreviewPlaying(false);
    audioRef.current?.pause();
    setStage("result");
    requestAnimationFrame(() => flowTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    setPhase({ kind: "working", step: "render", progress: 0 });
    const selectedBackground = targetBackground === undefined ? background : targetBackground;
    try {
      const preset = getQuality(target);
      const dimensions = getLayoutDimensions(preset, targetLayout);
      const renderDuration =
        current.audio.duration +
        (targetVideoCards.opening.enabled ? targetVideoCards.opening.duration : 0) +
        (targetVideoCards.closing.enabled ? targetVideoCards.closing.duration : 0);
      const bitrate = getRenderVideoBitrate(preset, renderDuration);
      const { renderVideo } = await import("@/lib/studio/render");
      const blob = await renderVideo({
        audio: current.audio,
        lines: current.lines,
        title: current.title,
        width: dimensions.width,
        height: dimensions.height,
        bitrate,
        theme: targetTheme,
        lyricStyle: targetLyricStyle,
        videoCards: targetVideoCards,
        videoTransition: targetVideoTransition,
        audioFadeInDuration: targetAudioFadeInDuration,
        audioFadeOutDuration: targetAudioFadeOutDuration,
        backgroundImage: selectedBackground?.kind === "image" ? selectedBackground.image : null,
        backgroundVideo: selectedBackground?.kind === "video" ? backgroundVideoRef.current : null,
        onProgress: (progress) => setPhase({ kind: "working", step: "render", progress }),
      });
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
      const url = URL.createObjectURL(blob);
      resultUrl.current = url;
      if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
      sourceUrl.current = URL.createObjectURL(current.sourceFile);
      const outputFileName = `${current.title.replace(/[^\p{L}\p{N}]+/gu, "-")}-${target}-${targetLayout}-${targetTheme}.mp4`;
      const next = {
        blob,
        title: current.title,
        quality: target,
        theme: targetTheme,
        layout: targetLayout,
        lyricStyle: { ...targetLyricStyle },
        videoCards: copyVideoCards(targetVideoCards),
        videoTransition: targetVideoTransition,
        audioFadeInDuration: targetAudioFadeInDuration,
        audioFadeOutDuration: targetAudioFadeOutDuration,
      };
      // inside the Telegram bot the finished video is also delivered to the chat automatically
      if (initData) void sendToBot(next, initData);
      else setBot({ kind: "idle" });
      setResult({
        url,
        ...next,
        lineStarts: current.lines.map((line) => line.start),
        lineTexts: current.lines.map(lineText),
        fileName: outputFileName,
        sizeMb: (blob.size / 1048576).toFixed(1),
        sourceFile: current.sourceFile,
        sourceFileName: safeDownloadName(current.sourceFile.name),
        backgroundKey: selectedBackground?.key ?? null,
      });
      let ownerToken = libraryToken;
      if (!ownerToken) {
        try {
          ownerToken = getStudioLibraryToken(window.localStorage);
          setLibraryToken(ownerToken);
        } catch {
          ownerToken = null;
        }
      }
      if (ownerToken) {
        setSavingRenderedVideo(true);
        setRenderLibraryMessage("MP4 kutubxonaga saqlanmoqda…");
        let snapshotSaved = false;
        try {
          const saved = await saveProjectSnapshotToLibrary(
            ownerToken,
            current,
            libraryName.trim() || current.title,
          );
          snapshotSaved = true;
          await saveRenderedProjectToLibrary(ownerToken, saved.id, blob, outputFileName);
          setRenderLibraryMessage("MP4 loyiha bilan kutubxonaga saqlandi.");
          setLibraryError(null);
          setLibraryNotice(`“${saved.title}” va tayyor MP4 kutubxonaga saqlandi.`);
          await refreshSavedProjects(ownerToken);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Yaratilgan MP4 kutubxonaga saqlanmadi.";
          setRenderLibraryMessage(`MP4 kutubxonaga saqlanmadi: ${message}`);
          setLibraryError(message);
          if (snapshotSaved) {
            setLibraryNotice("Loyiha saqlandi, lekin tayyor MP4 ni kutubxonaga saqlab bo‘lmadi.");
            await refreshSavedProjects(ownerToken);
          } else {
            setLibraryNotice(null);
          }
        } finally {
          setSavingRenderedVideo(false);
        }
      } else {
        setRenderLibraryMessage("MP4 avtomatik saqlanmadi: loyiha kutubxonasiga brauzer xotirasidan kira olmadim.");
      }
      setPhase({ kind: "done" });
    } catch (error) {
      fail("render", error);
    }
  }

  function changeSetting(apply: () => void) {
    apply();
  }

  function updateVideoCard(id: VideoCardId, patch: Partial<VideoCards[VideoCardId]>) {
    setSequencePreviewPlaying(false);
    setSequencePreviewTime(0);
    changeSetting(() =>
      setVideoCards((current) => ({ ...current, [id]: { ...current[id], ...patch } })),
    );
  }

  function saveVideoCardPreset() {
    const name = videoCardPresetName.trim();
    if (!name) return;
    const id =
      globalThis.crypto?.randomUUID?.() ??
      `preset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const preset: VideoCardPreset = {
      id,
      name,
      cards: copyVideoCards(videoCards),
    };
    const nextPresets = [...videoCardPresets, preset];
    try {
      writeVideoCardPresets(window.localStorage, nextPresets);
      setVideoCardPresets(nextPresets);
      setSelectedVideoCardPresetId(preset.id);
      setVideoCardPresetName("");
      setVideoCardPresetMessage(`“${name}” saqlandi.`);
    } catch {
      setVideoCardPresetMessage("Presetni brauzer xotirasiga saqlab bo‘lmadi.");
    }
  }

  function applyVideoCardPreset() {
    const preset = videoCardPresets.find(({ id }) => id === selectedVideoCardPresetId);
    if (!preset) return;
    setSequencePreviewPlaying(false);
    sequencePreviewTimeRef.current = 0;
    setSequencePreviewTime(0);
    setVideoCards(copyVideoCards(preset.cards));
    setVideoCardPresetMessage(`“${preset.name}” qo‘llandi.`);
  }

  function seekSequencePreview(time: number) {
    const nextTime = Math.min(sequenceDuration, Math.max(0, time));
    sequencePreviewTimeRef.current = nextTime;
    setSequencePreviewTime(nextTime);
    const position = getVideoSequencePosition(nextTime, duration, videoCards);
    if (position.kind === "lyrics") {
      setPreviewTime(position.time);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = position.time;
      }
    } else {
      audioRef.current?.pause();
    }
  }

  function toggleSequencePreview() {
    if (sequencePreviewPlaying) {
      setSequencePreviewPlaying(false);
      return;
    }
    const startAt = sequencePreviewTime >= sequenceDuration ? 0 : sequencePreviewTime;
    sequencePreviewTimeRef.current = startAt;
    setSequencePreviewTime(startAt);
    const position = getVideoSequencePosition(startAt, duration, videoCards);
    audioRef.current?.pause();
    if (position.kind === "lyrics") {
      setPreviewTime(position.time);
      if (audioRef.current) audioRef.current.currentTime = position.time;
    }
    setSequencePreviewPlaying(true);
  }

  function updateLineStart(index: number, requestedStart: number) {
    const current = project.current;
    const line = current?.lines[index];
    if (!current || !line || !Number.isFinite(requestedStart)) return;

    const minimum = current.lines[index - 1]?.start ?? 0;
    const maximum = current.lines[index + 1]?.start ?? current.audio.duration;
    const start = Math.min(maximum, Math.max(minimum, requestedStart));
    if (Math.abs(start - line.start) < 0.001) return;
    setTimingHistory((history) => pushTimingHistory(history, current.lines));
    const nextLines = current.lines.map((item, lineIndex) =>
      lineIndex === index ? shiftCodeLineStart(item, start) : item,
    );
    current.lines = nextLines;
    setLineTextDrafts({});
    setLines(nextLines);
  }

  function undoTimingEdit() {
    const current = project.current;
    if (!current) return;
    const result = undoLyricTiming(timingHistory, current.lines);
    if (!result) return;
    current.lines = result.lines;
    setTimingHistory(result.history);
    setLineTextDrafts({});
    setLines(result.lines);
  }

  function redoTimingEdit() {
    const current = project.current;
    if (!current) return;
    const result = redoLyricTiming(timingHistory, current.lines);
    if (!result) return;
    current.lines = result.lines;
    setTimingHistory(result.history);
    setLineTextDrafts({});
    setLines(result.lines);
  }

  function downloadLyricSrt() {
    const current = project.current;
    if (!current) return;
    const srt = buildLyricSrt(current.lines, {
      openingOffset: videoCards.opening.enabled ? videoCards.opening.duration : 0,
      audioDuration: current.audio.duration,
    });
    if (!srt) return;
    downloadTextFile(srt, `${safeDownloadName(current.title)}.srt`, "application/x-subrip;charset=utf-8");
  }

  function resetExportSettings() {
    const defaults = defaultExportSettings();
    changeSetting(() => {
      setQuality(defaults.quality);
      setLayout(defaults.layout);
      setTheme(defaults.theme);
      setLyricStyle({ ...defaults.lyricStyle });
      setVideoCards(copyVideoCards(defaults.videoCards));
      setVideoTransition(defaults.videoTransition);
      setAudioFadeInDuration(defaults.audioFadeInDuration);
      setAudioFadeOutDuration(defaults.audioFadeOutDuration);
    });
    try {
      clearExportSettings(window.localStorage);
    } catch {
      // Storage can be unavailable; the visible controls are already reset.
    }
  }

  function updateLineText(index: number, text: string) {
    const current = project.current;
    const line = current?.lines[index];
    if (!current || !line || lineText(line) === text) return;

    const nextLines = current.lines.map((item, lineIndex) =>
      lineIndex === index ? replaceCodeLineText(item, text, lineIndex) : item,
    );
    current.lines = nextLines;
    setLines(nextLines);
  }

  function seekPreview(time: number) {
    const duration = project.current?.audio.duration ?? 0;
    const nextTime = Math.min(duration, Math.max(0, time));
    if (audioRef.current) audioRef.current.currentTime = nextTime;
    setPreviewTime(nextTime);
  }

  function fail(step: Step, error: unknown) {
    const detail =
      error && typeof error === "object" && "detail" in error && typeof error.detail === "string" ? error.detail : null;
    setPhase({
      kind: "error",
      step,
      message: error instanceof Error ? error.message : "Kutilmagan xatolik yuz berdi.",
      detail: detail ?? (error instanceof Error && error.name !== "StudioError" ? error.name : null),
    });
  }

  function goToStage(next: FlowStage) {
    setStage(next);
    requestAnimationFrame(() => flowTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  /** Leave the finished result behind and open the upload step for a new song. */
  function startNewSong() {
    setSequencePreviewPlaying(false);
    setResult(null);
    goToStage("upload");
    inputRef.current?.click();
  }

  async function start(file: File) {
    setStage("upload");
    requestAnimationFrame(() => flowTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    setFileName(file.name);
    setLibraryName(titleOf(file));
    setBackground((selected) => {
      if (!selected?.savedPath) return selected;
      const { savedPath: _savedPath, ...localBackground } = selected;
      return { ...localBackground, key: crypto.randomUUID() };
    });
    setBackgroundError(null);
    setResult(null);
    setOpenSection(null);
    setLines([]);
    setTimingHistory(createTimingHistory());
    setLineTextDrafts({});
    setPreviewTime(0);
    setSequencePreviewPlaying(false);
    setSequencePreviewTime(0);
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
    resultUrl.current = null;
    sourceUrl.current = null;
    project.current = null;
    let step: Step = "decode";
    setPhase({ kind: "working", step, progress: 0 });
    try {
      const { decodeAudio, toSpeechWav, StudioError } = await import("@/lib/studio/audio");
      const audio = await decodeAudio(file);
      const speech = await toSpeechWav(audio);

      step = "subtitles";
      setPhase({ kind: "working", step, progress: 0 });
      const speechFile = new File([speech], "audio.wav", { type: "audio/wav" });
      const audioPath = await uploadTemporaryMedia(speechFile, "audio");
      const response = await transcribe.mutateAsync({ path: audioPath, language: transcriptionLanguage });
      void queryClient.invalidateQueries({ queryKey: studioStatusQuery.queryKey });
      if (!response.ok) throw new StudioError(response.error, response.detail);

      const lines = buildCodeLines(response.words);
      if (lines.length === 0) throw new StudioError("Qo‘shiqda so‘z topilmadi.", "Subtitr bo‘sh");
      const current: Project = {
        title: titleOf(file),
        audio,
        lines,
        automaticStarts: lines.map((line) => line.start),
        sourceFile: file,
      };
      project.current = current;
      if (sourceUrl.current) URL.revokeObjectURL(sourceUrl.current);
      sourceUrl.current = URL.createObjectURL(file);
      setLines(lines);
      setPreviewTime(0);
      setStage("style");
      setPhase({ kind: "ready" });
    } catch (error) {
      fail(step, error);
    }
  }

  // A song sent to the bot arrives as ?tgfile=<id>: fetch it and run the whole flow without a tap.
  const botFileStarted = useRef(false);
  useEffect(() => {
    if (!initData || botFileStarted.current) return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("tgfile");
    if (!id) return;
    botFileStarted.current = true;
    const name = params.get("tgname") || "qoshiq";
    setFileName(name);
    setPhase({ kind: "working", step: "decode", progress: 0 });
    void (async () => {
      let temporaryPath: string | null = null;
      try {
        const response = await fetch(`/api/tg-file?id=${encodeURIComponent(id)}`, {
          headers: { Authorization: `tma ${initData}` },
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string; detail?: string } | null;
          setPhase({
            kind: "error",
            step: "decode",
            message: body?.error ?? "Botdagi qo‘shiqni olib bo‘lmadi.",
            detail: body?.detail ?? `HTTP ${response.status}`,
          });
          return;
        }
        const ticket = (await response.json()) as { path: string; downloadUrl: string; contentType: string };
        temporaryPath = ticket.path;
        const mediaResponse = await fetch(ticket.downloadUrl);
        if (!mediaResponse.ok) throw new Error("Telegram faylini Storage'dan yuklab bo‘lmadi.");
        const blob = await mediaResponse.blob();
        await start(new File([blob], name, { type: ticket.contentType || blob.type }));
      } catch (error) {
        fail("decode", error);
      } finally {
        if (temporaryPath) await deleteTempMediaFn({ data: { path: temporaryPath } }).catch(() => undefined);
      }
    })();
    // start/fail read only refs and setters; this must run once per launch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initData]);

  const stepIndex = phase.kind === "working" || phase.kind === "error" ? STEPS.findIndex((s) => s.id === phase.step) : -1;

  function textControls() {
    const resetStyle = () => changeSetting(() => setLyricStyle(DEFAULT_LYRIC_STYLE));
    return (
      <fieldset disabled={busy} className="min-w-0">
        <div className="flex justify-end">
          <button
            type="button"
            aria-label="Matnni joriy tema uslubiga qaytarish"
            disabled={areLyricStylesEqual(lyricStyle, DEFAULT_LYRIC_STYLE)}
            onClick={resetStyle}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" /> Temaga qaytarish
          </button>
        </div>

        <div className="mt-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Shrift</p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
            {LYRIC_FONTS.map((font) => (
              <button
                key={font.id}
                type="button"
                aria-pressed={lyricStyle.font === font.id}
                onClick={() => changeSetting(() => setLyricStyle((current) => ({ ...current, font: font.id })))}
                className={cn(
                  "min-w-0 rounded-lg px-2 py-2 text-sm transition",
                  lyricStyle.font === font.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                style={{ fontFamily: font.family }}
              >
                {font.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-3">
            <label htmlFor="lyric-size" className="text-xs font-medium text-muted-foreground">Matn o‘lchami</label>
            <span className="font-mono text-xs text-foreground">{lyricStyle.size}%</span>
          </div>
          <input
            id="lyric-size"
            type="range"
            min={LYRIC_SIZE_MIN}
            max={LYRIC_SIZE_MAX}
            step={5}
            value={lyricStyle.size}
            aria-label="Matn o‘lchami foizda"
            onChange={(event) => {
              const size = Number(event.currentTarget.value);
              changeSetting(() => setLyricStyle((current) => ({ ...current, size })));
            }}
            className="w-full accent-primary"
          />
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Tekislash</p>
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-1">
            {LYRIC_ALIGNMENT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={lyricStyle.alignment === option.id}
                onClick={() =>
                  changeSetting(() => setLyricStyle((current) => ({ ...current, alignment: option.id })))
                }
                className={cn(
                  "min-w-0 rounded-lg px-1 py-2 text-xs transition",
                  lyricStyle.alignment === option.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <label htmlFor="lyric-color" className="text-xs font-medium text-muted-foreground">Matn rangi</label>
          <div className="flex items-center gap-2">
            <input
              id="lyric-color"
              type="color"
              value={lyricStyle.color ?? previewColors.first}
              aria-label="Matn rangini tanlash"
              onChange={(event) => {
                const color = event.currentTarget.value;
                changeSetting(() => setLyricStyle((current) => ({ ...current, color })));
              }}
              className="size-9 cursor-pointer rounded-lg border border-border bg-transparent p-1"
            />
            <button
              type="button"
              aria-pressed={lyricStyle.color === null}
              onClick={() => changeSetting(() => setLyricStyle((current) => ({ ...current, color: null })))}
              className={cn(
                "rounded-lg border border-border px-3 py-2 text-xs transition",
                lyricStyle.color === null ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Mavzu rangi
            </button>
          </div>
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-muted-foreground">O‘qilishi</p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
            {LYRIC_READABILITY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={lyricStyle.readability === option.id}
                onClick={() =>
                  changeSetting(() => setLyricStyle((current) => ({ ...current, readability: option.id })))
                }
                className={cn(
                  "min-w-0 rounded-lg px-2 py-2 text-xs transition",
                  lyricStyle.readability === option.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </fieldset>
    );
  }

  function cardsSummary(): string {
    const enabled = VIDEO_CARD_CONTROLS.filter(({ id }) => videoCards[id].enabled);
    if (enabled.length === 0) return "O‘chirilgan";
    return enabled.map(({ id, label }) => `${label} ${videoCards[id].duration.toFixed(1)} s`).join(" · ");
  }

  const activeStageIndex = Math.max(
    0,
    FLOW_STAGES.findIndex((step) => step.id === stage),
  );

  return (
    <div ref={flowTop} className="flex flex-col gap-4" data-ready={ready}>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,video/*,.mp3,.m4a,.wav,.ogg,.mp4,.mov,.webm"
        className="sr-only"
        aria-label="Qo‘shiq yoki video fayl"
        disabled={busy || librarySaving || !allowed}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void start(file);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <GlassButton
          material="clear"
          size="sm"
          icon={<FolderOpen aria-hidden="true" />}
          iconPosition="start"
          aria-haspopup="dialog"
          aria-expanded={libraryOpen}
          disabled={!libraryToken || libraryLoading}
          onClick={() => {
            void refreshSavedProjects();
            setLibraryOpen(true);
          }}
          className="border border-white/15 bg-white/10 text-foreground"
        >
          Loyiha kutubxonasi
        </GlassButton>
        <GlassButton
          material="tinted"
          size="sm"
          disabled={!hasProject || busy || librarySaving || !libraryToken}
          onClick={() => void saveProjectToLibrary()}
          className="bg-primary/75 text-primary-foreground"
        >
          {librarySaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
          {librarySaving ? "Saqlanmoqda…" : currentProject?.savedId ? "Loyihani yangilash" : "Loyihani saqlash"}
        </GlassButton>
      </div>

      <Dialog
        open={libraryOpen}
        onOpenChange={(open) => {
          setLibraryOpen(open);
          if (!open) setSavedVideoPreview(null);
        }}
      >
        <DialogContent
          id="studio-project-library"
          className="panel flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[90dvh] sm:max-h-[90dvh] sm:w-[calc(100vw-3rem)] sm:max-w-5xl sm:rounded-2xl"
        >
          <DialogHeader className="border-b border-border p-4 pr-12 text-left sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <DialogTitle className="text-base font-semibold">Saqlangan loyihalar</DialogTitle>
                <DialogDescription className="mt-1 text-xs">
                  Yaqinda tahrirlangan loyiha birinchi ko‘rinadi.
                </DialogDescription>
              </div>
              <span className="shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium">
                {savedProjects.length} ta
              </span>
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            {savedProjects.length > 0 && (
              <div className="relative">
                <label htmlFor="saved-project-search" className="sr-only">Loyihalarni qidirish</label>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="saved-project-search"
                  type="search"
                  value={librarySearch}
                  onChange={(event) => setLibrarySearch(event.currentTarget.value)}
                  placeholder="Nomi yoki fayl nomi bo‘yicha qidiring"
                  aria-label="Saqlangan loyihalarni qidirish"
                  className="w-full rounded-xl border border-input bg-background/55 py-2.5 pl-10 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            )}

            <label htmlFor="saved-project-name" className="mt-4 block text-xs text-muted-foreground">
              Loyiha nomi
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                id="saved-project-name"
                type="text"
                maxLength={100}
                disabled={librarySaving}
                value={libraryName}
                onChange={(event) => setLibraryName(event.currentTarget.value)}
                placeholder={currentProject?.title ?? "Yangi loyiha"}
                className="min-w-0 flex-1 rounded-xl border border-input bg-background/55 px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
              <GlassButton
                material="tinted"
                size="md"
                disabled={!hasProject || busy || librarySaving || !libraryToken}
                onClick={() => void saveProjectToLibrary()}
                className="bg-primary/75 text-primary-foreground"
              >
                {librarySaving ? "Saqlanmoqda…" : currentProject?.savedId ? "Yangilash" : "Saqlash"}
              </GlassButton>
            </div>
            {libraryError && <p role="alert" className="mt-3 text-sm text-destructive">{libraryError}</p>}
            {libraryNotice && <p role="status" aria-live="polite" className="mt-3 text-sm text-success">{libraryNotice}</p>}

            {libraryLoading ? (
              <p className="mt-4 text-sm text-muted-foreground" role="status">Loyihalar yuklanmoqda…</p>
            ) : savedProjects.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-border bg-background/20 px-4 py-6 text-center">
                <FolderOpen className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium">Hali saqlangan loyiha yo‘q</p>
                <p className="mt-1 text-xs text-muted-foreground">Qo‘shiqni yuklang, nom bering va saqlang — keyin shu yerdan davom etasiz.</p>
              </div>
            ) : filteredSavedProjects.length === 0 ? (
              <p className="mt-4 rounded-xl border border-border bg-background/20 px-4 py-6 text-center text-sm text-muted-foreground">
                Bu nom yoki faylga mos loyiha topilmadi.
              </p>
            ) : (
              <ul className="mt-4 grid grid-cols-4 gap-1 sm:grid-cols-5 xl:grid-cols-6" aria-label="Saqlangan loyihalar ro‘yxati">
                {filteredSavedProjects.map((saved) => {
                  const sourceIsVideo =
                    saved.kind === "song" && saved.sourceFileName !== null && isSavedSourceVideo(saved.sourceFileName);
                  const canPreviewVideo = saved.kind === "text" || sourceIsVideo || Boolean(saved.renderFileName);
                  const previewing = savedVideoPreview?.id === saved.id;
                  const updatedDate = new Date(saved.updatedAt).toLocaleDateString("uz-UZ", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  });
                  const renderTooLargeForTelegram = (saved.renderSize ?? 0) > TELEGRAM_MAX_BYTES;
                  const projectBusy =
                    busy || librarySaving || savingRenderedVideo || loadingSavedProjectId !== null;
                  const projectDeleting =
                    librarySaving ||
                    savingRenderedVideo ||
                    deletingSavedProjectId !== null ||
                    loadingSavedProjectId !== null ||
                    loadingSavedVideoId !== null ||
                    sendingSavedProjectVideoId !== null;
                  return (
                    <li
                      key={saved.id}
                      className={cn("min-w-0 overflow-hidden rounded-lg", previewing && "col-span-full")}
                    >
                      <article className="min-w-0">
                        {previewing ? (
                          <div className="relative overflow-hidden rounded-lg border border-white/10 bg-black">
                            <video
                              src={savedVideoPreview.url}
                              controls
                              playsInline
                              preload="metadata"
                              aria-label={`${savedVideoPreview.title} videosi`}
                              className="block max-h-[48dvh] w-full bg-black object-contain"
                            >
                              Videoni bu brauzerda ko‘rib bo‘lmaydi.
                            </video>
                            <button
                              type="button"
                              onClick={() => setSavedVideoPreview(null)}
                              aria-label="Videoni yopish"
                              className="absolute right-2 top-2 rounded-md bg-black/70 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur transition hover:bg-black/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                              Yopish
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={canPreviewVideo ? loadingSavedVideoId !== null : projectBusy || loadingSavedVideoId !== null}
                            onClick={() =>
                              canPreviewVideo
                                ? void previewSavedVideo(saved.id)
                                : void openSavedProject(saved.id)
                            }
                            aria-label={
                              canPreviewVideo
                                ? `“${saved.title}” videosini ko‘rish`
                                : `“${saved.title}” loyihasini ochish`
                            }
                            className="group relative block aspect-square w-full overflow-hidden rounded-lg border border-white/10 bg-black text-left transition hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
                          >
                            <span className="absolute inset-0 bg-gradient-to-br from-primary/45 via-violet-950/65 to-zinc-950" aria-hidden="true" />
                            <span className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.08] to-transparent" aria-hidden="true" />
                            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/45 px-1.5 py-1 text-[9px] font-medium text-white/90 backdrop-blur">
                              {canPreviewVideo ? (
                                <Film className="size-3" aria-hidden="true" />
                              ) : (
                                <Music2 className="size-3" aria-hidden="true" />
                              )}
                              {saved.kind === "text" ? "Matn MP4" : saved.renderFileName ? "MP4" : sourceIsVideo ? "Video" : "Audio"}
                            </span>
                            <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
                              <span className="grid size-10 place-items-center rounded-full border border-white/30 bg-black/35 text-white/90 shadow-lg backdrop-blur-sm transition group-hover:scale-105 group-hover:bg-black/55">
                                {loadingSavedVideoId === saved.id ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : canPreviewVideo ? (
                                  <Play className="ml-0.5 size-4 fill-current" />
                                ) : (
                                  <FolderOpen className="size-4" />
                                )}
                              </span>
                            </span>
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2 pb-2 pt-8">
                              <span className="line-clamp-2 block text-[11px] font-semibold leading-tight text-white">
                                {saved.title}
                              </span>
                              <span className="mt-1 block text-[9px] text-white/65">{updatedDate}</span>
                            </span>
                          </button>
                        )}
                        <p
                          className="mt-1.5 truncate text-[10px] text-muted-foreground"
                          title={saved.sourceFileName ?? saved.renderFileName ?? "Matnli video"}
                        >
                          {saved.sourceFileName ?? (saved.kind === "text" ? "Matnli video" : saved.renderFileName ?? "Loyiha")}
                        </p>
                        {saved.backgroundFileName && (
                          <p className="truncate text-[9px] text-muted-foreground/75" title={saved.backgroundFileName}>
                            Fon: {saved.backgroundFileName}
                          </p>
                        )}
                        <div className="mt-1 flex items-center justify-between">
                          {saved.kind === "song" && (
                            <button
                              type="button"
                              disabled={projectBusy || loadingSavedVideoId !== null}
                              onClick={() => void openSavedProject(saved.id)}
                              aria-label={`“${saved.title}” loyihasini ochish`}
                              title="Loyihani ochish"
                              className="grid size-5 min-[380px]:size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-50 sm:size-8"
                            >
                              {loadingSavedProjectId === saved.id ? (
                                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <FolderOpen className="size-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          {initData && saved.kind === "song" && (
                            <button
                              type="button"
                              disabled={!saved.renderFileName || renderTooLargeForTelegram || projectDeleting}
                              onClick={() => void sendSavedVideoToTelegram(saved.id, saved.title)}
                              aria-label={`“${saved.title}” MP4 ni Telegramga yuborish`}
                              title={renderTooLargeForTelegram ? "MP4 49 MB dan kichik bo‘lishi kerak" : saved.renderFileName ? "MP4 ni Telegramga yuborish" : "Avval MP4 yarating"}
                              className="grid size-5 min-[380px]:size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-primary/15 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 sm:size-8"
                            >
                              {sendingSavedProjectVideoId === saved.id ? (
                                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Send className="size-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={projectDeleting}
                            onClick={() => void deleteProjectFromLibrary(saved.id)}
                            aria-label={`“${saved.title}” loyihasini o‘chirish`}
                            title="Loyihani o‘chirish"
                            className="grid size-5 min-[380px]:size-7 place-items-center rounded-md text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:size-8"
                          >
                            {deletingSavedProjectId === saved.id ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <video
        ref={backgroundVideoRef}
        src={background?.kind === "video" ? background.url : undefined}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none fixed size-px opacity-0"
      />

      <nav aria-label="Yaratish bosqichlari" className="grid grid-cols-3 gap-2">
        {FLOW_STAGES.map((item, index) => {
          const locked = item.id !== "upload" && !hasProject;
          const state = index < activeStageIndex ? "done" : index === activeStageIndex ? "active" : "todo";
          return (
            <button
              key={item.id}
              type="button"
              disabled={busy || locked}
              aria-current={state === "active" ? "step" : undefined}
              onClick={() => goToStage(item.id)}
              className={cn(
                "flex min-w-0 flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed",
                state === "active"
                  ? "border-primary bg-primary/10"
                  : state === "done"
                    ? "border-border hover:border-foreground/30"
                    : "border-border opacity-55",
              )}
            >
              <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                {activeStageIndex + 1} / 3
              </span>
              <span
                className={cn(
                  "truncate text-sm font-semibold",
                  state === "active" ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {stage === "upload" && (
        <section className="panel flex flex-col gap-4 rounded-2xl p-4">
          <label htmlFor="transcription-language" className="block text-xs font-medium text-muted-foreground">
            Transkripsiya tili
            <select
              id="transcription-language"
              value={transcriptionLanguage}
              disabled={busy || !allowed}
              onChange={(event) =>
                setTranscriptionLanguage(event.currentTarget.value as TranscriptionLanguage)
              }
              className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="auto">Avtomatik aniqlash</option>
              <option value="uz">O‘zbekcha</option>
            </select>
          </label>
          <p className="-mt-2 text-[11px] text-muted-foreground">
            O‘zbekcha tanlansa, Whisper lotin imlosi va oʻ/gʻ apostroflariga yo‘naltiriladi.
          </p>
          <button
            type="button"
            disabled={busy || !allowed}
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-10 text-center transition hover:border-primary/60 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
              <UploadCloud className="size-6" aria-hidden="true" />
            </span>
            <span className="text-base font-semibold">
              {fileName ? "Boshqa fayl tanlash" : "Qo‘shiq yoki video yuklang"}
            </span>
            <span className="max-w-full truncate text-sm text-muted-foreground">
              {fileName ?? "MP3, M4A, WAV, MP4 — 10 daqiqagacha"}
            </span>
          </button>
          <p className="text-xs text-muted-foreground">
            Faylni tanlashingiz bilan so‘zlar transkripsiya qilinadi. So‘ng uslub va natija bosqichlari ochiladi.
          </p>

          <div className="rounded-xl border border-border p-3">
            <input
              ref={backgroundInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              aria-label="Video uchun orqa fon rasmi yoki video"
              disabled={busy || librarySaving || !allowed || backgroundLoading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void chooseBackground(file);
              }}
            />
            <div className="flex items-center gap-3">
              {background && (
                <div
                  className="relative grid w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border"
                  style={{
                    aspectRatio: `${selectedLayout.aspectWidth} / ${selectedLayout.aspectHeight}`,
                  }}
                >
                  {background.kind === "video" ? (
                    <video src={background.url} autoPlay loop muted playsInline className="absolute inset-0 size-full object-cover" />
                  ) : (
                    <img src={background.url} alt="" className="absolute inset-0 size-full object-cover" />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/55 to-black/75" />
                  <span
                    className="relative line-clamp-3 w-full px-1 font-semibold leading-tight"
                    style={{
                      fontFamily: previewFont,
                      fontSize: `${6 * (lyricStyle.size / 100)}px`,
                      textAlign: previewAlignment,
                      ...previewEffect,
                    }}
                  >
                    {previewPieces.length > 0
                      ? previewPieces.map((piece, index) => (
                          <span key={index} style={{ color: piece.color }}>{piece.text}</span>
                        ))
                      : "lyrics.js"}
                  </span>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Fon <span className="text-xs font-normal text-muted-foreground">· ixtiyoriy</span></p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {backgroundLoading ? "Fon yuklanmoqda…" : background?.fileName ?? "Rasm 20 MB yoki video 49 MB gacha"}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || librarySaving || !allowed || backgroundLoading}
                    onClick={() => backgroundInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
                  >
                    {background?.kind === "video" ? (
                      <Film className="size-3.5" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="size-3.5" aria-hidden="true" />
                    )}
                    {background ? "Fon faylini almashtirish" : "Rasm yoki video tanlash"}
                  </button>
                  {background && (
                    <button
                      type="button"
                      disabled={busy || librarySaving || !allowed}
                      onClick={removeBackground}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" /> Olib tashlash
                    </button>
                  )}
                </div>
              </div>
            </div>
            {backgroundError && <p role="alert" className="mt-2 text-sm text-destructive">{backgroundError}</p>}
          </div>

          {hasProject && !busy && (
            <button
              type="button"
              onClick={() => goToStage("style")}
              className="btn-primary w-full rounded-xl px-4 py-3 text-sm font-semibold"
            >
              Uslubni tanlashga o‘tish
            </button>
          )}
        </section>
      )}

      {stage === "style" && hasProject && currentProject && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
          <section className="panel rounded-2xl p-4 lg:sticky lg:top-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-medium">{fileName ?? currentProject.title}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (result) startNewSong();
                  else inputRef.current?.click();
                }}
                className="shrink-0 text-xs text-muted-foreground underline underline-offset-4 disabled:opacity-50"
              >
                Boshqa fayl
              </button>
            </div>
            <div
              className="relative mx-auto grid max-w-full place-items-center overflow-hidden"
              style={{
                aspectRatio: `${selectedLayout.aspectWidth} / ${selectedLayout.aspectHeight}`,
                width: "100%",
                maxWidth: frame.maxWidth,
                backgroundColor: previewTheme.background,
              }}
            >
              {sequenceBackground && (sequenceBackground.kind === "video" ? (
                <video
                  src={sequenceBackground.url}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="absolute inset-0 size-full object-cover"
                />
              ) : (
                <img src={sequenceBackground.url} alt="" className="absolute inset-0 size-full object-cover" />
              ))}
              {(sequencePosition.kind === "lyrics" || sequenceBackground) && (
                <span className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/60 to-black/80" />
              )}
              {sequencePosition.kind === "lyrics" ? (
                <p
                  className="relative z-10 line-clamp-3 w-full max-w-[88%] font-bold leading-tight"
                  style={{
                    fontFamily: previewFont,
                    fontSize: `${Math.max(12, 24 * (lyricStyle.size / 100))}px`,
                    textAlign: previewAlignment,
                    ...previewEffect,
                  }}
                >
                  {previewPieces.length > 0
                    ? previewPieces.map((piece, index) => (
                        <span key={index} style={{ color: piece.color }}>{piece.text}</span>
                      ))
                    : <span style={{ color: previewColor }}>Qo‘shiq matni shu yerda ko‘rinadi</span>}
                </p>
              ) : (
                <p
                  className="relative z-10 line-clamp-5 w-full max-w-[88%] whitespace-pre-line break-words text-center font-bold leading-tight"
                  style={{
                    fontFamily: previewFont,
                    fontSize: `${Math.max(12, 24 * (lyricStyle.size / 100))}px`,
                    color: previewTheme.text,
                    ...previewEffect,
                  }}
                >
                  {sequencePosition.card.text.trim() || currentProject.title || "Qo‘shiq nomi"}
                </p>
              )}
              {sequenceFadeOpacity > 0 && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 bg-black"
                  style={{ opacity: sequenceFadeOpacity }}
                />
              )}
            </div>

            {hasVideoCards && (
              <div className="mt-3 rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    {sequenceLabel} · {videoTransition === "fade" ? "Fade" : "Keskin"} ·{" "}
                    {formatTime(sequencePosition.time)}
                  </p>
                  <button
                    type="button"
                    disabled={busy || sequenceDuration <= 0 || !hasProject}
                    aria-label={sequencePreviewPlaying ? "Ko‘rinishni to‘xtatish" : "Ketma-ket ko‘rish"}
                    onClick={toggleSequencePreview}
                    className="btn-primary grid size-9 shrink-0 place-items-center rounded-lg disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sequencePreviewPlaying ? (
                      <Pause className="size-4" aria-hidden="true" />
                    ) : (
                      <Play className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                  <span>{formatTime(sequencePreviewTime)}</span>
                  <span>{formatTime(sequenceDuration)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={sequenceDuration}
                  step={0.05}
                  value={Math.min(sequencePreviewTime, sequenceDuration)}
                  disabled={busy || sequenceDuration <= 0 || sequencePreviewPlaying}
                  aria-label="Video ketma-ketligini ko‘rish"
                  onChange={(event) => seekSequencePreview(Number(event.currentTarget.value))}
                  className="mt-1 w-full accent-primary"
                />
              </div>
            )}

            <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
              <span>{formatTime(previewTime)}</span>
              <span>{duration > 0 ? formatTime(duration) : ""}</span>
            </div>
            <div className="relative mt-1 h-2 rounded-full bg-muted" aria-hidden="true">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-primary/40"
                style={{ width: `${previewPosition}%` }}
              />
              {lines.map((line, index) => (
                <span
                  key={index}
                  className="absolute inset-y-0 w-px bg-foreground/40"
                  style={{ left: `${duration > 0 ? (line.start / duration) * 100 : 0}%` }}
                />
              ))}
              <span
                className="absolute -top-1 h-4 w-0.5 rounded-full bg-primary"
                style={{ left: `${previewPosition}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration}
              step={0.01}
              value={Math.min(previewTime, duration)}
              disabled={busy}
              aria-label="Audio vaqt jadvali"
              onChange={(event) => seekPreview(Number(event.currentTarget.value))}
              className="mt-1 w-full accent-primary"
            />
            <audio
              ref={audioRef}
              src={sourceUrl.current ?? undefined}
              controls
              preload="metadata"
              aria-label="Qo‘shiqni tinglash"
              className="mt-2 w-full"
              onTimeUpdate={(event) => setPreviewTime(event.currentTarget.currentTime)}
              onSeeked={(event) => setPreviewTime(event.currentTarget.currentTime)}
            />
          </section>

          <div className="flex flex-col gap-4">
            <section className="panel rounded-2xl p-4">
              <div className="grid gap-3">
                <fieldset disabled={busy}>
                  <legend className="mb-2 text-xs font-medium text-muted-foreground">Format</legend>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
                    {EXPORT_LAYOUTS.map((preset) => {
                      const active = layout === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => changeSetting(() => setLayout(preset.id))}
                          className={cn(
                            "flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 py-2 text-center transition",
                            active
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <span
                            className="block h-4 rounded-sm border border-current/70"
                            style={{ aspectRatio: `${preset.aspectWidth} / ${preset.aspectHeight}` }}
                          />
                          <span className="truncate text-xs font-semibold">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset disabled={busy}>
                  <legend className="mb-2 text-xs font-medium text-muted-foreground">Sifat</legend>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
                    {QUALITY_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={quality === preset.id}
                        onClick={() => changeSetting(() => setQuality(preset.id))}
                        className={cn(
                          "min-w-0 rounded-lg px-2 py-2 text-center text-xs font-semibold transition",
                          quality === preset.id
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">{getQuality(quality).hint}</p>
                </fieldset>

                <fieldset disabled={busy}>
                  <legend className="mb-2 text-xs font-medium text-muted-foreground">Tema</legend>
                  <div className="flex flex-wrap gap-2">
                    {VIDEO_THEMES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        title={item.name}
                        aria-label={item.name}
                        aria-pressed={theme === item.id}
                        onClick={() => changeSetting(() => setTheme(item.id))}
                        className={cn(
                          "grid size-8 place-items-center rounded-full border-2 transition",
                          theme === item.id ? "border-primary" : "border-transparent hover:border-border",
                        )}
                      >
                        <span
                          className="size-5 rounded-full"
                          style={{ background: item.accent }}
                        />
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{previewTheme.name}</span> · 20 ta tema
                  </p>
                </fieldset>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                  <p className="min-w-0 text-[11px] text-muted-foreground">
                    Tanlovlar brauzerda eslab qolinadi.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={resetExportSettings}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" /> Tiklash
                  </button>
                </div>
              </div>
            </section>

            <section
              id="qoshimcha-sozlamalar"
              className="panel rounded-2xl px-4 py-3"
              aria-label="Qo‘shimcha sozlamalar"
            >
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Qo‘shimcha sozlamalar
              </p>
              <div className="mt-1 divide-y divide-border">
                {extraSections.filter((section) => section.ready || hasProject).map((section) => {
                  const open = openSection === section.id;
                  return (
                    <div key={section.id} className="py-1">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenSection(open ? null : section.id)}
                        className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-medium"
                      >
                        <span className="min-w-0">
                          <span className="block">{section.label}</span>
                          <span className="block truncate text-xs font-normal text-muted-foreground">
                            {section.summary}
                          </span>
                        </span>
                        <ChevronDown
                          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
                          aria-hidden="true"
                        />
                      </button>
                      {open && <div className="pb-4">{section.render()}</div>}
                    </div>
                  );
                })}
              </div>
            </section>

            {phase.kind !== "error" && (
              <section className="panel sticky bottom-3 z-20 rounded-2xl p-3">
                {result && resultNeedsRender && (
                  <p role="status" aria-live="polite" className="mb-2 text-center text-xs text-muted-foreground">
                    Sozlamalar o‘zgardi. Qayta yaratish kerak.
                  </p>
                )}
                <GlassButton
                  material="tinted"
                  size="lg"
                  disabled={busy || librarySaving}
                  onClick={() => {
                    if (currentProject) void render(currentProject, quality, theme);
                  }}
                  className="btn-primary w-full rounded-xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="size-4" aria-hidden="true" />
                  )}
                  {busy ? "Video yaratilmoqda…" : result ? "Qayta yaratish" : "Videoni yaratish"}
                </GlassButton>
              </section>
            )}
          </div>
        </div>
      )}

      {stage === "upload" && stepIndex >= 0 && (phase.kind === "working" || phase.kind === "error") && (
        <section className="panel rounded-2xl p-4" aria-live="polite">
          <ol className="flex flex-col gap-3">
            {STEPS.slice(0, 2).map((step, index) => {
              const failed = phase.kind === "error" && index === stepIndex;
              const active = phase.kind === "working" && index === stepIndex;
              const done = index < stepIndex;
              return (
                <li key={step.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-full border",
                      done && "border-transparent bg-success text-background",
                      active && "border-primary text-primary",
                      failed && "border-destructive text-destructive",
                      !done && !active && !failed && "text-muted-foreground",
                    )}
                  >
                    {done ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : active ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : failed ? (
                      <TriangleAlert className="size-4" aria-hidden="true" />
                    ) : (
                      <span className="font-mono text-xs">{index + 1}</span>
                    )}
                  </span>
                  <span className={cn("truncate text-sm", active || failed ? "font-medium" : "text-muted-foreground")}>
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
          {phase.kind === "error" && (
            <div role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
              <p className="text-sm font-medium">{phase.message}</p>
              {phase.detail && (
                <p className="mt-2 font-mono text-xs break-words text-muted-foreground">Tafsilot: {phase.detail}</p>
              )}
            </div>
          )}
        </section>
      )}

      {stage === "result" && !result && (phase.kind === "working" || phase.kind === "error") && (
        <section className="panel rounded-2xl p-4" aria-live="polite">
          {phase.kind === "working" && (
            <div>
              <p className="text-sm font-medium">Video yaratilmoqda…</p>
              <div
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Video tayyorlanishi"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(phase.progress * 100)}
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${phase.progress * 100}%` }} />
              </div>
              <p className="mt-2 text-right font-mono text-xs text-muted-foreground">
                {Math.round(phase.progress * 100)}%
              </p>
            </div>
          )}
          {phase.kind === "error" && (
            <div role="alert">
              <p className="text-sm font-medium">{phase.message}</p>
              {phase.detail && (
                <p className="mt-2 font-mono text-xs break-words text-muted-foreground">Tafsilot: {phase.detail}</p>
              )}
              {project.current && (
                <button
                  type="button"
                  onClick={() => {
                    if (project.current) void render(project.current, quality, theme);
                  }}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium"
                >
                  <RefreshCw className="size-4" aria-hidden="true" /> Qayta urinish
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {stage === "result" && result && resultDimensions && (
        <section className="panel rounded-2xl p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold">Natija</p>
            <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-medium text-success">Tayyor</span>
          </div>
          <div
            className="mx-auto mt-3 grid max-w-full place-items-center overflow-hidden"
            style={{
              aspectRatio: `${resultDimensions.width} / ${resultDimensions.height}`,
              width: "100%",
              maxWidth: previewFrame(
                EXPORT_LAYOUTS.find((preset) => preset.id === result.layout) ?? selectedLayout,
              ).maxWidth,
            }}
          >
            <video
              src={result.url}
              controls
              playsInline
              preload="metadata"
              aria-label="Tayyor video"
              className="size-full object-contain"
            />
          </div>
          <p className="mt-3 truncate text-sm font-semibold">{result.fileName}</p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">
            {resultDimensions.width}×{resultDimensions.height} · {result.sizeMb} MB
          </p>
          {resultNeedsRender && !busy && (
            <div className="mt-3 rounded-xl border border-border p-3" role="status" aria-live="polite">
              <p className="text-xs text-muted-foreground">
                Sozlamalar o‘zgardi. Natijani yangilash uchun qayta yarating.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (currentProject) void render(currentProject, quality, theme);
                }}
                className="btn-primary mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                <RefreshCw className="size-4" aria-hidden="true" /> Qayta yaratish
              </button>
            </div>
          )}
          {phase.kind === "working" && phase.step === "render" && (
            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Video qayta tayyorlanishi"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(phase.progress * 100)}
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${phase.progress * 100}%` }} />
            </div>
          )}
          {phase.kind === "error" && phase.step === "render" && (
            <div role="alert" className="mt-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3">
              <p className="text-sm font-medium">{phase.message}</p>
              {phase.detail && (
                <p className="mt-1 font-mono text-xs break-words text-muted-foreground">Tafsilot: {phase.detail}</p>
              )}
            </div>
          )}
          <GlassButton
            asChild
            material="tinted"
            size="lg"
            className="btn-primary mt-4 w-full rounded-xl px-4 text-base font-semibold"
          >
            <a href={result.url} download={result.fileName} className="justify-center">
              <Download className="size-5" aria-hidden="true" /> MP4 yuklab olish
            </a>
          </GlassButton>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {initData
              ? "Tayyor video bot chatiga avtomatik yuboriladi; yuborish holati quyida ko‘rinadi."
              : "Video siz yuklagan musiqa bilan birga saqlanadi."}
          </p>
          {renderLibraryMessage && (
            <p role="status" aria-live="polite" className="mt-2 text-center text-xs text-muted-foreground">
              {renderLibraryMessage}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={sourceUrl.current ?? undefined}
              download={result.sourceFileName}
              className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-medium transition hover:bg-accent"
            >
              <Download className="size-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">Asl audio</span>
            </a>
            {initData ? (
              <button
                type="button"
                disabled={bot.kind === "sending"}
                onClick={() => void sendToBot(result, initData)}
                className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
              >
                {bot.kind === "sending" ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                ) : bot.kind === "sent" ? (
                  <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <Send className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {bot.kind === "sending"
                    ? "Yuborilmoqda…"
                    : bot.kind === "sent"
                      ? "Yana yuborish"
                      : "Telegramga yuborish"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => goToStage("style")}
                className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-medium transition hover:bg-accent disabled:opacity-60"
              >
                <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">Sozlamalar</span>
              </button>
            )}
          </div>
          {initData && bot.kind === "error" && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {bot.message}
              {bot.detail && <span className="block font-mono text-muted-foreground">Tafsilot: {bot.detail}</span>}
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={startNewSong}
            className="mt-3 w-full rounded-xl px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-60"
          >
            Yangi qo‘shiq
          </button>
        </section>
      )}

      {stage === "result" && !result && !busy && phase.kind !== "error" && (
        <section className="panel rounded-2xl p-6 text-center">
          <p className="text-sm font-semibold">Hali video yaratilmagan</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Uslubni tanlab, “Videoni yaratish” tugmasini bosing.
          </p>
          <button
            type="button"
            onClick={() => goToStage("style")}
            className="btn-primary mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold"
          >
            Uslubga o‘tish
          </button>
        </section>
      )}

    </div>
  );
}
