import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  Download,
  Film,
  ImagePlus,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  cleanupSavedStudioProjectAssets,
  createMediaUpload,
  createSavedProjectAssetUploadPath,
  deleteTempMedia,
  saveSavedStudioTextVideo,
  transcribeAudio,
} from "@/lib/studio.functions";
import { getStudioLibraryToken, MAX_SAVED_RENDER_VIDEO_BYTES } from "@/lib/studio/saved-projects";
import { studioStatusQuery } from "@/lib/studio/status-query";
import {
  CAPTION_STYLE_COUNTS,
  CAPTION_STYLE_PRESETS,
  CAPTION_STYLE_SOURCES,
  type CaptionStyleEffect,
  type CaptionStylePreset,
  type CaptionStyleSource,
} from "@/lib/studio/caption-style-catalog";
import { getLayoutDimensions, EXPORT_LAYOUTS, type ExportLayoutId } from "@/lib/studio/layouts";
import { getQuality, QUALITY_PRESETS, type QualityId } from "@/lib/studio/quality";
import { getRenderVideoBitrate } from "@/lib/studio/render-limits";
import { buildTimedCaptions, getActiveTimedCaption, type TimedWord } from "@/lib/studio/timed-captions";
import { cn } from "@/lib/utils";

type TextBackground =
  | { kind: "image"; file: File; image: HTMLImageElement; url: string }
  | { kind: "video"; file: File; url: string };
type ExportState =
  | { kind: "idle" }
  | { kind: "rendering"; progress: number }
  | { kind: "error"; message: string; detail: string | null };
type TextResult = {
  id: string;
  url: string;
  blob: Blob;
  fileName: string;
  sizeMb: string;
  width: number;
  height: number;
};
type TextSoundtrack = { file: File; audio: AudioBuffer };
type LibraryState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string };
type TextFlowStage = "upload" | "style" | "result";

const TEXT_FLOW_STAGES: { id: TextFlowStage; label: string }[] = [
  { id: "upload", label: "Yuklash" },
  { id: "style", label: "Uslub" },
  { id: "result", label: "Natija" },
];

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 49 * 1024 * 1024;
const MAX_BACKGROUND_PIXELS = 40_000_000;
const MAX_AUDIO_SOURCE_BYTES = 300 * 1024 * 1024;
const MULTIPART_UPLOAD_THRESHOLD_BYTES = 16 * 1024 * 1024;
const TEXT_LIMIT = 700;
const SOURCE_COUNT: Record<CaptionStyleSource, number> = {
  captioncat: CAPTION_STYLE_COUNTS.captioncat,
  "remotion-captioneer": CAPTION_STYLE_COUNTS["remotion-captioneer"],
  tscaps: CAPTION_STYLE_COUNTS.tscaps,
};

function getBackgroundKind(file: File): "image" | "video" | null {
  const type = file.type.toLowerCase();
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (type.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(extension ?? "")) {
    return "image";
  }
  if (type.startsWith("video/") || ["mp4", "webm", "mov", "m4v"].includes(extension ?? "")) {
    return "video";
  }
  return null;
}

function getDefaultTextPosition(style: CaptionStylePreset): { x: number; y: number } {
  return {
    x: 50,
    y: style.position === "top" ? 22 : style.position === "center" ? 50 : 76,
  };
}

async function loadBackgroundVideoMetadata(url: string): Promise<void> {
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise<void>((resolve, reject) => {
      let timeoutId: number | null = null;
      const cleanup = () => {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        video.removeEventListener("loadedmetadata", onLoaded);
        video.removeEventListener("error", onError);
      };
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error("Videoni ochib bo‘lmadi. MP4 yoki WebM tanlang."));
      };

      video.addEventListener("loadedmetadata", onLoaded, { once: true });
      video.addEventListener("error", onError, { once: true });
      timeoutId = window.setTimeout(() => {
        cleanup();
        reject(new Error("Video ma’lumotlari yuklanmadi. Boshqa MP4 yoki WebM tanlang."));
      }, 15_000);
      video.src = url;
      video.load();
    });
    if (!video.videoWidth || !video.videoHeight || video.videoWidth * video.videoHeight > MAX_BACKGROUND_PIXELS) {
      throw new Error("Video o‘lchami qo‘llab-quvvatlanmaydi. Kichikroq video tanlang.");
    }
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

function getCaptionPlateStyle(effect: CaptionStyleEffect, preset: CaptionStylePreset): CSSProperties {
  const base: CSSProperties = {
    display: "inline-block",
    padding: "0.24em 0.5em",
    borderRadius: "0.32em",
  };
  if (effect === "pill") {
    return { ...base, backgroundColor: preset.plateColor, borderRadius: "999px" };
  }
  if (effect === "sticker") {
    return {
      ...base,
      color: "#181818",
      backgroundColor: "#fffdf7",
      border: `0.08em solid ${preset.accentColor}`,
      borderRadius: "0.55em",
      boxShadow: "0 3px 0 rgba(0,0,0,0.45)",
    };
  }
  if (effect === "comic") {
    return {
      ...base,
      color: "#111111",
      backgroundColor: preset.accentColor,
      border: "0.07em solid #101114",
      borderRadius: "0.12em",
      boxShadow: "0.12em 0.12em 0 #fffdf7",
    };
  }
  if (effect === "marker") {
    return {
      ...base,
      color: "#111111",
      backgroundColor: preset.accentColor,
      borderRadius: "0.12em",
      boxShadow: "0 0.12em 0 rgba(0,0,0,0.28)",
    };
  }
  if (effect === "terminal") {
    return {
      ...base,
      backgroundColor: preset.plateColor,
      border: `1px solid ${preset.accentColor}`,
      borderRadius: "0.28em",
      boxShadow: `0 0 1em ${preset.accentColor}44`,
    };
  }
  return {};
}

function getCaptionTextStyle(preset: CaptionStylePreset): CSSProperties {
  const color = preset.effect === "comic" || preset.effect === "marker" ? "#111111" : preset.textColor;
  const textStyle: CSSProperties = {
    color,
    fontFamily: preset.fontFamily,
    fontWeight: preset.fontWeight,
    fontStyle: preset.italic ? "italic" : "normal",
    textTransform: preset.uppercase ? "uppercase" : "none",
    letterSpacing: preset.uppercase ? "0.025em" : "normal",
    lineHeight: 1.1,
    textAlign: preset.alignment,
  };
  if (preset.effect === "outline") {
    textStyle.WebkitTextStroke = `1.1px ${preset.accentColor}`;
    textStyle.paintOrder = "stroke";
    textStyle.textShadow = `0 2px 6px rgba(0,0,0,0.8)`;
  } else if (preset.effect === "glow") {
    textStyle.textShadow = `0 0 0.22em ${preset.accentColor}, 0 0 0.65em ${preset.accentColor}88`;
  } else if (preset.effect === "gradient") {
    textStyle.backgroundImage = `linear-gradient(90deg, ${preset.accentColor}, #fffdf7, ${preset.accentColor})`;
    textStyle.backgroundClip = "text";
    textStyle.WebkitBackgroundClip = "text";
    textStyle.color = "transparent";
  } else {
    textStyle.textShadow = "0 2px 10px rgba(0,0,0,0.88)";
  }
  return textStyle;
}

function getFileSafeName(text: string, styleId: string): string {
  const title = text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const styleName = styleId.split(":").at(-1) ?? "caption";
  return `${title || styleName}-justcup.mp4`;
}

export function TextStudio() {
  const queryClient = useQueryClient();
  const createUploadFn = useServerFn(createMediaUpload);
  const deleteTempMediaFn = useServerFn(deleteTempMedia);
  const transcribeFn = useServerFn(transcribeAudio);
  const createAssetPathFn = useServerFn(createSavedProjectAssetUploadPath);
  const saveTextVideoFn = useServerFn(saveSavedStudioTextVideo);
  const cleanupAssetsFn = useServerFn(cleanupSavedStudioProjectAssets);
  const [text, setText] = useState("");
  const [timedWords, setTimedWords] = useState<TimedWord[]>([]);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [background, setBackground] = useState<TextBackground | null>(null);
  const [backgroundLoading, setBackgroundLoading] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const [soundtrack, setSoundtrack] = useState<TextSoundtrack | null>(null);
  const [soundtrackLoading, setSoundtrackLoading] = useState(false);
  const [soundtrackError, setSoundtrackError] = useState<string | null>(null);
  const [libraryState, setLibraryState] = useState<LibraryState>({ kind: "idle" });
  const [flowStage, setFlowStage] = useState<TextFlowStage>("upload");
  const [selectedStyleId, setSelectedStyleId] = useState("remotion-captioneer:preset:tiktok");
  const [activeSource, setActiveSource] = useState<CaptionStyleSource | "all">("all");
  const [styleSearch, setStyleSearch] = useState("");
  const [quality, setQuality] = useState<QualityId>("1080p");
  const [layout, setLayout] = useState<ExportLayoutId>("vertical");
  const [textSize, setTextSize] = useState(100);
  const [duration, setDuration] = useState(8);
  const [positionOverride, setPositionOverride] = useState<{ x: number; y: number } | null>(null);
  const [exportState, setExportState] = useState<ExportState>({ kind: "idle" });
  const [result, setResult] = useState<TextResult | null>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const soundtrackInputRef = useRef<HTMLInputElement>(null);
  const backgroundVideoRef = useRef<HTMLVideoElement>(null);
  const previewAudioContextRef = useRef<AudioContext | null>(null);
  const previewAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewStartedAtRef = useRef(0);
  const previewOffsetRef = useRef(0);
  const flowTopRef = useRef<HTMLElementTagNameMap["section"]>(null);
  const backgroundUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const selectedStyle =
    CAPTION_STYLE_PRESETS.find((preset) => preset.id === selectedStyleId) ?? CAPTION_STYLE_PRESETS[0]!;
  const textPosition = positionOverride ?? getDefaultTextPosition(selectedStyle);
  const maximumDuration = Math.max(30, Math.ceil(soundtrack?.audio.duration ?? 0));
  const settingsLocked = exportState.kind === "rendering" || libraryState.kind === "saving";
  const activeStageIndex = Math.max(0, TEXT_FLOW_STAGES.findIndex((step) => step.id === flowStage));
  const resultStageAvailable = result !== null;
  const filteredStyles = CAPTION_STYLE_PRESETS.filter((preset) => {
    const matchesSource = activeSource === "all" || preset.source === activeSource;
    const query = styleSearch.trim().toLocaleLowerCase();
    const matchesSearch =
      !query || `${preset.name} ${preset.sourceLabel} ${preset.id}`.toLocaleLowerCase().includes(query);
    return matchesSource && matchesSearch;
  });
  const dimensions = getLayoutDimensions(getQuality(quality), layout);
  const previewTextStyle = getCaptionTextStyle(selectedStyle);
  const captionPlateStyle = getCaptionPlateStyle(selectedStyle.effect, selectedStyle);
  const timedCaptions = buildTimedCaptions(text, timedWords, duration);
  const activeCaption = getActiveTimedCaption(timedCaptions, previewTime);

  useEffect(
    () => () => {
      if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      const source = previewAudioSourceRef.current;
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // The preview source can finish as the component unmounts.
        }
        source.disconnect();
      }
      const context = previewAudioContextRef.current;
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    if (!previewPlaying) return;
    const timer = window.setInterval(() => {
      const context = previewAudioContextRef.current;
      if (!context || !previewAudioSourceRef.current) return;
      const nextTime = previewOffsetRef.current + context.currentTime - previewStartedAtRef.current;
      setPreviewTime(Math.min(duration, nextTime));
    }, 60);
    return () => window.clearInterval(timer);
  }, [duration, previewPlaying]);

  function clearResult() {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = null;
    setResult(null);
    setExportState({ kind: "idle" });
    setLibraryState({ kind: "idle" });
  }

  function stopAudioPreview(resetTime = false): void {
    const context = previewAudioContextRef.current;
    const source = previewAudioSourceRef.current;
    let nextTime = previewOffsetRef.current;
    if (source) {
      if (context) nextTime += context.currentTime - previewStartedAtRef.current;
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source can finish between a playback tick and a pause action.
      }
      source.disconnect();
      previewAudioSourceRef.current = null;
    }
    previewOffsetRef.current = resetTime ? 0 : nextTime;
    setPreviewTime(resetTime ? 0 : nextTime);
    setPreviewPlaying(false);
  }

  async function toggleAudioPreview(): Promise<void> {
    if (previewPlaying) {
      stopAudioPreview();
      return;
    }
    if (!soundtrack) return;

    const clipEnd = Math.min(duration, soundtrack.audio.duration);
    const startAt = previewTime >= clipEnd ? 0 : Math.max(0, previewTime);
    try {
      const context = previewAudioContextRef.current ?? new AudioContext();
      previewAudioContextRef.current = context;
      await context.resume();
      const source = context.createBufferSource();
      source.buffer = soundtrack.audio;
      source.connect(context.destination);
      previewOffsetRef.current = startAt;
      previewStartedAtRef.current = context.currentTime;
      source.onended = () => {
        if (previewAudioSourceRef.current !== source) return;
        source.disconnect();
        previewAudioSourceRef.current = null;
        previewOffsetRef.current = clipEnd;
        setPreviewTime(clipEnd);
        setPreviewPlaying(false);
      };
      source.start(0, startAt, Math.max(0.01, clipEnd - startAt));
      previewAudioSourceRef.current = source;
      setPreviewTime(startAt);
      setPreviewPlaying(true);
    } catch (error) {
      setSoundtrackError(error instanceof Error ? error.message : "Ovozni tinglab bo‘lmadi.");
    }
  }

  function goToStage(next: TextFlowStage): void {
    if (next === "result" && !resultStageAvailable) return;
    setFlowStage(next);
    requestAnimationFrame(() => flowTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function chooseBackground(file: File): Promise<void> {
    setBackgroundError(null);
    const kind = getBackgroundKind(file);
    if (!kind) {
      setBackgroundError("Rasm yoki video faylini tanlang.");
      return;
    }
    if (kind === "image" && file.size > MAX_IMAGE_BYTES) {
      setBackgroundError("Rasm hajmi 20 MB dan oshmasin.");
      return;
    }
    if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
      setBackgroundError("Fon videosi 49 MB dan kichik bo‘lishi kerak.");
      return;
    }

    setBackgroundLoading(true);
    const url = URL.createObjectURL(file);
    try {
      let nextBackground: TextBackground;
      if (kind === "image") {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("Rasmni ochib bo‘lmadi."));
          image.src = url;
        });
        if (image.naturalWidth * image.naturalHeight > MAX_BACKGROUND_PIXELS) {
          throw new Error("Rasm o‘lchami juda katta. Kichikroq rasm tanlang.");
        }
        nextBackground = { kind, file, image, url };
      } else {
        await loadBackgroundVideoMetadata(url);
        nextBackground = { kind, file, url };
      }
      const previewVideo = backgroundVideoRef.current;
      if (previewVideo) {
        previewVideo.pause();
        previewVideo.removeAttribute("src");
        previewVideo.load();
      }
      if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
      backgroundUrlRef.current = url;
      clearResult();
      setBackground(nextBackground);
    } catch (error) {
      URL.revokeObjectURL(url);
      setBackgroundError(error instanceof Error ? error.message : "Fon faylini ochib bo‘lmadi.");
    } finally {
      setBackgroundLoading(false);
    }
  }

  function removeBackground() {
    const previewVideo = backgroundVideoRef.current;
    if (previewVideo) {
      previewVideo.pause();
      previewVideo.removeAttribute("src");
      previewVideo.load();
    }
    if (backgroundUrlRef.current) URL.revokeObjectURL(backgroundUrlRef.current);
    backgroundUrlRef.current = null;
    setBackground(null);
    setBackgroundError(null);
    clearResult();
  }

  async function transcribeSoundtrack(audio: AudioBuffer): Promise<void> {
    setSoundtrackError(null);
    let temporaryPath: string | null = null;
    try {
      const { toSpeechWav } = await import("@/lib/studio/audio");
      const speech = await toSpeechWav(audio);
      const speechFile = new File([speech], "audio.wav", { type: "audio/wav" });
      const ticket = await createUploadFn({
        data: {
          kind: "audio",
          fileName: speechFile.name,
          contentType: speechFile.type,
          size: speechFile.size,
        },
      });
      temporaryPath = ticket.path;
      const uploadResponse = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": speechFile.type },
        body: speechFile,
      });
      if (!uploadResponse.ok) {
        const detail = (await uploadResponse.text().catch(() => "")).slice(0, 200);
        throw new Error(`Qo‘shiqni tahlil uchun yuborib bo‘lmadi: ${detail || `HTTP ${uploadResponse.status}`}`);
      }

      const response = await transcribeFn({ data: { path: ticket.path, language: "auto" } });
      void queryClient.invalidateQueries({ queryKey: studioStatusQuery.queryKey });
      if (!response.ok) {
        throw new Error(response.detail ? `${response.error} ${response.detail}` : response.error);
      }
      const transcript = response.words
        .map((word) => word.text)
        .join(" ")
        .replace(/\s+([,.;!?…])/gu, "$1")
        .trim();
      if (!transcript) throw new Error("Qo‘shiqda so‘z topilmadi.");
      const visibleTranscript = transcript.slice(0, TEXT_LIMIT);
      const visibleWordCount = visibleTranscript.split(/\s+/u).filter(Boolean).length;
      setTimedWords(response.words.slice(0, visibleWordCount));
      const firstWordTime = response.words[0]?.start ?? 0;
      setPreviewTime(firstWordTime);
      previewOffsetRef.current = firstWordTime;
      setText(visibleTranscript);
    } catch (error) {
      setSoundtrackError(error instanceof Error ? error.message : "Qo‘shiq matnini aniqlab bo‘lmadi.");
    } finally {
      if (temporaryPath) await deleteTempMediaFn({ data: { path: temporaryPath } }).catch(() => undefined);
    }
  }

  async function chooseSoundtrack(file: File): Promise<void> {
    setSoundtrackError(null);
    const type = file.type.toLowerCase();
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    const supportedExtension = ["mp3", "m4a", "wav", "ogg", "aac", "flac", "mp4", "mov", "webm", "m4v"];
    if (!type.startsWith("audio/") && !type.startsWith("video/") && !supportedExtension.includes(extension ?? "")) {
      setSoundtrackError("Audio yoki ovozli video faylini tanlang.");
      return;
    }
    if (file.size > MAX_AUDIO_SOURCE_BYTES) {
      setSoundtrackError("Audio yoki video fayl 300 MB dan kichik bo‘lishi kerak.");
      return;
    }

    stopAudioPreview(true);
    setTimedWords([]);
    setSoundtrackLoading(true);
    setSoundtrack(null);
    setText("");
    setDuration(8);
    clearResult();
    try {
      const { decodeAudio } = await import("@/lib/studio/audio");
      const audio = await decodeAudio(file);
      setSoundtrack({ file, audio });
      setDuration(Math.max(2, Math.ceil(audio.duration)));
      await transcribeSoundtrack(audio);
    } catch (error) {
      setSoundtrackError(error instanceof Error ? error.message : "Fayldagi ovozni o‘qib bo‘lmadi.");
    } finally {
      setSoundtrackLoading(false);
    }
  }

  async function retrySoundtrackTranscription(): Promise<void> {
    if (!soundtrack || soundtrackLoading) return;
    stopAudioPreview(true);
    setTimedWords([]);
    setSoundtrackLoading(true);
    setText("");
    try {
      await transcribeSoundtrack(soundtrack.audio);
    } finally {
      setSoundtrackLoading(false);
    }
  }

  function removeSoundtrack() {
    stopAudioPreview(true);
    setTimedWords([]);
    setSoundtrack(null);
    setSoundtrackError(null);
    setDuration((current) => Math.min(30, current));
    clearResult();
  }

  async function saveTextResultToLibrary(video: TextResult): Promise<void> {
    setLibraryState({ kind: "saving" });
    let uploadedPath: string | null = null;
    let ownerToken: string | null = null;
    const id = video.id;
    const file = new File([video.blob], video.fileName, { type: "video/mp4" });

    try {
      ownerToken = getStudioLibraryToken(window.localStorage);
      if (file.size > MAX_SAVED_RENDER_VIDEO_BYTES) {
        throw new Error("Yaratilgan MP4 300 MB dan kichik bo‘lishi kerak.");
      }
      const uploadData = {
        ownerToken,
        id,
        asset: "render" as const,
        kind: "video" as const,
        fileName: file.name.slice(0, 160),
        contentType: "video/mp4",
        size: file.size,
      };
      const ticket = await createAssetPathFn({ data: uploadData });
      uploadedPath = ticket.path;
      const { uploadPresigned } = await import("@vercel/blob/client");
      await uploadPresigned(ticket.path, file, {
        access: "private",
        contentType: "video/mp4",
        multipart: file.size >= MULTIPART_UPLOAD_THRESHOLD_BYTES,
        handleUploadUrl: "/api/studio/project-asset-upload",
        clientPayload: JSON.stringify(uploadData),
      });
      const title = text.trim().replace(/\s+/g, " ").slice(0, 100) || "Matnli video";
      await saveTextVideoFn({
        data: { ownerToken, id, title, path: ticket.path, fileName: file.name, size: file.size },
      });
      setLibraryState({ kind: "saved" });
    } catch (error) {
      if (uploadedPath && ownerToken) {
        await cleanupAssetsFn({ data: { ownerToken, id, paths: [uploadedPath] } }).catch(() => undefined);
      }
      setLibraryState({
        kind: "error",
        message: error instanceof Error ? error.message : "Video kutubxonaga saqlanmadi.",
      });
    }
  }

  async function createVideo(): Promise<void> {
    if (!text.trim() || !soundtrack || exportState.kind === "rendering") return;
    clearResult();
    setExportState({ kind: "rendering", progress: 0 });
    const renderBackgroundVideo = background?.kind === "video" ? backgroundVideoRef.current : null;
    try {
      const { renderTextVideo } = await import("@/lib/studio/render");
      const blob = await renderTextVideo({
        text: text.trim(),
        captions: timedCaptions,
        width: dimensions.width,
        height: dimensions.height,
        duration,
        bitrate: getRenderVideoBitrate(getQuality(quality), duration),
        style: selectedStyle,
        textSize,
        position: textPosition,
        audio: soundtrack?.audio ?? null,
        backgroundImage: background?.kind === "image" ? background.image : null,
        backgroundVideo: renderBackgroundVideo,
        onProgress: (progress) => setExportState({ kind: "rendering", progress }),
      });
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      const nextResult = {
        id: crypto.randomUUID(),
        url,
        blob,
        fileName: getFileSafeName(text, selectedStyle.id),
        sizeMb: (blob.size / 1_048_576).toFixed(1),
        width: dimensions.width,
        height: dimensions.height,
      };
      setResult(nextResult);
      setExportState({ kind: "idle" });
      setFlowStage("result");
      requestAnimationFrame(() => flowTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      await saveTextResultToLibrary(nextResult);
    } catch (error) {
      setExportState({
        kind: "error",
        message: error instanceof Error ? error.message : "Videoni yaratib bo‘lmadi.",
        detail: error instanceof Error && "detail" in error ? String(error.detail ?? "") || null : null,
      });
    } finally {
      if (renderBackgroundVideo) void renderBackgroundVideo.play().catch(() => undefined);
    }
  }

  function renderSoundtrackSection() {
    return (
      <section className="panel rounded-2xl p-4">
        <input
          ref={soundtrackInputRef}
          type="file"
          accept="audio/*,video/*,.mp3,.m4a,.wav,.ogg,.aac,.flac,.mp4,.mov,.webm,.m4v"
          className="sr-only"
          aria-label="Matnli videoga qo‘shiladigan ovoz"
          disabled={soundtrackLoading || settingsLocked}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void chooseSoundtrack(file);
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Qo‘shiq yoki video ovozi</h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {soundtrackLoading
                ? "Qo‘shiq yuklanmoqda va matn aniqlanmoqda…"
                : soundtrack
                  ? `${soundtrack.file.name} · ${soundtrack.audio.duration.toFixed(1)} s`
                  : "Avval MP3 yoki ovozli video yuklang"}
            </p>
          </div>
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Music2 className="size-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={soundtrackLoading || settingsLocked}
            onClick={() => soundtrackInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
          >
            <UploadCloud className="size-3.5" aria-hidden="true" />
            {soundtrack ? "Ovoz faylini almashtirish" : "Qo‘shiq yoki video tanlash"}
          </button>
          {soundtrack && (
            <button
              type="button"
              disabled={settingsLocked}
              onClick={removeSoundtrack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
            >
              <Trash2 className="size-3.5" aria-hidden="true" /> Olib tashlash
            </button>
          )}
        </div>
        {soundtrack && !soundtrackLoading && text.trim() && (
          <div className="mt-3 rounded-xl border border-border bg-background/35 p-3">
            <p className="text-xs font-medium">Aniqlangan matn</p>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{text}</p>
            <p className="mt-2 text-[10px] text-muted-foreground">Uslub bosqichida matnni tahrirlashingiz mumkin.</p>
          </div>
        )}
        {soundtrack && soundtrackError && !soundtrackLoading && (
          <button
            type="button"
            onClick={() => void retrySoundtrackTranscription()}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-4"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" /> Matnni qayta aniqlash
          </button>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Video faylining faqat ovozi olinadi. Davomiylikni ovoz uzunligiga moslang; qisqa video oxirida jimlik qo‘shiladi.
        </p>
        {soundtrackError && <p role="alert" className="mt-2 text-sm text-destructive">{soundtrackError}</p>}
      </section>
    );
  }

  function renderBackgroundSection() {
    return (
      <section className="panel rounded-2xl p-4">
        <input
          ref={backgroundInputRef}
          type="file"
          accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
          className="sr-only"
          aria-label="Video foni uchun rasm yoki video"
          disabled={backgroundLoading || settingsLocked}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void chooseBackground(file);
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Fon</h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {backgroundLoading
                ? "Fon yuklanmoqda…"
                : background?.file.name ?? "Rasm yoki video qo‘shing · ixtiyoriy"}
            </p>
          </div>
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            {background?.kind === "video" ? <Film className="size-4" aria-hidden="true" /> : <ImagePlus className="size-4" aria-hidden="true" />}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={backgroundLoading || settingsLocked}
            onClick={() => backgroundInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
          >
            <UploadCloud className="size-3.5" aria-hidden="true" />
            {background ? "Fon faylini almashtirish" : "Rasm yoki video tanlash"}
          </button>
          {background && (
            <button
              type="button"
              disabled={settingsLocked}
              onClick={removeBackground}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
            >
              <Trash2 className="size-3.5" aria-hidden="true" /> Olib tashlash
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Rasm 20 MB, video 49 MB gacha.</p>
        {backgroundError && <p role="alert" className="mt-2 text-sm text-destructive">{backgroundError}</p>}
      </section>
    );
  }

  return (
    <section ref={flowTopRef} className="flex flex-col gap-4" aria-label="Subtitrli Video">
      <nav aria-label="Subtitrli Video bosqichlari" className="grid grid-cols-3 gap-2">
        {TEXT_FLOW_STAGES.map((item, index) => {
          const locked = (item.id === "style" && !soundtrack) || (item.id === "result" && !resultStageAvailable);
          const state = index < activeStageIndex ? "done" : index === activeStageIndex ? "active" : "todo";
          return (
            <button
              key={item.id}
              type="button"
              disabled={settingsLocked || backgroundLoading || soundtrackLoading || locked}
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
              <span className={cn("truncate text-sm font-semibold", state === "active" ? "text-foreground" : "text-muted-foreground")}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {flowStage === "upload" && (
        <div className="flex flex-col gap-4">
          {renderSoundtrackSection()}
          {renderBackgroundSection()}
          <button
            type="button"
            disabled={!soundtrack || backgroundLoading || soundtrackLoading || settingsLocked}
            onClick={() => goToStage("style")}
            className="btn-primary w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            Uslub va matnni sozlashga o‘tish
          </button>
        </div>
      )}

      {flowStage === "style" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
        <section className="panel rounded-2xl p-4 lg:sticky lg:top-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Jonli ko‘rinish</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{dimensions.width}×{dimensions.height} · {layout === "vertical" ? "9:16" : layout === "square" ? "1:1" : "16:9"}</p>
            </div>
            <span className="rounded-full border border-border px-2.5 py-1 text-[10px] font-medium text-muted-foreground">
              {selectedStyle.sourceLabel} · {selectedStyle.name}
            </span>
          </div>
          <div
            className="relative mx-auto flex w-full max-w-[260px] overflow-hidden rounded-xl border border-white/10 bg-[#111318]"
            style={{ aspectRatio: `${dimensions.width} / ${dimensions.height}` }}
          >
            {background?.kind === "video" ? (
              <video
                ref={backgroundVideoRef}
                src={background.url}
                autoPlay
                loop
                muted
                playsInline
                preload="auto"
                onError={() => setBackgroundError("Fon videosini ochib bo‘lmadi. Boshqa MP4 yoki WebM tanlang.")}
                onLoadedData={() => setBackgroundError(null)}
                className="absolute inset-0 size-full object-cover"
              />
            ) : background?.kind === "image" ? (
              <img src={background.url} alt="" className="absolute inset-0 size-full object-cover" />
            ) : (
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(ellipse at 45% 28%, ${selectedStyle.accentColor}55, transparent 48%), linear-gradient(145deg, #1b1d24, #08090c 70%)`,
                }}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/10 to-black/55" />
            <div className="absolute inset-0 z-10">
              <p
                className="absolute w-[84%] -translate-x-1/2 -translate-y-1/2 whitespace-pre-wrap break-words"
                style={{
                  ...previewTextStyle,
                  left: `${textPosition.x}%`,
                  top: `${textPosition.y}%`,
                  margin: 0,
                  fontSize: `clamp(18px, ${4.2 * (textSize / 100)}vw, 34px)`,
                }}
              >
                <span style={{ ...captionPlateStyle, maxWidth: "100%", overflowWrap: "anywhere" }}>
                  {activeCaption?.text ?? (timedCaptions.length === 0 ? text.trim() || "Matningiz shu yerda ko‘rinadi" : "")}
                </span>
              </p>
            </div>
            {background && <span className="absolute right-2 top-2 z-20 rounded-md bg-black/50 px-2 py-1 text-[9px] text-white/75">{background.kind === "video" ? "VIDEO FON" : "RASM FON"}</span>}
          </div>

          <section className="mt-4 rounded-xl border border-border bg-background/35 p-3" aria-label="Audio bilan sinxron preview">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold">Audio bilan sinxron preview</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {previewTime.toFixed(1)} / {Math.min(duration, soundtrack?.audio.duration ?? duration).toFixed(1)} s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.01, Math.min(duration, soundtrack?.audio.duration ?? duration))}
              step={0.05}
              value={Math.min(previewTime, Math.max(0.01, Math.min(duration, soundtrack?.audio.duration ?? duration)))}
              disabled={!soundtrack || soundtrackLoading || settingsLocked}
              aria-label="Subtitr preview vaqtini tanlang"
              onChange={(event) => {
                if (previewPlaying) stopAudioPreview();
                const nextTime = Number(event.currentTarget.value);
                previewOffsetRef.current = nextTime;
                setPreviewTime(nextTime);
              }}
              className="mt-2 w-full accent-primary"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-[11px] text-muted-foreground">
                {activeCaption?.text ?? "Bu vaqtda matn ko‘rinmaydi"}
              </p>
              <button
                type="button"
                disabled={!soundtrack || soundtrackLoading || settingsLocked}
                onClick={() => void toggleAudioPreview()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
              >
                {previewPlaying ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
                {previewPlaying ? "To‘xtatish" : "Tinglash"}
              </button>
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">Preview va MP4 eksportida bir vaqtda ko‘pi bilan 4 ta so‘z chiqadi.</p>
          </section>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="min-w-0">
              <span className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Matn o‘lchami</span><span className="font-mono text-foreground">{textSize}%</span>
              </span>
              <input
                type="range"
                disabled={settingsLocked}
                min={70}
                max={150}
                step={5}
                value={textSize}
                aria-label="Matn o‘lchami"
                onChange={(event) => {
                  clearResult();
                  setTextSize(Number(event.currentTarget.value));
                }}
                className="w-full accent-primary"
              />
            </label>
            <label className="min-w-0">
              <span className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Davomiyligi</span><span className="font-mono text-foreground">{duration} s</span>
              </span>
              <input
                type="range"
                disabled={settingsLocked}
                min={2}
                max={maximumDuration}
                step={1}
                value={duration}
                aria-label="Video davomiyligi"
                onChange={(event) => {
                  stopAudioPreview(true);
                  clearResult();
                  setDuration(Number(event.currentTarget.value));
                }}
                className="w-full accent-primary"
              />
            </label>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="min-w-0">
              <span className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Gorizontal joylashuv</span><span className="font-mono text-foreground">{textPosition.x}%</span>
              </span>
              <input
                type="range"
                disabled={settingsLocked}
                min={0}
                max={100}
                step={1}
                value={textPosition.x}
                aria-label="Matnning gorizontal joylashuvi"
                onChange={(event) => {
                  clearResult();
                  setPositionOverride({ ...textPosition, x: Number(event.currentTarget.value) });
                }}
                className="w-full accent-primary"
              />
            </label>
            <label className="min-w-0">
              <span className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Vertikal joylashuv</span><span className="font-mono text-foreground">{textPosition.y}%</span>
              </span>
              <input
                type="range"
                disabled={settingsLocked}
                min={0}
                max={100}
                step={1}
                value={textPosition.y}
                aria-label="Matnning vertikal joylashuvi"
                onChange={(event) => {
                  clearResult();
                  setPositionOverride({ ...textPosition, y: Number(event.currentTarget.value) });
                }}
                className="w-full accent-primary"
              />
            </label>
          </div>
          <fieldset className="mt-4">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">Format</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
              {EXPORT_LAYOUTS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={settingsLocked}
                  aria-pressed={layout === option.id}
                  onClick={() => {
                    clearResult();
                    setLayout(option.id);
                  }}
                  className={cn(
                    "rounded-lg px-1.5 py-2 text-xs font-medium transition",
                    layout === option.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.ratio}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="mt-3">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">Eksport sifati</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/60 p-1">
              {QUALITY_PRESETS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={settingsLocked}
                  aria-pressed={quality === option.id}
                  onClick={() => {
                    clearResult();
                    setQuality(option.id);
                  }}
                  className={cn(
                    "rounded-lg px-1.5 py-2 text-xs font-medium transition",
                    quality === option.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
        </section>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="panel rounded-2xl p-4">
            <label htmlFor="free-text-caption" className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">Matn</span>
              <span className="font-mono text-[10px] text-muted-foreground">{text.length}/{TEXT_LIMIT}</span>
            </label>
            <textarea
              id="free-text-caption"
              value={text}
              maxLength={TEXT_LIMIT}
              disabled={settingsLocked}
              rows={4}
              placeholder="Videoda ko‘rinadigan matnni yozing…"
              onChange={(event) => {
                clearResult();
                setText(event.currentTarget.value);
              }}
              className="mt-3 w-full resize-y rounded-xl border border-border bg-background/70 px-3 py-3 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="mt-2 text-xs text-muted-foreground">Matnni xohlagan payt tahrirlang. Qator tashlash uchun Enter bosing.</p>
          </section>

          <section className="panel min-w-0 rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Caption uslublari</h2>
                <p className="mt-1 text-xs text-muted-foreground">{CAPTION_STYLE_PRESETS.length} uslub · uchta ochiq manbadan</p>
              </div>
              <span className="rounded-lg border border-border px-2 py-1 font-mono text-[10px] text-muted-foreground">
                {filteredStyles.length}
              </span>
            </div>
            <label className="relative mt-3 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={styleSearch}
                onChange={(event) => setStyleSearch(event.currentTarget.value)}
                placeholder="Uslub qidirish"
                aria-label="Caption uslublarini qidirish"
                className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <div className="mt-3 flex gap-1 overflow-x-auto pb-1" aria-label="Uslub manbasi">
              {CAPTION_STYLE_SOURCES.map((source) => (
                <button
                  key={source.id}
                  type="button"
                  aria-pressed={activeSource === source.id}
                  onClick={() => setActiveSource(source.id)}
                  className={cn(
                    "shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition",
                    activeSource === source.id ? "bg-primary text-primary-foreground" : "bg-muted/70 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {source.label}
                  {source.id !== "all" && <span className="ml-1 opacity-70">{SOURCE_COUNT[source.id]}</span>}
                </button>
              ))}
            </div>
            <div className="mt-3 grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3" role="group" aria-label="Caption uslubini tanlang">
              {filteredStyles.map((preset) => {
                const selected = selectedStyle.id === preset.id;
                const sampleStyle = getCaptionTextStyle(preset);
                const samplePlate = getCaptionPlateStyle(preset.effect, preset);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={settingsLocked}
                    aria-pressed={selected}
                    onClick={() => {
                      clearResult();
                      setSelectedStyleId(preset.id);
                    }}
                    className={cn(
                      "min-w-0 rounded-xl border p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected ? "border-primary bg-primary/10" : "border-border bg-background/35 hover:bg-accent/70",
                    )}
                  >
                    <span className="grid h-12 place-items-center overflow-hidden rounded-lg bg-[#111318] px-2 text-center">
                      <span className="line-clamp-2 max-w-full text-[11px] leading-tight" style={sampleStyle}>
                        <span style={samplePlate}>{preset.name}</span>
                      </span>
                    </span>
                    <span className="mt-2 block truncate text-xs font-medium">{preset.name}</span>
                    <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                      {preset.sourceLabel} · {preset.kind === "template" ? "shablon" : preset.kind === "animation" ? "animatsiya" : "preset"}
                    </span>
                  </button>
                );
              })}
              {filteredStyles.length === 0 && (
                <p className="col-span-full py-8 text-center text-sm text-muted-foreground">Mos uslub topilmadi.</p>
              )}
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
              Tanlangan uslubning ranglari va ko‘rinishi qo‘llanadi. Animatsiya uslublari matn blokiga mos kirish effektini ishlatadi.
            </p>
          </section>

          <section className="panel sticky bottom-3 z-20 rounded-2xl p-3">
            {exportState.kind === "rendering" && (
              <div className="mb-3" aria-live="polite">
                <div className="flex items-center justify-between text-xs">
                  <span>MP4 yaratilmoqda…</span>
                  <span className="font-mono text-muted-foreground">{Math.round(exportState.progress * 100)}%</span>
                </div>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Video tayyorlanishi"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(exportState.progress * 100)}
                >
                  <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${exportState.progress * 100}%` }} />
                </div>
              </div>
            )}
            {exportState.kind === "error" && (
              <div role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
                <p className="text-sm font-medium">{exportState.message}</p>
                {exportState.detail && <p className="mt-1 break-words font-mono text-[10px] text-muted-foreground">{exportState.detail}</p>}
              </div>
            )}
            <button
              type="button"
              disabled={!text.trim() || exportState.kind === "rendering" || backgroundLoading || soundtrackLoading || libraryState.kind === "saving"}
              onClick={() => void createVideo()}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={cn("size-4", exportState.kind === "rendering" && "animate-spin")} aria-hidden="true" />
              {exportState.kind === "rendering" ? "Video yaratilmoqda…" : "MP4 yaratish"}
            </button>
          </section>

        </div>
      </div>
      )}

      {flowStage === "result" && (
        <div className="flex flex-col gap-4">
          {result && (
            <section className="panel rounded-2xl p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">Tayyor video</h2>
                <span className="text-xs text-muted-foreground">{result.sizeMb} MB</span>
              </div>
              <div className="mx-auto mt-3 max-w-[260px] overflow-hidden rounded-xl bg-black" style={{ aspectRatio: `${result.width} / ${result.height}` }}>
                <video src={result.url} controls playsInline preload="metadata" className="size-full object-contain" aria-label="Tayyor matnli video" />
              </div>
              <p className="mt-3 truncate text-xs text-muted-foreground">{result.fileName}</p>
              <a
                href={result.url}
                download={result.fileName}
                className="btn-primary mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
              >
                <Download className="size-4" aria-hidden="true" /> MP4 yuklab olish
              </a>
              {libraryState.kind === "saving" && (
                <p role="status" className="mt-3 text-center text-xs text-muted-foreground">Video kutubxonaga saqlanmoqda…</p>
              )}
              {libraryState.kind === "saved" && (
                <p role="status" className="mt-3 flex items-center justify-center gap-1.5 text-xs text-success">
                  <Check className="size-3.5" aria-hidden="true" /> Matnli video kutubxonaga saqlandi.
                </p>
              )}
              {libraryState.kind === "error" && (
                <div role="alert" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
                  <p className="text-sm">MP4 yaratildi, lekin kutubxonaga saqlanmadi: {libraryState.message}</p>
                  <button
                    type="button"
                    onClick={() => void saveTextResultToLibrary(result)}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-foreground underline underline-offset-4"
                  >
                    Kutubxonaga qayta saqlash
                  </button>
                </div>
              )}
            </section>
          )}

          {result && (
            <button
              type="button"
              onClick={() => goToStage("style")}
              className="rounded-xl border border-border px-4 py-3 text-sm font-semibold transition hover:bg-accent"
            >
              Sozlamalarni o‘zgartirish
            </button>
          )}
        </div>
      )}
    </section>
  );
}
