import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeftRight,
  Bot,
  Captions,
  Check,
  Clapperboard,
  Download,
  Film,
  FolderOpen,
  LayoutTemplate,
  Music2,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Undo2,
  UploadCloud,
  Wand2,
  X,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { gsap } from "gsap";
import { useServerFn } from "@tanstack/react-start";
import {
  createJustEditExportPathFn,
  cleanupJustEditMediaFn,
  createJustEditUploadPathFn,
  deleteJustEditExportFn,
  deleteJustEditProjectFn,
  getJustEditAiStatusFn,
  getJustEditAuditLogFn,
  getJustEditVideoProvidersFn,
  listJustEditExportsFn,
  listJustEditProjectsFn,
  loadJustEditProjectFn,
  loadJustEditProjectVersionFn,
  recordJustEditExportFn,
  saveJustEditProjectFn,
  startJustEditVideoGenerationFn,
  pollJustEditVideoGenerationFn,
  justEditAiPlanFn,
  justEditAiAssistantFn,
  justEditAiConfirmToolFn,
} from "@/lib/justedit.functions";
import { createMediaUpload, deleteTempMedia, transcribeAudio } from "@/lib/studio.functions";
import { telegramInitData } from "@/lib/studio/telegram";
import type { StudioStatus } from "@/lib/studio/limits";
import {
  JUSTEDIT_ASPECTS,
  JUSTEDIT_BLEND_MODES,
  JUSTEDIT_CAPTION_TEMPLATES,
  JUSTEDIT_COLOR_FILTERS,
  JUSTEDIT_EFFECTS,
  JUSTEDIT_FONT_FAMILIES,
  JUSTEDIT_FPS_OPTIONS,
  JUSTEDIT_TEXT_ANIMATIONS,
  JUSTEDIT_TEXT_LOOPS,
  JUSTEDIT_TRANSITIONS,
  getAspectDimensions,
  getCaptionTemplate,
  type JustEditAnimProp,
  type JustEditAspectId,
  type JustEditAudioLayer,
  type JustEditCaption,
  type JustEditCaptionLayer,
  type JustEditEasing,
  type JustEditEffect,
  type JustEditEffectId,
  type JustEditKeyframe,
  type JustEditLayer,
  type JustEditMediaAsset,
  type JustEditMediaKind,
  type JustEditParticleLayer,
  type JustEditProject,
  type JustEditSavedProjectSummary,
  type JustEditShapeLayer,
  type JustEditTextLayer,
  type JustEditTrackKind,
  type JustEditTransitionKind,
  type JustEditVideoLayer,
} from "@/lib/justedit/schema";
import {
  addLayer,
  addTrack,
  applyAiPlan,
  applyAnimationPreset,
  clamp,
  createAudioLayer,
  createCaptionLayer,
  createEmptyProject,
  createParticleLayer,
  createShapeLayer,
  createTextLayer,
  createVideoLayer,
  duplicateLayer,
  evaluateEasing,
  importWordsAsCaptions,
  makeId,
  normalizeProject,
  parseProject,
  projectDuration,
  refreshCaptionWords,
  removeKeyframe,
  removeLayer,
  serializeProject,
  setKeyframe,
  splitLayerAt,
  trimLayerTimes,
  updateLayer,
  activeLayersAt,
} from "@/lib/justedit/timeline";
import {
  createSoundEffectBuffer as createSfx,
  decodeAudioFile,
  decodeAudioUrl,
  detectBeats,
  getJustEditAudioContext,
  JUSTEDIT_SOUND_EFFECTS as SFX_LIST,
  mixProjectAudio,
  startPreviewAudio,
  waveformPeaks,
  type JustEditSoundEffectId,
  type PreviewAudioHandle,
} from "@/lib/justedit/audio";
import {
  drawProjectFrame,
  disposeRuntimeMedia,
  resolveLayerSourceTime,
  type JustEditMediaMap,
  type JustEditRuntimeMedia,
} from "@/lib/justedit/renderer";
import {
  parseSubtitles,
  serializeSrt,
  serializeVtt,
} from "@/lib/justedit/subtitles";
import type { JustEditRenderQuality } from "@/lib/justedit/export";
import {
  JUSTEDIT_RENDER_FORMATS,
  getRenderFileExtension,
  type JustEditRenderFormat,
} from "@/lib/justedit/render-settings";
import { AudioWaveformPreview } from "./AudioWaveformPreview";
import { JustEditTimeline } from "./JustEditTimeline";
import { LazyTemplatePreview } from "./LazyTemplatePreview";
import { LottieSticker } from "./LottieSticker";
import { MotionNodeGraph } from "./MotionNodeGraph";
import { PixiMotionPreview } from "./PixiMotionPreview";
import { PreviewTransformOverlay } from "./PreviewTransformOverlay";
import { exportMixedAudioMp3 } from "@/lib/justedit/mp3-export";
import { cn } from "@/lib/utils";

const OWNER_KEY = "justedit.owner.v1";
const AUTOSAVE_KEY = "justedit.autosave.v1";
const PRESETS_KEY = "justedit.presets.v1";
const AUTOSAVE_INTERVAL_MS = 900;

type SidebarTab =
  | "media"
  | "audio"
  | "text"
  | "captions"
  | "effects"
  | "transitions"
  | "stickers"
  | "templates"
  | "projects"
  | "ai"
  | "motion";

type CloudExport = { id: string; fileName: string; size: number; createdAt: number; projectName: string; url: string };
type VersionEntry = { at: number; path: string };
type JustEditPreset = {
  id: string;
  name: string;
  kind: "effects" | "layer" | "composition";
  effects?: JustEditEffect[];
  layer?: JustEditLayer;
  layers?: JustEditLayer[];
};

type ExportState =
  | { kind: "idle" }
  | { kind: "running"; progress: number }
  | { kind: "done"; url: string; fileName: string; sizeMb: string }
  | { kind: "error"; message: string; detail: string | null };

const ANIM_PROPS: { id: JustEditAnimProp; label: string }[] = [
  { id: "x", label: "X" },
  { id: "y", label: "Y" },
  { id: "scale", label: "Scale" },
  { id: "rotation", label: "Rotation" },
  { id: "opacity", label: "Opacity" },
  { id: "anchorX", label: "Anchor X" },
  { id: "anchorY", label: "Anchor Y" },
];

const EASINGS: JustEditEasing[] = ["linear", "ease-in", "ease-out", "ease-in-out", "bezier"];
const STICKERS = ["✨", "🔥", "💯", "❤️", "💫", "⭐", "🎬", "🎵", "😎", "🚀", "⚡", "🎯"];

const TAB_ICONS: Record<SidebarTab, LucideIcon> = {
  media: Film,
  audio: Music2,
  text: Type,
  captions: Captions,
  effects: Sparkles,
  transitions: ArrowLeftRight,
  stickers: Sticker,
  templates: LayoutTemplate,
  projects: FolderOpen,
  ai: Bot,
  motion: Wand2,
};

function getOwnerToken(): string {
  if (typeof window === "undefined") return "0".repeat(64);
  const stored = window.localStorage.getItem(OWNER_KEY);
  if (stored && /^[0-9a-f]{64}$/.test(stored)) return stored;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  window.localStorage.setItem(OWNER_KEY, token);
  return token;
}

function mediaKindForFile(file: File): JustEditMediaKind | null {
  const type = file.type.toLowerCase();
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("audio/")) return "audio";
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  if (["mp4", "webm", "mov", "m4v", "mkv"].includes(extension)) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(extension)) return "image";
  if (["mp3", "wav", "ogg", "m4a", "aac", "flac"].includes(extension)) return "audio";
  return null;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Kutilmagan xatolik.";
}

function errorDetail(error: unknown): string | null {
  if (error && typeof error === "object" && "detail" in error) {
    const raw = (error as { detail?: unknown }).detail;
    if (typeof raw === "string") return raw;
  }
  return null;
}

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

function loadVideoElement(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("playsinline", "");
    let settled = false;
    let timer = 0;
    const finish = (value: HTMLVideoElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const ready = () => {
      if (video.readyState >= 1 && video.videoWidth > 0 && video.videoHeight > 0) finish(video);
    };
    timer = window.setTimeout(() => finish(video.readyState >= 1 ? video : null), 6000);
    video.addEventListener("loadedmetadata", ready);
    video.addEventListener("loadeddata", ready);
    video.addEventListener("canplay", ready);
    video.addEventListener("error", () => finish(null), { once: true });
    try {
      video.load();
    } catch {
      // Some browsers throw if load() is called without a source; ignore.
    }
  });
}

function createThumbnail(
  source: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
): string | null {
  try {
    const ratio = width && height ? width / height : 9 / 16;
    const thumbWidth = 180;
    const thumbHeight = Math.max(60, Math.round(thumbWidth / Math.max(0.2, ratio)));
    const canvas = document.createElement("canvas");
    canvas.width = thumbWidth;
    canvas.height = Math.min(320, thumbHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.55);
  } catch {
    return null;
  }
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

function downloadTextFile(name: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function JustEditStudio({ status }: { status: StudioStatus }) {
  const isAdmin = status.isAdmin;
  const [project, setProject] = useState<JustEditProject>(() => createEmptyProject());
  const projectRef = useRef(project);
  projectRef.current = project;
  const pastRef = useRef<JustEditProject[]>([]);
  const futureRef = useRef<JustEditProject[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("media");
  const [playhead, setPlayheadState] = useState(0);
  const playheadRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const [zoom, setZoom] = useState(60);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [saveStatus, setSaveStatus] = useState("Tayyor");
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeError, setNoticeError] = useState(false);
  const [templatePreviewId, setTemplatePreviewId] = useState("tiktok-intro");
  const [recoveryProject, setRecoveryProject] = useState<JustEditProject | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportQuality, setExportQuality] = useState<JustEditRenderQuality>("1080p");
  const [exportFormat, setExportFormat] = useState<JustEditRenderFormat>("mp4");
  const [exportState, setExportState] = useState<ExportState>({ kind: "idle" });
  const [importBusy, setImportBusy] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [waveformVersion, setWaveformVersion] = useState(0);
  const [cloudProjects, setCloudProjects] = useState<JustEditSavedProjectSummary[]>([]);
  const [cloudExports, setCloudExports] = useState<CloudExport[]>([]);
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [loadedCloudId, setLoadedCloudId] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState<string | null>(null);
  const [presets, setPresets] = useState<JustEditPreset[]>([]);
  const [beatsInfo, setBeatsInfo] = useState<{ beats: number[]; bpm: number } | null>(null);
  const [captionBusy, setCaptionBusy] = useState(false);
  const [captionMessage, setCaptionMessage] = useState<string | null>(null);
  const [generatingVideo, setGeneratingVideo] = useState<{ provider: string; status: string } | null>(null);
  const [videoProviders, setVideoProviders] = useState<{ id: "fal" | "replicate"; label: string; available: boolean; model: string }[]>([]);
  const [aiProviders, setAiProviders] = useState<{ id: string; label: string; available: boolean; priority: number }[]>([]);
  const [aiMessages, setAiMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPending, setAiPending] = useState<{ name: string; args: Record<string, unknown> } | null>(null);
  const [aiToolsLog, setAiToolsLog] = useState<{ name: string; result: string; ok: boolean }[]>([]);
  const [auditLog, setAuditLog] = useState<{ at: number; tool: string; args: string; result: string; ok: boolean }[]>([]);
  const [aiPlanPrompt, setAiPlanPrompt] = useState("");
  const [aiPlanBusy, setAiPlanBusy] = useState(false);
  const [aiPlanSummary, setAiPlanSummary] = useState<string | null>(null);
  const [videoPrompt, setVideoPrompt] = useState("");
  const [selectedKeyframe, setSelectedKeyframe] = useState<{ prop: JustEditAnimProp; id: string } | null>(null);
  const [graphProp, setGraphProp] = useState<JustEditAnimProp>("scale");
  const [copyBuffer, setCopyBuffer] = useState<JustEditKeyframe[] | null>(null);
  const [newKfProp, setNewKfProp] = useState<JustEditAnimProp>("scale");
  const [newKfValue, setNewKfValue] = useState("1");
  const [newKfEasing, setNewKfEasing] = useState<JustEditEasing>("ease-in-out");

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawPreviewRef = useRef<() => void>(() => undefined);
  const runtimeMediaRef = useRef<JustEditMediaMap>(new Map());
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const audioBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const waveformsRef = useRef<Map<string, number[]>>(new Map());
  const audioHandleRef = useRef<PreviewAudioHandle | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartRef = useRef({ time: 0, at: 0 });
  const lastUiUpdateRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const captionInputRef = useRef<HTMLInputElement>(null);
  const presetInputRef = useRef<HTMLInputElement>(null);
  const referenceImageRef = useRef<HTMLInputElement>(null);
  const referenceImagePathRef = useRef<string | null>(null);

  const createUploadFn = useServerFn(createMediaUpload);
  const deleteTempMediaFn = useServerFn(deleteTempMedia);
  const transcribeFn = useServerFn(transcribeAudio);
  const createUploadPathFn = useServerFn(createJustEditUploadPathFn);
  const saveProjectFn = useServerFn(saveJustEditProjectFn);
  const listProjectsFn = useServerFn(listJustEditProjectsFn);
  const loadProjectFn = useServerFn(loadJustEditProjectFn);
  const loadVersionFn = useServerFn(loadJustEditProjectVersionFn);
  const deleteProjectFn = useServerFn(deleteJustEditProjectFn);
  const cleanupMediaFn = useServerFn(cleanupJustEditMediaFn);
  const createExportPathFn = useServerFn(createJustEditExportPathFn);
  const recordExportFn = useServerFn(recordJustEditExportFn);
  const listExportsFn = useServerFn(listJustEditExportsFn);
  const deleteExportFn = useServerFn(deleteJustEditExportFn);
  const aiPlanFn = useServerFn(justEditAiPlanFn);
  const aiAssistantFn = useServerFn(justEditAiAssistantFn);
  const aiConfirmFn = useServerFn(justEditAiConfirmToolFn);
  const aiStatusFn = useServerFn(getJustEditAiStatusFn);
  const auditLogFn = useServerFn(getJustEditAuditLogFn);
  const videoProvidersFn = useServerFn(getJustEditVideoProvidersFn);
  const startVideoFn = useServerFn(startJustEditVideoGenerationFn);
  const pollVideoFn = useServerFn(pollJustEditVideoGenerationFn);

  const selectedLayer = project.layers.find((layer) => layer.id === selectedLayerId) ?? null;
  const duration = projectDuration(project);
  const previewSize = useMemo(() => {
    const base = getAspectDimensions(project.aspect);
    const scale = Math.min(420 / base.width, 620 / base.height);
    return { width: Math.max(180, Math.round(base.width * scale)), height: Math.max(180, Math.round(base.height * scale)) };
  }, [project.aspect]);

  const notify = useCallback((message: string, isError = false) => {
    setNotice(message);
    setNoticeError(isError);
    window.setTimeout(() => {
      setNotice((current) => (current === message ? null : current));
    }, 5000);
  }, []);

  useEffect(() => {
    if (!notice || !noticeRef.current) return;
    gsap.fromTo(
      noticeRef.current,
      { y: 16, opacity: 0, scale: 0.96 },
      { y: 0, opacity: 1, scale: 1, duration: 0.26, ease: "power3.out" },
    );
  }, [notice]);

  // ── History ───────────────────────────────────────────────────────────────
  const commit = useCallback(
    (updater: JustEditProject | ((current: JustEditProject) => JustEditProject), pushHistory = true) => {
      const current = projectRef.current;
      const next = typeof updater === "function" ? updater(current) : updater;
      if (next === current) return;
      if (pushHistory) {
        pastRef.current = [...pastRef.current.slice(-79), current];
        futureRef.current = [];
      }
      projectRef.current = next;
      setProject(next);
      setHistoryTick((tick) => tick + 1);
    },
    [],
  );

  const beginHistory = useCallback(() => {
    pastRef.current = [...pastRef.current.slice(-79), projectRef.current];
    futureRef.current = [];
    setHistoryTick((tick) => tick + 1);
  }, []);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current = [projectRef.current, ...futureRef.current.slice(0, 79)];
    projectRef.current = previous;
    setProject(previous);
    setHistoryTick((tick) => tick + 1);
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.shift();
    if (!next) return;
    pastRef.current = [...pastRef.current.slice(-79), projectRef.current];
    projectRef.current = next;
    setProject(next);
    setHistoryTick((tick) => tick + 1);
  }, []);

  void historyTick;

  // ── Preview drawing and playback ──────────────────────────────────────────
  const drawPreview = useCallback(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return;
    drawProjectFrame(context, projectRef.current, playheadRef.current, runtimeMediaRef.current, canvas.width, canvas.height);
  }, []);
  drawPreviewRef.current = drawPreview;

  const setPlayhead = useCallback(
    (time: number) => {
      const clamped = clamp(time, 0, projectDuration(projectRef.current));
      playheadRef.current = clamped;
      setPlayheadState(clamped);
    },
    [],
  );

  const pauseAllVideos = useCallback(() => {
    for (const runtime of runtimeMediaRef.current.values()) {
      if (runtime.video && !runtime.video.paused) runtime.video.pause();
    }
  }, []);

  const syncPreviewVideos = useCallback((time: number, isPlaying: boolean) => {
    const current = projectRef.current;
    for (const layer of current.layers) {
      if (layer.kind !== "video") continue;
      const runtime = runtimeMediaRef.current.get(layer.mediaId);
      const video = runtime?.video;
      if (!video) continue;
      const active = !layer.hidden && time >= layer.start && time < layer.start + layer.duration;
      const track = current.tracks.find((item) => item.id === layer.trackId);
      if (!active || track?.hidden) {
        if (!video.paused) video.pause();
        continue;
      }
      const local = time - layer.start;
      const sourceTime = resolveLayerSourceTime(layer, local);
      const forwardNormal = !layer.reversed && !layer.freeze && Math.abs(layer.speed - 1) < 0.01;
      if (isPlaying && forwardNormal) {
        video.playbackRate = 1;
        if (Math.abs(video.currentTime - sourceTime) > 0.2) {
          try {
            video.currentTime = sourceTime;
          } catch {
            // ignore seek errors on not-ready video
          }
        }
        if (video.paused) void video.play().catch(() => undefined);
      } else {
        if (!video.paused) video.pause();
        if (Math.abs(video.currentTime - sourceTime) > 0.045) {
          try {
            video.currentTime = sourceTime;
          } catch {
            // ignore
          }
        }
      }
    }
  }, []);

  const stopPlayback = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    audioHandleRef.current?.stop();
    audioHandleRef.current = null;
    pauseAllVideos();
  }, [pauseAllVideos]);

  const togglePlay = useCallback(() => {
    if (playingRef.current) {
      stopPlayback();
      setPlayhead(playheadRef.current);
      drawPreview();
      return;
    }
    const startAt = playheadRef.current >= projectDuration(projectRef.current) - 0.02 ? 0 : playheadRef.current;
    setPlayhead(startAt);
    playingRef.current = true;
    setPlaying(true);
    playStartRef.current = { time: startAt, at: performance.now() };
    audioHandleRef.current = startPreviewAudio(projectRef.current, audioBuffersRef.current, startAt);
    const tick = () => {
      if (!playingRef.current) return;
      const elapsed = (performance.now() - playStartRef.current.at) / 1000;
      const time = playStartRef.current.time + elapsed;
      if (time >= projectDuration(projectRef.current)) {
        stopPlayback();
        setPlayhead(projectDuration(projectRef.current));
        drawPreview();
        return;
      }
      playheadRef.current = time;
      if (performance.now() - lastUiUpdateRef.current > 90) {
        lastUiUpdateRef.current = performance.now();
        setPlayheadState(time);
      }
      syncPreviewVideos(time, true);
      drawPreview();
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [drawPreview, setPlayhead, stopPlayback, syncPreviewVideos]);

  const seekTo = useCallback(
    (time: number) => {
      if (playingRef.current) stopPlayback();
      setPlayhead(time);
      syncPreviewVideos(clamp(time, 0, projectDuration(projectRef.current)), false);
      window.setTimeout(() => drawPreviewRef.current(), 40);
    },
    [setPlayhead, stopPlayback, syncPreviewVideos],
  );

  useEffect(() => {
    drawPreview();
  }, [drawPreview, mediaVersion, playhead, previewSize.height, previewSize.width, project]);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (exportAbortRef.current) exportAbortRef.current.abort();
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      audioHandleRef.current?.stop();
      disposeRuntimeMedia(runtimeMediaRef.current);
      for (const url of objectUrlsRef.current.values()) URL.revokeObjectURL(url);
      objectUrlsRef.current.clear();
      if (getJustEditAudioContext && typeof window !== "undefined") void getJustEditAudioContext;
    };
  }, [stopPlayback]);

  // ── Runtime media loading ─────────────────────────────────────────────────
  const attachRuntimeMedia = useCallback(async (asset: JustEditMediaAsset, objectUrl: string) => {
    const map = runtimeMediaRef.current;
    if (map.has(asset.id) && map.get(asset.id)?.objectUrl === objectUrl) return;
    if (asset.kind === "image") {
      const image = await loadImageElement(objectUrl);
      if (image) map.set(asset.id, { asset, objectUrl, image });
    } else if (asset.kind === "video") {
      const video = await loadVideoElement(objectUrl);
      if (video) {
        const nextAsset: JustEditMediaAsset = {
          ...asset,
          duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : asset.duration,
          width: video.videoWidth || asset.width,
          height: video.videoHeight || asset.height,
        };
        map.set(asset.id, { asset: nextAsset, objectUrl, video });
        video.addEventListener("seeked", () => {
          if (!playingRef.current) drawPreviewRef.current();
        });
      }
    } else {
      let audioBuffer: AudioBuffer | null = null;
      try {
        audioBuffer = await decodeAudioUrl(objectUrl);
      } catch {
        audioBuffer = null;
      }
      if (!audioBuffer && asset.name.startsWith("JustEDIT SFX: ")) {
        const effectId = asset.name.replace("JustEDIT SFX: ", "").trim() as JustEditSoundEffectId;
        try {
          audioBuffer = createSfx(effectId);
        } catch {
          audioBuffer = null;
        }
      }
      const waveform = audioBuffer ? waveformPeaks(audioBuffer, 128) : null;
      if (audioBuffer) {
        audioBuffersRef.current.set(asset.id, audioBuffer);
        if (waveform) {
          waveformsRef.current.set(asset.id, waveform);
          setWaveformVersion((version) => version + 1);
        }
      }
      map.set(asset.id, { asset: { ...asset, duration: audioBuffer ? audioBuffer.duration : asset.duration }, objectUrl, audioBuffer, waveform });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const pendingAssets = project.media.filter((asset) => !runtimeMediaRef.current.has(asset.id));
      if (pendingAssets.length === 0) return;
      for (const asset of pendingAssets) {
        if (cancelled) return;
        const existingUrl = objectUrlsRef.current.get(asset.id);
        if (existingUrl) {
          await attachRuntimeMedia(asset, existingUrl);
          continue;
        }
        if (asset.name.startsWith("JustEDIT SFX: ")) {
          await attachRuntimeMedia(asset, "");
          continue;
        }
        if (!asset.remoteUrl) continue;
        try {
          const response = await fetch(asset.remoteUrl);
          if (!response.ok) continue;
          const blob = await response.blob();
          const objectUrl = URL.createObjectURL(blob);
          objectUrlsRef.current.set(asset.id, objectUrl);
          await attachRuntimeMedia(asset, objectUrl);
        } catch {
          // ignore unreachable media
        }
      }
      if (cancelled) return;
      const updated = projectRef.current.media.map((asset) => {
        const runtime = runtimeMediaRef.current.get(asset.id);
        if (!runtime) return asset;
        const metaAsset = runtime.asset;
        if (
          metaAsset.duration !== asset.duration ||
          metaAsset.width !== asset.width ||
          metaAsset.height !== asset.height
        ) {
          return { ...asset, duration: metaAsset.duration, width: metaAsset.width, height: metaAsset.height };
        }
        return asset;
      });
      const changed = updated.some((asset, index) => asset !== projectRef.current.media[index]);
      if (changed) commit((current) => ({ ...current, media: updated }), false);
      setMediaVersion((version) => version + 1);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [attachRuntimeMedia, commit, project.media]);

  // ── Autosave & recovery ───────────────────────────────────────────────────
  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(AUTOSAVE_KEY);
    if (saved) {
      const parsed = parseProject(saved);
      if (parsed && (parsed.layers.length > 0 || parsed.media.length > 0)) setRecoveryProject(parsed);
    }
    const presetsRaw = window.localStorage.getItem(PRESETS_KEY);
    if (presetsRaw) {
      try {
        const parsed = JSON.parse(presetsRaw) as JustEditPreset[];
        if (Array.isArray(parsed)) setPresets(parsed);
      } catch {
        // ignore corrupt presets
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      try {
        window.localStorage.setItem(AUTOSAVE_KEY, serializeProject(projectRef.current));
        const time = new Date().toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" });
        setSaveStatus(`Avtomatik saqlandi · ${time}`);
      } catch {
        setSaveStatus("Avtosave xotiraga sig‘madi");
      }
    }, AUTOSAVE_INTERVAL_MS);
  }, [project]);

  const persistPresets = useCallback((next: JustEditPreset[]) => {
    setPresets(next);
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }, []);

  // ── Media import ──────────────────────────────────────────────────────────
  const uploadAssetToCloud = useCallback(
    async (assetId: string, file: File, contentType: string) => {
      try {
        const ownerToken = getOwnerToken();
        const launchData = telegramInitData();
        const { path } = await createUploadPathFn({
          data: {
            ownerToken,
            fileName: file.name.slice(0, 160),
            contentType,
            size: file.size,
            ...(launchData ? { initData: launchData } : {}),
          },
        });
        const { uploadPresigned } = await import("@vercel/blob/client");
        await uploadPresigned(path, file, {
          access: "private",
          contentType,
          multipart: file.size >= 16 * 1024 * 1024,
          handleUploadUrl: "/api/justedit/upload",
          clientPayload: JSON.stringify({ ownerToken, contentType, size: file.size }),
        });
        commit(
          (current) => ({
            ...current,
            media: current.media.map((asset) => (asset.id === assetId ? { ...asset, blobPath: path } : asset)),
          }),
          false,
        );
      } catch (error) {
        console.warn("[justedit] media upload failed", error);
      }
    },
    [commit, createUploadPathFn],
  );

  const importFiles = useCallback(
    async (files: File[]) => {
      const valid: File[] = [];
      for (const file of files) {
        if (mediaKindForFile(file)) valid.push(file);
      }
      if (valid.length === 0) {
        notify("Faqat video, rasm yoki audio fayl tanlang.", true);
        return;
      }
      for (let index = 0; index < valid.length; index++) {
        const file = valid[index]!;
        const kind = mediaKindForFile(file);
        if (!kind) continue;
        setImportBusy(`Yuklanmoqda: ${file.name} (${index + 1}/${valid.length})`);
        try {
          if (file.size > 500 * 1024 * 1024) throw new Error("Fayl 500 MB dan kichik bo‘lishi kerak.");
          const mimeType = file.type || (kind === "video" ? "video/mp4" : kind === "audio" ? "audio/mpeg" : "image/jpeg");
          const objectUrl = URL.createObjectURL(file);
          const assetId = makeId("media");
          objectUrlsRef.current.set(assetId, objectUrl);
          let assetDuration = 0;
          let assetWidth = 0;
          let assetHeight = 0;
          let thumbnailDataUrl: string | null = null;
          let loadedVideo: HTMLVideoElement | null = null;
          let loadedImage: HTMLImageElement | null = null;
          let loadedBuffer: AudioBuffer | null = null;
          if (kind === "video") {
            loadedVideo = await loadVideoElement(objectUrl);
            const video = loadedVideo;
            if (!video) throw new Error("Videoni ochib bo‘lmadi.");
            assetDuration = Number.isFinite(video.duration) ? video.duration : 0;
            assetWidth = video.videoWidth;
            assetHeight = video.videoHeight;
            try {
              await new Promise<void>((resolve) => {
                const finish = () => resolve();
                video.addEventListener("seeked", finish, { once: true });
                window.setTimeout(finish, 600);
                const target = Math.min(0.15, Math.max(0, assetDuration / 2));
                try {
                  video.currentTime = target;
                } catch {
                  finish();
                }
              });
            } catch {
              // ignore
            }
            thumbnailDataUrl = createThumbnail(video, assetWidth, assetHeight);
            video.pause();
          } else if (kind === "image") {
            loadedImage = await loadImageElement(objectUrl);
            const image = loadedImage;
            if (!image) throw new Error("Rasmni ochib bo‘lmadi.");
            assetWidth = image.naturalWidth;
            assetHeight = image.naturalHeight;
            thumbnailDataUrl = createThumbnail(image, assetWidth, assetHeight);
          } else {
            try {
              const buffer = await decodeAudioFile(file);
              loadedBuffer = buffer;
              assetDuration = buffer.duration;
              audioBuffersRef.current.set(assetId, buffer);
              const waveform = waveformPeaks(buffer, 128);
              waveformsRef.current.set(assetId, waveform);
              setWaveformVersion((version) => version + 1);
            } catch {
              throw new Error("Audio faylni o‘qib bo‘lmadi.");
            }
          }
          const asset: JustEditMediaAsset = {
            id: assetId,
            name: file.name.slice(0, 160),
            kind,
            mimeType,
            size: file.size,
            duration: assetDuration,
            width: assetWidth,
            height: assetHeight,
            createdAt: Date.now(),
            blobPath: null,
            remoteUrl: null,
            thumbnailDataUrl,
            source: "device",
          };
          if (loadedVideo) {
            runtimeMediaRef.current.set(assetId, { asset, objectUrl, video: loadedVideo });
          } else if (loadedImage) {
            runtimeMediaRef.current.set(assetId, { asset, objectUrl, image: loadedImage });
          } else if (loadedBuffer) {
            runtimeMediaRef.current.set(assetId, {
              asset,
              objectUrl,
              audioBuffer: loadedBuffer,
              waveform: waveformsRef.current.get(assetId) ?? null,
            });
          } else {
            await attachRuntimeMedia(asset, objectUrl);
          }
          commit((current) => ({ ...current, media: [...current.media, asset] }));
          setMediaVersion((version) => version + 1);
          void uploadAssetToCloud(assetId, file, mimeType);
        } catch (error) {
          notify(errorText(error), true);
        }
      }
      setImportBusy(null);
    },
    [attachRuntimeMedia, commit, notify, uploadAssetToCloud],
  );

  // ── Layer operations ──────────────────────────────────────────────────────
  const addMediaAssetToTimeline = useCallback(
    (assetId: string, trackId?: string, atTime?: number) => {
      const current = projectRef.current;
      const asset = current.media.find((item) => item.id === assetId);
      if (!asset) return;
      const start = Math.max(0, atTime ?? playheadRef.current);
      commit((projectState) => {
        const layer =
          asset.kind === "audio"
            ? createAudioLayer(projectState, asset, { start, trackId })
            : createVideoLayer(projectState, asset, { start, trackId });
        return addLayer(projectState, layer);
      });
      notify(`${asset.name} timeline’ga qo‘shildi.`);
    },
    [commit, notify],
  );

  const addTextLayer = useCallback(
    (trackId?: string, atTime?: number) => {
      const start = Math.max(0, atTime ?? playheadRef.current);
      commit((current) => {
        const layer = createTextLayer(current, { start, duration: 3, trackId });
        return addLayer(current, layer);
      });
      setSidebarTab("text");
      notify("Matn qatlami qo‘shildi.");
    },
    [commit, notify],
  );

  const addShape = useCallback(
    (shape: "rect" | "ellipse" | "line" | "bezier") => {
      commit((current) => addLayer(current, createShapeLayer(current, { shape, start: playheadRef.current })));
      notify("Shakl qatlami qo‘shildi.");
    },
    [commit, notify],
  );

  const addParticles = useCallback(() => {
    commit((current) => addLayer(current, createParticleLayer(current, { start: playheadRef.current })));
    notify("Zarrachalar qatlami qo‘shildi.");
  }, [commit, notify]);

  const addSticker = useCallback(
    (emoji: string) => {
      commit((current) => {
        const layer = createTextLayer(current, {
          text: emoji,
          start: playheadRef.current,
          duration: 2.5,
          fontSize: 18,
          animationIn: "pop",
          animationLoop: "pulse",
          name: `Sticker ${emoji}`,
        });
        return addLayer(current, layer);
      });
      notify("Sticker qo‘shildi.");
    },
    [commit, notify],
  );

  const addSoundEffect = useCallback(
    (effectId: JustEditSoundEffectId) => {
      try {
        const buffer = createSfx(effectId);
        const assetId = makeId("sfx");
        const label = SFX_LIST.find((item) => item.id === effectId)?.label ?? effectId;
        const asset: JustEditMediaAsset = {
          id: assetId,
          name: `JustEDIT SFX: ${effectId}`,
          kind: "audio",
          mimeType: "audio/wav",
          size: buffer.length * 4,
          duration: buffer.duration,
          width: 0,
          height: 0,
          createdAt: Date.now(),
          blobPath: null,
          remoteUrl: null,
          source: "template",
        };
        audioBuffersRef.current.set(assetId, buffer);
        const waveform = waveformPeaks(buffer, 128);
        waveformsRef.current.set(assetId, waveform);
        runtimeMediaRef.current.set(assetId, { asset, objectUrl: "", audioBuffer: buffer, waveform });
        commit((current) => {
          const withMedia = { ...current, media: [...current.media, asset] };
          return addLayer(withMedia, createAudioLayer(withMedia, asset, { start: playheadRef.current, name: `SFX · ${label}` }));
        });
        setWaveformVersion((version) => version + 1);
        notify(`${label} effekti qo‘shildi.`);
      } catch (error) {
        notify(errorText(error), true);
      }
    },
    [commit, notify],
  );

  const updateSelected = useCallback(
    (updater: (layer: JustEditLayer) => JustEditLayer, pushHistory = true) => {
      if (!selectedLayerId) return;
      commit((current) => updateLayer(current, selectedLayerId, updater), pushHistory);
    },
    [commit, selectedLayerId],
  );

  const updateSelectedPatch = useCallback(
    (patch: Partial<JustEditLayer>, pushHistory = true) => {
      updateSelected((layer) => ({ ...layer, ...patch }) as JustEditLayer, pushHistory);
    },
    [updateSelected],
  );

  const removeSelected = useCallback(() => {
    if (!selectedLayerId) return;
    commit((current) => removeLayer(current, selectedLayerId));
    setSelectedLayerId(null);
  }, [commit, selectedLayerId]);

  const duplicateSelected = useCallback(() => {
    if (!selectedLayerId) return;
    commit((current) => duplicateLayer(current, selectedLayerId).project);
  }, [commit, selectedLayerId]);

  const splitAtPlayhead = useCallback(() => {
    if (!selectedLayerId) return;
    commit((current) => splitLayerAt(current, selectedLayerId, playheadRef.current).project);
    notify("Klip bo‘lindi.");
  }, [commit, notify, selectedLayerId]);

  const setLayerTiming = useCallback(
    (layerId: string, start: number, end: number) => {
      commit((current) => trimLayerTimes(current, layerId, start, end), false);
    },
    [commit],
  );

  // ── Captions ──────────────────────────────────────────────────────────────
  const captionLayer = project.layers.find((layer): layer is JustEditCaptionLayer => layer.kind === "captions") ?? null;

  const generateCaptions = useCallback(async () => {
    setCaptionBusy(true);
    setCaptionMessage(null);
    let temporaryPath: string | null = null;
    try {
      const current = projectRef.current;
      const mixed = mixProjectAudio(current, audioBuffersRef.current, projectDuration(current));
      if (!mixed) throw new Error("Avval audio trekka audio yoki ovozli media qo‘shing.");
      const { toSpeechWav } = await import("@/lib/studio/audio");
      const speechFile = await toSpeechWav(mixed);
      const ticket = await createUploadFn({
        data: { kind: "audio", fileName: speechFile.name, contentType: speechFile.type, size: speechFile.size },
      });
      temporaryPath = ticket.path;
      const upload = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": speechFile.type },
        body: speechFile,
      });
      if (!upload.ok) throw new Error(`Subtitr uchun audio yuklanmadi: HTTP ${upload.status}`);
      const response = await transcribeFn({ data: { path: ticket.path, language: "auto" } });
      if (!response.ok) throw new Error(response.detail ? `${response.error} ${response.detail}` : response.error);
      const existing = projectRef.current.layers.find((layer) => layer.kind === "captions") as JustEditCaptionLayer | undefined;
      const wordsPerCaption = existing?.style.wordsPerCaption ?? 4;
      const captions = importWordsAsCaptions(response.words, wordsPerCaption);
      if (captions.length === 0) throw new Error("Nutq aniqlanmadi.");
      commit((state) => {
        const layer = state.layers.find((item) => item.kind === "captions");
        if (layer && layer.kind === "captions") {
          return updateLayer(state, layer.id, (target) => (target.kind === "captions" ? { ...target, captions, duration: Math.max(target.duration, projectDuration(state)) } : target));
        }
        return addLayer(state, createCaptionLayer(state, captions, existing?.style.templateId ?? "clean"));
      });
      setCaptionMessage(`${captions.length} ta subtitr yaratildi. So‘zlar taymini tahrirlashingiz mumkin.`);
    } catch (error) {
      setCaptionMessage(errorText(error));
    } finally {
      if (temporaryPath) await deleteTempMediaFn({ data: { path: temporaryPath } }).catch(() => undefined);
      setCaptionBusy(false);
    }
  }, [commit, createUploadFn, deleteTempMediaFn, transcribeFn]);

  const updateCaptionLayer = useCallback(
    (updater: (layer: JustEditCaptionLayer) => JustEditCaptionLayer, pushHistory = true) => {
      commit((current) => {
        const layer = current.layers.find((item) => item.kind === "captions");
        if (!layer || layer.kind !== "captions") return current;
        return updateLayer(current, layer.id, (target) => (target.kind === "captions" ? updater(target) : target));
      }, pushHistory);
    },
    [commit],
  );

  const editCaption = useCallback(
    (captionId: string, patch: Partial<JustEditCaption>) => {
      updateCaptionLayer((layer) => ({
        ...layer,
        captions: layer.captions.map((caption) => {
          if (caption.id !== captionId) return caption;
          const merged = { ...caption, ...patch };
          return refreshCaptionWords(merged);
        }),
      }));
    },
    [updateCaptionLayer],
  );

  const addManualCaption = useCallback(() => {
    updateCaptionLayer((layer) => ({
      ...layer,
      captions: [
        ...layer.captions,
        refreshCaptionWords({
          id: makeId("caption"),
          text: "Yangi subtitr",
          start: playheadRef.current,
          end: playheadRef.current + 2,
          words: [],
        }),
      ],
    }));
  }, [updateCaptionLayer]);

  const importSubtitleFile = useCallback(
    async (file: File) => {
      try {
        const raw = await file.text();
        const captions = parseSubtitles(raw);
        if (captions.length === 0) throw new Error("Faylda subtitr topilmadi.");
        const templateId = captionLayer?.style.templateId ?? "clean";
        commit((current) => {
          const existing = current.layers.find((item) => item.kind === "captions");
          if (existing && existing.kind === "captions") {
            return updateLayer(current, existing.id, (target) => (target.kind === "captions" ? { ...target, captions } : target));
          }
          return addLayer(current, createCaptionLayer(current, captions, templateId));
        });
        notify(`${captions.length} ta subtitr import qilindi.`);
      } catch (error) {
        notify(errorText(error), true);
      }
    },
    [captionLayer?.style.templateId, commit, notify],
  );

  // ── Audio helpers ─────────────────────────────────────────────────────────
  const analyzeBeats = useCallback(() => {
    try {
      const current = projectRef.current;
      const mixed = mixProjectAudio(current, audioBuffersRef.current, projectDuration(current));
      const audioLayer = current.layers.find(
        (layer): layer is JustEditAudioLayer =>
          layer.kind === "audio" && audioBuffersRef.current.has(layer.mediaId),
      );
      const target = mixed ?? (audioLayer ? (audioBuffersRef.current.get(audioLayer.mediaId) ?? null) : null);
      if (!target) throw new Error("Beat aniqlash uchun avval audio qo‘shing.");
      const result = detectBeats(target);
      setBeatsInfo(result);
      notify(`Beat aniqlandi: ${result.bpm} BPM, ${result.beats.length} nuqta.`);
    } catch (error) {
      notify(errorText(error), true);
    }
  }, [notify]);

  const snapLayersToBeats = useCallback(() => {
    if (!beatsInfo || beatsInfo.beats.length === 0) return;
    const tolerance = 0.28;
    commit((current) => ({
      ...current,
      layers: current.layers.map((layer) => {
        let closest = layer.start;
        let bestDistance = tolerance;
        for (const beat of beatsInfo.beats) {
          const distance = Math.abs(beat - layer.start);
          if (distance < bestDistance) {
            bestDistance = distance;
            closest = beat;
          }
        }
        if (closest === layer.start) return layer;
        return { ...layer, start: Math.max(0, closest) } as JustEditLayer;
      }),
    }));
    notify("Kesimlar beatlarga tekislandi.");
  }, [beatsInfo, commit, notify]);

  // ── Cloud projects & exports ──────────────────────────────────────────────
  const refreshCloudProjects = useCallback(async () => {
    try {
      const list = await listProjectsFn({ data: { ownerToken: getOwnerToken() } });
      setCloudProjects(list);
    } catch {
      // ignore listing errors (no storage yet)
    }
  }, [listProjectsFn]);

  const refreshCloudExports = useCallback(async () => {
    try {
      const list = await listExportsFn({ data: { ownerToken: getOwnerToken() } });
      setCloudExports(list as CloudExport[]);
    } catch {
      // ignore
    }
  }, [listExportsFn]);

  useEffect(() => {
    if (!isAdmin) return;
    void aiStatusFn().then((result) => setAiProviders(result.providers)).catch(() => undefined);
    void videoProvidersFn().then((result) => setVideoProviders(result.providers)).catch(() => undefined);
  }, [aiStatusFn, isAdmin, videoProvidersFn]);

  useEffect(() => {
    if (sidebarTab === "projects") {
      void refreshCloudProjects();
      void refreshCloudExports();
    }
    if (sidebarTab === "ai" && isAdmin) {
      void auditLogFn().then((entries) => setAuditLog(entries)).catch(() => undefined);
    }
  }, [auditLogFn, isAdmin, refreshCloudExports, refreshCloudProjects, sidebarTab]);

  const saveProjectToCloud = useCallback(async () => {
    setCloudBusy("save");
    try {
      const summary = await saveProjectFn({ data: { ownerToken: getOwnerToken(), project: projectRef.current } });
      setLoadedCloudId(summary.id);
      setSaveStatus(`Bulutga saqlandi · ${new Date(summary.updatedAt).toLocaleTimeString("uz-UZ")}`);
      notify("Loyiha Vercel Blob’ga saqlandi.");
      await refreshCloudProjects();
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setCloudBusy(null);
    }
  }, [notify, refreshCloudProjects, saveProjectFn]);

  const openCloudProject = useCallback(
    async (id: string) => {
      setCloudBusy(`open:${id}`);
      try {
        const result = await loadProjectFn({ data: { ownerToken: getOwnerToken(), id } });
        stopPlayback();
        for (const url of objectUrlsRef.current.values()) URL.revokeObjectURL(url);
        objectUrlsRef.current.clear();
        disposeRuntimeMedia(runtimeMediaRef.current);
        audioBuffersRef.current.clear();
        waveformsRef.current.clear();
        setWaveformVersion((version) => version + 1);
        const loaded = normalizeProject(result.project);
        pastRef.current = [];
        futureRef.current = [];
        setLoadedCloudId(loaded.id);
        setVersions(result.versions);
        projectRef.current = loaded;
        setProject(loaded);
        setSelectedLayerId(null);
        setPlayhead(0);
        setSidebarTab("projects");
        notify(`“${loaded.name}” ochildi.`);
        setMediaVersion((version) => version + 1);
      } catch (error) {
        notify(errorText(error), true);
      } finally {
        setCloudBusy(null);
      }
    },
    [loadProjectFn, notify, setPlayhead, stopPlayback],
  );

  const loadVersion = useCallback(
    async (entry: VersionEntry) => {
      if (!loadedCloudId) return;
      setCloudBusy(`version:${entry.at}`);
      try {
        const loaded = await loadVersionFn({
          data: { ownerToken: getOwnerToken(), id: loadedCloudId, path: entry.path },
        });
        commit(normalizeProject(loaded));
        notify("Loyiha eski versiyasi tiklandi.");
      } catch (error) {
        notify(errorText(error), true);
      } finally {
        setCloudBusy(null);
      }
    },
    [commit, loadVersionFn, loadedCloudId, notify],
  );

  const deleteCloudProject = useCallback(
    async (id: string) => {
      setCloudBusy(`delete:${id}`);
      try {
        await deleteProjectFn({ data: { ownerToken: getOwnerToken(), id } });
        if (loadedCloudId === id) setLoadedCloudId(null);
        await refreshCloudProjects();
        notify("Loyiha o‘chirildi.");
      } catch (error) {
        notify(errorText(error), true);
      } finally {
        setCloudBusy(null);
      }
    },
    [deleteProjectFn, loadedCloudId, notify, refreshCloudProjects],
  );

  const startNewProject = useCallback(() => {
    stopPlayback();
    for (const url of objectUrlsRef.current.values()) URL.revokeObjectURL(url);
    objectUrlsRef.current.clear();
    disposeRuntimeMedia(runtimeMediaRef.current);
    audioBuffersRef.current.clear();
    waveformsRef.current.clear();
    setWaveformVersion((version) => version + 1);
    pastRef.current = [];
    futureRef.current = [];
    const fresh = createEmptyProject();
    projectRef.current = fresh;
    setProject(fresh);
    setSelectedLayerId(null);
    setLoadedCloudId(null);
    setVersions([]);
    setPlayhead(0);
    setExportState({ kind: "idle" });
    notify("Yangi loyiha yaratildi.");
  }, [notify, setPlayhead, stopPlayback]);

  const exportAudioMp3 = useCallback(async () => {
    try {
      notify("MP3 yaratilmoqda (ffmpeg.wasm)…");
      const blob = await exportMixedAudioMp3(
        projectRef.current,
        audioBuffersRef.current,
        projectDuration(projectRef.current),
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${(projectRef.current.name || "justedit").slice(0, 40)}.mp3`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify("MP3 tayyor.");
    } catch (error) {
      notify(errorText(error), true);
    }
  }, [notify]);

  // ── AI assistant, plan and video generation ──────────────────────────────
  const sendAiMessage = useCallback(async () => {
    const message = aiInput.trim();
    if (!message || aiBusy) return;
    setAiInput("");
    const history = aiMessages.slice(-12);
    setAiMessages((items) => [...items, { role: "user", content: message }]);
    setAiBusy(true);
    try {
      const result = await aiAssistantFn({
        data: { message, history, ownerToken: getOwnerToken(), confirmed: false },
      });
      setAiMessages((items) => [...items, { role: "assistant", content: result.reply }]);
      setAiToolsLog((items) => [
        ...items,
        ...result.executedTools.map((tool) => ({ name: tool.name, result: tool.result, ok: tool.ok })),
      ]);
      setAiPending(result.pendingConfirmation);
      if (result.executedTools.length > 0) {
        void refreshCloudProjects();
        void refreshCloudExports();
      }
    } catch (error) {
      setAiMessages((items) => [...items, { role: "assistant", content: `Xatolik: ${errorText(error)}` }]);
    } finally {
      setAiBusy(false);
    }
  }, [aiAssistantFn, aiBusy, aiInput, aiMessages, refreshCloudExports, refreshCloudProjects]);

  const confirmAiPending = useCallback(async () => {
    if (!aiPending) return;
    setAiBusy(true);
    try {
      const result = await aiConfirmFn({
        data: { name: aiPending.name, args: aiPending.args, ownerToken: getOwnerToken() },
      });
      setAiMessages((items) => [
        ...items,
        { role: "assistant", content: result.ok ? `Bajarildi: ${result.result.slice(0, 400)}` : `Xatolik: ${result.error ?? "amal bajarilmadi"}` },
      ]);
      setAiToolsLog((items) => [...items, { name: aiPending.name, result: result.ok ? result.result.slice(0, 300) : result.error ?? "", ok: result.ok }]);
      setAiPending(null);
      void refreshCloudProjects();
    } catch (error) {
      setAiMessages((items) => [...items, { role: "assistant", content: `Xatolik: ${errorText(error)}` }]);
    } finally {
      setAiBusy(false);
    }
  }, [aiConfirmFn, aiPending, refreshCloudProjects]);

  const runAiPlan = useCallback(async () => {
    const prompt = aiPlanPrompt.trim();
    if (!prompt || aiPlanBusy) return;
    setAiPlanBusy(true);
    setAiPlanSummary(null);
    try {
      const current = projectRef.current;
      let beats: number[] | undefined;
      let captionsText: string | undefined;
      try {
        const mixed = mixProjectAudio(current, audioBuffersRef.current, projectDuration(current));
        if (mixed) {
          const detected = detectBeats(mixed);
          if (detected.beats.length > 0) beats = detected.beats;
        }
      } catch {
        // no audio
      }
      const captionLayerCurrent = current.layers.find((layer) => layer.kind === "captions");
      if (captionLayerCurrent && captionLayerCurrent.kind === "captions" && captionLayerCurrent.captions.length > 0) {
        captionsText = captionLayerCurrent.captions.map((caption) => caption.text).join(" ").slice(0, 3000);
      }
      const result = await aiPlanFn({
        data: {
          prompt,
          duration: projectDuration(current),
          aspect: current.aspect,
          fps: current.fps,
          media: current.media.map((asset) => ({
            id: asset.id,
            name: asset.name,
            kind: asset.kind,
            duration: asset.duration,
            width: asset.width,
            height: asset.height,
            ...(asset.thumbnailDataUrl ? { thumbnailDataUrl: asset.thumbnailDataUrl } : {}),
          })),
          ...(beats ? { beats } : {}),
          ...(captionsText ? { captionsText } : {}),
        },
      });
      const applied = applyAiPlan(current, result.plan);
      commit(applied.project);
      setAiPlanSummary(`${result.plan.summary}\n${applied.log.join(" · ")}\nProvayder: ${result.provider} (${result.model})`);
      setAiPlanPrompt("");
      notify("AI rejasi loyihaga qo‘llandi.");
    } catch (error) {
      setAiPlanSummary(`Xatolik: ${errorText(error)}`);
    } finally {
      setAiPlanBusy(false);
    }
  }, [aiPlanBusy, aiPlanFn, aiPlanPrompt, commit, notify]);

  const generateAiVideo = useCallback(async () => {
    const prompt = videoPrompt.trim();
    if (!prompt || generatingVideo) return;
    const provider = videoProviders.find((item) => item.available)?.id;
    if (!provider) {
      notify("AI video provayderi sozlanmagan (FAL_KEY yoki REPLICATE_API_TOKEN kerak).", true);
      return;
    }
    setGeneratingVideo({ provider, status: "Yuborilmoqda…" });
    try {
      const ownerToken = getOwnerToken();
      const start = await startVideoFn({
        data: {
          provider,
          prompt,
          ownerToken,
          ...(referenceImagePathRef.current ? { referenceImagePath: referenceImagePathRef.current } : {}),
        },
      });
      let job = start.job;
      for (let attempt = 0; attempt < 120; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const result = await pollVideoFn({ data: { job, ownerToken } });
        if (result.status === "processing") {
          setGeneratingVideo({ provider, status: result.detail ?? "Jarayonda…" });
          continue;
        }
        if (result.status === "completed") {
          const asset = result.asset;
          commit((current) => ({ ...current, media: [...current.media, asset] }));
          setGeneratingVideo(null);
          setVideoPrompt("");
          setMediaVersion((version) => version + 1);
          notify(`AI video tayyor: ${asset.name}`);
          return;
        }
        job = start.job;
      }
      throw new Error("AI video generatsiyasi juda uzoq davom etdi. Keyinroq eksportlar bo‘limidan tekshiring.");
    } catch (error) {
      notify(errorText(error), true);
      setGeneratingVideo(null);
    }
  }, [commit, generatingVideo, notify, pollVideoFn, startVideoFn, videoPrompt, videoProviders]);

  const uploadReferenceImage = useCallback(
    async (file: File) => {
      try {
        const ownerToken = getOwnerToken();
        const contentType = file.type || "image/jpeg";
        const launchData = telegramInitData();
        const { path } = await createUploadPathFn({
          data: {
            ownerToken,
            fileName: file.name.slice(0, 160),
            contentType,
            size: file.size,
            ...(launchData ? { initData: launchData } : {}),
          },
        });
        const { uploadPresigned } = await import("@vercel/blob/client");
        await uploadPresigned(path, file, {
          access: "private",
          contentType,
          multipart: false,
          handleUploadUrl: "/api/justedit/upload",
          clientPayload: JSON.stringify({ ownerToken, contentType, size: file.size }),
        });
        referenceImagePathRef.current = path;
        notify("Malumot rasmi yuklandi.");
      } catch (error) {
        notify(errorText(error), true);
      }
    },
    [createUploadPathFn, notify],
  );

  // ── Export ────────────────────────────────────────────────────────────────
  const startExport = useCallback(async () => {
    if (exportState.kind === "running") return;
    stopPlayback();
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportAbortRef.current = new AbortController();
    setExportState({ kind: "running", progress: 0 });
    try {
      const { exportJustEditProject } = await import("@/lib/justedit/export");
      await document.fonts.ready.catch(() => undefined);
      const blob = await exportJustEditProject({
        project: projectRef.current,
        media: runtimeMediaRef.current,
        duration: projectDuration(projectRef.current),
        quality: exportQuality,
        fps: projectRef.current.fps,
        format: exportFormat,
        onProgress: (progress) => setExportState({ kind: "running", progress }),
        signal: exportAbortRef.current.signal,
      });
      const url = URL.createObjectURL(blob);
      exportUrlRef.current = url;
      const base =
        (projectRef.current.name || "justedit")
          .replace(/[^\p{L}\p{N}]+/gu, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "justedit";
      const fileName = `${base}.${getRenderFileExtension(exportFormat)}`;
      setExportState({ kind: "done", url, fileName, sizeMb: (blob.size / (1024 * 1024)).toFixed(1) });
      void (async () => {
        try {
          const ownerToken = getOwnerToken();
          const { path } = await createExportPathFn({ data: { ownerToken, format: exportFormat } });
          const { uploadPresigned } = await import("@vercel/blob/client");
          const contentType = blob.type || (exportFormat === "webm" ? "video/webm" : "video/mp4");
          await uploadPresigned(path, blob, {
            access: "private",
            contentType,
            multipart: blob.size >= 16 * 1024 * 1024,
            handleUploadUrl: "/api/justedit/upload",
            clientPayload: JSON.stringify({ ownerToken, contentType, size: blob.size }),
          });
          await recordExportFn({
            data: {
              ownerToken,
              path,
              fileName,
              size: blob.size,
              projectId: projectRef.current.id,
              projectName: projectRef.current.name,
            },
          });
          void refreshCloudExports();
        } catch (error) {
          console.warn("[justedit] export cloud save failed", error);
        }
      })();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setExportState({ kind: "idle" });
        return;
      }
      setExportState({ kind: "error", message: errorText(error), detail: errorDetail(error) });
    }
  }, [createExportPathFn, exportFormat, exportQuality, exportState.kind, recordExportFn, refreshCloudExports, stopPlayback]);

  const cancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const deleteCloudExport = useCallback(
    async (id: string) => {
      try {
        await deleteExportFn({ data: { ownerToken: getOwnerToken(), id } });
        await refreshCloudExports();
      } catch (error) {
        notify(errorText(error), true);
      }
    },
    [deleteExportFn, notify, refreshCloudExports],
  );

  // ── Templates ─────────────────────────────────────────────────────────────
  const applyTemplate = useCallback(
    (templateId: string) => {
      commit((current) => {
        let next = { ...current };
        const start = playheadRef.current;
        if (templateId === "tiktok-intro") {
          next = addLayer(next, createTextLayer(next, { text: "WAIT FOR IT", start, duration: 1.2, y: 0.4, fontSize: 12, animationIn: "pop", animationLoop: "pulse", color: "#EEE8D8" }));
          next = addLayer(next, createTextLayer(next, { text: "JustEDIT", start: start + 1.2, duration: 2, y: 0.52, fontSize: 15, animationIn: "slide-up", animationLoop: "float", color: "#2FB8B0" }));
        } else if (templateId === "karaoke-reels") {
          const layer = createCaptionLayer(next, next.layers.find((item) => item.kind === "captions")?.kind === "captions" ? (next.layers.find((item) => item.kind === "captions") as JustEditCaptionLayer).captions : [], "karaoke-pop");
          next = addLayer(next, layer);
        } else if (templateId === "lower-third") {
          next = addLayer(next, createShapeLayer(next, { shape: "rect", width: 0.62, height: 0.1, fill: "rgba(3,4,10,0.72)", start, duration: 3 }));
          next = addLayer(next, createTextLayer(next, { text: "JustEDIT Studio", start, duration: 3, x: 0.42, y: 0.82, fontSize: 6, animationIn: "slide-up", color: "#EEE8D8" }));
        } else if (templateId === "neon-promo") {
          next = addLayer(next, createTextLayer(next, { text: "NEON", start, duration: 2.4, y: 0.46, fontSize: 18, color: "#2FB8B0", animationIn: "glitch", animationLoop: "pulse" }));
          next = addLayer(next, createParticleLayer(next, { start, duration: 2.4, color: "#2FB8B0" }));
        }
        return normalizeProject(next);
      });
      notify("Shablon loyihaga qo‘llandi.");
    },
    [commit, notify],
  );

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (mod && (event.key.toLowerCase() === "y" || (event.key.toLowerCase() === "z" && event.shiftKey))) {
        event.preventDefault();
        redo();
      } else if (event.key === " ") {
        event.preventDefault();
        togglePlay();
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedLayerId) {
        event.preventDefault();
        removeSelected();
      } else if (event.key === "s" && mod) {
        event.preventDefault();
        void saveProjectToCloud();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [redo, removeSelected, saveProjectToCloud, selectedLayerId, togglePlay, undo]);

  // ── Render helpers ────────────────────────────────────────────────────────
  const tabs: { id: SidebarTab; label: string; adminOnly?: boolean }[] = [
    { id: "media", label: "Media" },
    { id: "audio", label: "Audio" },
    { id: "text", label: "Text" },
    { id: "captions", label: "Captions" },
    { id: "effects", label: "Effekts" },
    { id: "transitions", label: "O‘tish" },
    { id: "stickers", label: "Stickers" },
    { id: "templates", label: "Shablon" },
    { id: "projects", label: "Loyihalar" },
    { id: "ai", label: "AI", adminOnly: true },
    { id: "motion", label: "Motion Pro", adminOnly: true },
  ];
  const visibleTabs = tabs.filter((tab) => !tab.adminOnly || isAdmin);
  const canUndo = pastRef.current.length > 0;
  const canRedo = futureRef.current.length > 0;

  function applyKeyframeToSelected() {
    if (!selectedLayer) return;
    const prop = newKfProp;
    const localTime = clamp(playheadRef.current - selectedLayer.start, 0, selectedLayer.duration);
    const value = Number.isFinite(Number(newKfValue)) ? Number(newKfValue) : 1;
    const keyframe: JustEditKeyframe = {
      id: makeId("kf"),
      time: localTime,
      value,
      easing: newKfEasing,
      ...(newKfEasing === "bezier" ? { bezier: [0.25, 0.1, 0.25, 1] as [number, number, number, number] } : {}),
    };
    updateSelected((layer) => ({ ...layer, keyframes: setKeyframe(layer.keyframes, prop, keyframe) }));
    setSelectedKeyframe({ prop, id: keyframe.id });
    notify(`Keyframe qo‘shildi: ${prop} @ ${localTime.toFixed(2)}s`);
  }

  function editKeyframeEasing(prop: JustEditAnimProp, keyframeId: string, patch: Partial<JustEditKeyframe>) {
    updateSelected((layer) => {
      const frames = layer.keyframes[prop] ?? [];
      const next = frames.map((frame) => (frame.id === keyframeId ? { ...frame, ...patch } : frame));
      return { ...layer, keyframes: { ...layer.keyframes, [prop]: next } };
    });
  }

  function deleteKeyframe(prop: JustEditAnimProp, keyframeId: string) {
    updateSelected((layer) => ({ ...layer, keyframes: removeKeyframe(layer.keyframes, prop, keyframeId) }));
    if (selectedKeyframe?.id === keyframeId) setSelectedKeyframe(null);
  }

  function savePreset(kind: JustEditPreset["kind"]) {
    if (!selectedLayer) return;
    const name = window.prompt("Preset nomi:", `${selectedLayer.name} preseti`)?.trim();
    if (!name) return;
    const preset: JustEditPreset = {
      id: makeId("preset"),
      name,
      kind,
      effects: kind === "effects" ? selectedLayer.effects.map((effect) => ({ ...effect })) : undefined,
      layer: kind === "layer" ? (JSON.parse(JSON.stringify(selectedLayer)) as JustEditLayer) : undefined,
    };
    persistPresets([preset, ...presets]);
    notify("Preset saqlandi.");
  }

  function applyPreset(preset: JustEditPreset) {
    if (preset.kind === "effects" && preset.effects && selectedLayer) {
      updateSelected((layer) => ({ ...layer, effects: preset.effects!.map((effect) => ({ ...effect })) }));
      notify("Preset effektlari qo‘llandi.");
    } else if (preset.layer) {
      const clone: JustEditLayer = {
        ...(JSON.parse(JSON.stringify(preset.layer)) as JustEditLayer),
        id: makeId("layer"),
        start: playheadRef.current,
      };
      commit((current) => addLayer(current, clone));
      notify("Preset qatlami qo‘shildi.");
    }
  }

  function exportPresets() {
    downloadTextFile("justedit-presets.json", JSON.stringify(presets, null, 2), "application/json");
  }

  async function importPresets(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as JustEditPreset[];
      if (!Array.isArray(parsed)) throw new Error("Preset fayli noto‘g‘ri.");
      const merged = [...parsed, ...presets].slice(0, 60);
      persistPresets(merged);
      notify("Presetlar import qilindi.");
    } catch (error) {
      notify(errorText(error), true);
    }
  }

  const previewLayers = activeLayersAt(project, playhead);
  const selectedTrack = selectedLayer ? project.tracks.find((track) => track.id === selectedLayer.trackId) ?? null : null;
  const graphFrames = selectedLayer ? selectedLayer.keyframes[graphProp] ?? [] : [];
  const activeKeyframe = selectedKeyframe
    ? (selectedLayer?.keyframes[selectedKeyframe.prop] ?? []).find((frame) => frame.id === selectedKeyframe.id) ?? null
    : graphFrames[0] ?? null;

  return (
    <section
      className="relative flex flex-col gap-3 overflow-hidden rounded-3xl border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(47,184,176,0.16),transparent_45%),linear-gradient(180deg,#0b0e17_0%,#070910_55%,#04050a_100%)] p-3 text-foreground shadow-[0_24px_80px_-40px_rgba(0,0,0,0.9)] sm:p-4"
      aria-label="JustEDIT Studio"
    >
      <input
        ref={mediaInputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void importFiles(files);
        }}
      />
      <input
        ref={captionInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,text/plain"
        className="sr-only"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void importSubtitleFile(file);
        }}
      />
      <input
        ref={presetInputRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void importPresets(file);
        }}
      />
      <input
        ref={referenceImageRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void uploadReferenceImage(file);
        }}
      />

      {recoveryProject && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2FB8B0]/40 bg-[#2FB8B0]/10 px-3 py-2 text-xs">
          <span>Saqlanmagan JustEDIT loyihasi topildi ({recoveryProject.layers.length} qatlam).</span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                pastRef.current = [];
                futureRef.current = [];
                projectRef.current = recoveryProject;
                setProject(recoveryProject);
                setLoadedCloudId(recoveryProject.id);
                setRecoveryProject(null);
                notify("Loyiha tiklandi.");
              }}
              className="rounded-md bg-[#2FB8B0] px-2 py-1 font-semibold text-[#03040a]"
            >
              Tiklash
            </button>
            <button
              type="button"
              onClick={() => {
                window.localStorage.removeItem(AUTOSAVE_KEY);
                setRecoveryProject(null);
              }}
              className="rounded-md border border-border px-2 py-1"
            >
              O‘chirish
            </button>
          </span>
        </div>
      )}

      <header className="sticky top-0 z-30 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#0b0e17]/85 px-3 py-2 shadow-[0_12px_40px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#2FB8B0]/15 text-[#2FB8B0]">
            <Clapperboard className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <input
              value={project.name}
              onChange={(event) => commit((current) => ({ ...current, name: event.currentTarget.value.slice(0, 100) }), false)}
              aria-label="Loyiha nomi"
              className="w-full truncate rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold outline-none transition focus:border-white/15 focus:bg-white/5"
            />
            <span className="flex items-center gap-1 px-1 text-[9px] text-white/45">
              <Check className="size-2.5 text-[#2FB8B0]" aria-hidden="true" /> {saveStatus}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={undo} disabled={!canUndo} title="Bekor qilish (Ctrl+Z)" aria-label="Bekor qilish" className="grid size-8 place-items-center rounded-xl border border-white/10 bg-white/5 transition hover:bg-white/10 disabled:opacity-35">
            <Undo2 className="size-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={redo} disabled={!canRedo} title="Qaytarish (Ctrl+Y)" aria-label="Qaytarish" className="grid size-8 place-items-center rounded-xl border border-white/10 bg-white/5 transition hover:bg-white/10 disabled:opacity-35">
            <Redo2 className="size-3.5" aria-hidden="true" />
          </button>
          <button type="button" onClick={togglePlay} className="grid size-8 place-items-center rounded-xl border border-white/10 bg-white/5 transition hover:bg-white/10" aria-label={playing ? "To‘xtatish" : "Ko‘rish"}>
            {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={saveProjectToCloud}
            disabled={cloudBusy === "save"}
            className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-medium transition hover:bg-white/10 disabled:opacity-50 sm:inline-flex"
          >
            <Save className="size-3.5" aria-hidden="true" />
            {cloudBusy === "save" ? "Saqlanmoqda…" : "Saqlash"}
          </button>
          <label className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] text-white/70">
            <span className="hidden sm:inline">Sifat</span>
            <select
              value={exportQuality}
              onChange={(event) => setExportQuality(event.currentTarget.value as JustEditRenderQuality)}
              aria-label="Eksport sifati"
              className="bg-transparent text-[10px] font-semibold outline-none"
            >
              <option value="720p" className="text-black">HD 720p</option>
              <option value="1080p" className="text-black">FHD 1080p</option>
              <option value="2k" className="text-black">2K</option>
              <option value="4k" className="text-black">4K UHD</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2FB8B0] px-3.5 py-2 text-xs font-bold text-[#03040a] shadow-[0_8px_24px_-8px_rgba(47,184,176,0.9)] transition hover:bg-[#4fd1c9]"
          >
            <Download className="size-3.5" aria-hidden="true" /> Eksport
          </button>
        </div>
      </header>

      <AnimatePresence>
        {notice && (
          <motion.div
            ref={noticeRef}
            role="status"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "pointer-events-none fixed bottom-24 left-1/2 z-[60] max-w-[92vw] -translate-x-1/2 rounded-full border px-4 py-2 text-xs shadow-2xl backdrop-blur-xl",
              noticeError ? "border-destructive/50 bg-[#2a0d10]/90 text-red-200" : "border-[#2FB8B0]/50 bg-[#06181a]/90 text-[#8bf0e8]",
            )}
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>
      {importBusy && (
        <div className="pointer-events-none fixed left-1/2 top-20 z-[60] -translate-x-1/2 rounded-full border border-[#2FB8B0]/40 bg-[#06181a]/90 px-4 py-2 text-[11px] text-[#8bf0e8] shadow-xl backdrop-blur-xl">
          {importBusy}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,232px)_minmax(0,1fr)_minmax(0,286px)] lg:items-start">
        <aside className="order-2 rounded-2xl border border-white/10 bg-white/[0.04] p-2 backdrop-blur lg:order-none lg:col-start-1 lg:row-start-1">
          <div className="flex gap-1 overflow-x-auto pb-1 lg:grid lg:grid-cols-3 lg:overflow-visible lg:pb-0">
            {visibleTabs.map((tab) => {
              const Icon = TAB_ICONS[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={sidebarTab === tab.id}
                  onClick={() => setSidebarTab(tab.id)}
                  className={cn(
                    "flex min-w-[58px] flex-col items-center gap-0.5 rounded-xl px-1.5 py-1.5 text-[9px] font-medium transition",
                    sidebarTab === tab.id
                      ? "bg-[#2FB8B0]/15 text-[#2FB8B0] ring-1 ring-[#2FB8B0]/50"
                      : "text-white/55 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 max-h-[420px] overflow-auto pr-1 text-xs">
            {sidebarTab === "media" && (
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => mediaInputRef.current?.click()} className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent">
                  <UploadCloud className="size-3.5" aria-hidden="true" /> Video / rasm / audio yuklash
                </button>
                {project.media.length === 0 && (
                  <p className="rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                    Media kutubxonasi bo‘sh. Fayl yuklang — u shu yerda va timeline’da ishlatiladi.
                  </p>
                )}
                {project.media.map((asset) => (
                  <div key={asset.id} className="flex items-center gap-2 rounded-lg border border-border p-2">
                    <div className="size-12 shrink-0 overflow-hidden rounded bg-black/40">
                      {asset.thumbnailDataUrl ? (
                        <img src={asset.thumbnailDataUrl} alt="" className="size-full object-cover" />
                      ) : (
                        <span className="grid size-full place-items-center text-[9px] text-muted-foreground">{asset.kind}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium">{asset.name}</p>
                      <p className="text-[9px] text-muted-foreground">
                        {asset.kind} · {asset.duration ? `${asset.duration.toFixed(1)}s` : "—"}
                        {asset.blobPath ? " · bulutda" : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button
                          type="button"
                          draggable
                          onDragStart={(event) => event.dataTransfer.setData("text/justedit-media", asset.id)}
                          onClick={() => addMediaAssetToTimeline(asset.id)}
                          className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                        >
                          Timeline’ga qo‘shish
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sidebarTab === "audio" && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1">
                  {SFX_LIST.map((effect) => (
                    <button
                      key={effect.id}
                      type="button"
                      onClick={() => addSoundEffect(effect.id)}
                      className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent"
                    >
                      + {effect.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={analyzeBeats} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
                    Beatni aniqlash
                  </button>
                  <button type="button" onClick={snapLayersToBeats} disabled={!beatsInfo} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent disabled:opacity-40">
                    Beatga tekislash
                  </button>
                </div>
                {beatsInfo && (
                  <p className="text-[10px] text-[#2FB8B0]">BPM: {beatsInfo.bpm} · {beatsInfo.beats.length} beat</p>
                )}
                <p className="text-[10px] text-muted-foreground">
                  Audio treklar timeline’da waveform bilan ko‘rinadi; tanlangan audio qatlamning ovoz balandligi, fade va tezligini o‘ng panelda o‘zgartirasiz.
                </p>
                {(() => {
                  const selectedAudio = selectedLayer?.kind === "audio" ? selectedLayer : null;
                  const audioAsset =
                    project.media.find((asset) => asset.kind === "audio" && (!selectedAudio || asset.id === selectedAudio.mediaId)) ??
                    project.media.find((asset) => asset.kind === "audio");
                  if (!audioAsset) return null;
                  return (
                    <AudioWaveformPreview
                      peaks={waveformsRef.current.get(audioAsset.id) ?? []}
                      duration={audioAsset.duration}
                      label={audioAsset.name}
                    />
                  );
                })()}
                <button
                  type="button"
                  onClick={() => void exportAudioMp3()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-1.5 text-[10px] font-medium hover:bg-accent"
                >
                  <Music2 className="size-3" aria-hidden="true" /> MP3 audio eksport (ffmpeg.wasm)
                </button>
                <div className="flex flex-col gap-1">
                  {project.media.filter((asset) => asset.kind === "audio").map((asset) => (
                    <button key={asset.id} type="button" onClick={() => addMediaAssetToTimeline(asset.id)} className="rounded-lg border border-border px-2 py-1.5 text-left text-[10px] hover:bg-accent">
                      {asset.name} ({asset.duration.toFixed(1)}s)
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sidebarTab === "text" && (
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => addTextLayer()} className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent">
                  + Matn qatlami
                </button>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => addShape("rect")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">To‘g‘ri to‘rtburchak</button>
                  <button type="button" onClick={() => addShape("ellipse")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Doira</button>
                  <button type="button" onClick={() => addShape("line")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Chiziq</button>
                  <button type="button" onClick={() => addShape("bezier")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Bézier shakl</button>
                  <button type="button" onClick={addParticles} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Zarrachalar</button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Matn, shakl va zarrachalar qatlamlari tanlangach, o‘ng panelda uslub, animatsiya va joylashuvni tahrirlaysiz.
                </p>
              </div>
            )}

            {sidebarTab === "captions" && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => void generateCaptions()} disabled={captionBusy} className="rounded-md bg-[#2FB8B0] px-2 py-1 text-[10px] font-semibold text-[#03040a] disabled:opacity-50">
                    {captionBusy ? "AI subtitr…" : "AI subtitr yaratish"}
                  </button>
                  <button type="button" onClick={addManualCaption} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
                    + Qo‘lda
                  </button>
                  <button type="button" onClick={() => captionInputRef.current?.click()} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
                    SRT/VTT import
                  </button>
                </div>
                {captionMessage && <p className="text-[10px] text-muted-foreground">{captionMessage}</p>}
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    disabled={!captionLayer}
                    onClick={() => captionLayer && downloadTextFile("subtitr.srt", serializeSrt(captionLayer.captions), "application/x-subrip")}
                    className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent disabled:opacity-40"
                  >
                    SRT eksport
                  </button>
                  <button
                    type="button"
                    disabled={!captionLayer}
                    onClick={() => captionLayer && downloadTextFile("subtitr.vtt", serializeVtt(captionLayer.captions), "text/vtt")}
                    className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent disabled:opacity-40"
                  >
                    VTT eksport
                  </button>
                </div>
                {!captionLayer && <p className="text-[10px] text-muted-foreground">Avval audio qo‘shib, AI subtitr yarating yoki SRT/VTT import qiling.</p>}
                {captionLayer && (
                  <>
                    <div className="flex flex-wrap gap-1">
                      {JUSTEDIT_CAPTION_TEMPLATES.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          aria-pressed={captionLayer.style.templateId === template.id}
                          onClick={() => updateCaptionLayer((layer) => ({ ...layer, style: { ...getCaptionTemplate(template.id) } }))}
                          className={cn(
                            "rounded-md border px-2 py-1 text-[10px]",
                            captionLayer.style.templateId === template.id ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border",
                          )}
                        >
                          {template.label}
                        </button>
                      ))}
                    </div>
                    <div className="max-h-56 overflow-auto rounded-lg border border-border">
                      {captionLayer.captions.map((caption, index) => (
                        <div key={caption.id} className="border-b border-border/50 p-2 last:border-b-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[9px] text-muted-foreground">#{index + 1}</span>
                            <button
                              type="button"
                              onClick={() => updateCaptionLayer((layer) => ({ ...layer, captions: layer.captions.filter((item) => item.id !== caption.id) }))}
                              className="text-[9px] text-destructive"
                            >
                              o‘chirish
                            </button>
                          </div>
                          <input
                            value={caption.text}
                            onChange={(event) => editCaption(caption.id, { text: event.currentTarget.value })}
                            className="mt-1 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                          />
                          <div className="mt-1 flex gap-1">
                            <input
                              type="number"
                              step={0.05}
                              value={Number(caption.start.toFixed(2))}
                              onChange={(event) => editCaption(caption.id, { start: Number(event.currentTarget.value) })}
                              className="w-1/2 rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
                              aria-label="Boshlanish vaqti"
                            />
                            <input
                              type="number"
                              step={0.05}
                              value={Number(caption.end.toFixed(2))}
                              onChange={(event) => editCaption(caption.id, { end: Number(event.currentTarget.value) })}
                              className="w-1/2 rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
                              aria-label="Tugash vaqti"
                            />
                          </div>
                          {caption.words.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {caption.words.map((word, wordIndex) => (
                                <span key={`${caption.id}-${wordIndex}`} className="rounded border border-border/60 px-1 py-0.5 text-[9px]">
                                  {word.text} {word.start.toFixed(2)}–{word.end.toFixed(2)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {sidebarTab === "effects" && (
              <div className="flex flex-col gap-2">
                {!selectedLayer || selectedLayer.kind === "audio" ? (
                  <p className="text-[10px] text-muted-foreground">Effekt qo‘shish uchun video, rasm, matn yoki shakl qatlamini tanlang.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1">
                      {JUSTEDIT_EFFECTS.map((effect) => (
                        <button
                          key={effect.id}
                          type="button"
                          onClick={() =>
                            updateSelected((layer) => ({
                              ...layer,
                              effects: [...layer.effects.filter((item) => item.id !== effect.id), { id: effect.id, intensity: effect.defaultValue }],
                            }))
                          }
                          className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent"
                        >
                          + {effect.label}
                        </button>
                      ))}
                    </div>
                    {selectedLayer.effects.length === 0 && <p className="text-[10px] text-muted-foreground">Hozircha effekt yo‘q.</p>}
                    {selectedLayer.effects.map((effect) => {
                      const def = JUSTEDIT_EFFECTS.find((item) => item.id === effect.id);
                      return (
                        <div key={effect.id} className="rounded-lg border border-border p-2">
                          <div className="flex items-center justify-between text-[10px]">
                            <span>{def?.label ?? effect.id}</span>
                            <button
                              type="button"
                              onClick={() => updateSelected((layer) => ({ ...layer, effects: layer.effects.filter((item) => item.id !== effect.id) }))}
                              className="text-destructive"
                            >
                              olib tashlash
                            </button>
                          </div>
                          <input
                            type="range"
                            min={def?.min ?? 0}
                            max={def?.max ?? 100}
                            step={1}
                            value={effect.intensity}
                            onChange={(event) =>
                              updateSelected(
                                (layer) => ({
                                  ...layer,
                                  effects: layer.effects.map((item) =>
                                    item.id === effect.id ? { ...item, intensity: Number(event.currentTarget.value) } : item,
                                  ),
                                }),
                                false,
                              )
                            }
                            className="mt-1 w-full accent-[#2FB8B0]"
                          />
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}

            {sidebarTab === "transitions" && (
              <div className="flex flex-col gap-2">
                {selectedLayer && (selectedLayer.kind === "video" || selectedLayer.kind === "image") ? (
                  <>
                    <p className="text-[10px] text-muted-foreground">Tanlangan klipdan oldingi klipga o‘tish effekti.</p>
                    <div className="flex flex-wrap gap-1">
                      {JUSTEDIT_TRANSITIONS.map((transition) => (
                        <button
                          key={transition.id}
                          type="button"
                          onClick={() =>
                            updateSelected((layer) =>
                              layer.kind === "video" || layer.kind === "image"
                                ? { ...layer, transitionIn: { kind: transition.id as JustEditTransitionKind, duration: 0.5 } }
                                : layer,
                            )
                          }
                          className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent"
                        >
                          {transition.label}
                        </button>
                      ))}
                    </div>
                    {selectedLayer.kind === "video" || selectedLayer.kind === "image" ? (
                      selectedLayer.transitionIn ? (
                        <div className="rounded-lg border border-border p-2 text-[10px]">
                          <p>Tur: {selectedLayer.transitionIn.kind}</p>
                          <label className="mt-1 block">
                            Davomiyligi: {selectedLayer.transitionIn.duration.toFixed(2)}s
                            <input
                              type="range"
                              min={0.1}
                              max={2}
                              step={0.1}
                              value={selectedLayer.transitionIn.duration}
                              onChange={(event) =>
                                updateSelected(
                                  (layer) =>
                                    layer.kind === "video" || layer.kind === "image"
                                      ? { ...layer, transitionIn: layer.transitionIn ? { ...layer.transitionIn, duration: Number(event.currentTarget.value) } : null }
                                      : layer,
                                  false,
                                )
                              }
                              className="w-full accent-[#2FB8B0]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => updateSelected((layer) => (layer.kind === "video" || layer.kind === "image" ? { ...layer, transitionIn: null } : layer))}
                            className="mt-1 text-destructive"
                          >
                            O‘tishni olib tashlash
                          </button>
                        </div>
                      ) : (
                        <p className="text-[10px] text-muted-foreground">Hozircha o‘tish tanlanmagan.</p>
                      )
                    ) : null}
                  </>
                ) : (
                  <p className="text-[10px] text-muted-foreground">O‘tish uchun video yoki rasm qatlamini tanlang.</p>
                )}
              </div>
            )}

            {sidebarTab === "stickers" && (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-4 gap-1">
                  {STICKERS.map((sticker) => (
                    <button key={sticker} type="button" onClick={() => addSticker(sticker)} className="rounded-md border border-border py-2 text-lg hover:bg-accent">
                      {sticker}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground">Animatsiyali Lottie stikerlar (lottie-web)</p>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { label: "Turquoise", color: "#2FB8B0", emoji: "✨" },
                    { label: "Neon", color: "#EEE8D8", emoji: "⭐" },
                    { label: "Red", color: "#FF5A4E", emoji: "🔥" },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => addSticker(item.emoji)}
                      className="rounded-lg border border-border p-1 transition hover:bg-accent"
                    >
                      <LottieSticker color={item.color} label={item.label} />
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => addShape("rect")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Shakl</button>
                  <button type="button" onClick={addParticles} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">Zarrachalar</button>
                </div>
              </div>
            )}

            {sidebarTab === "templates" && (
              <div className="flex flex-col gap-2">
                {[
                  { id: "tiktok-intro", label: "TikTok intro (WAIT FOR IT)", scene: "WAIT FOR IT", accent: "#2FB8B0" },
                  { id: "karaoke-reels", label: "Karaoke Reels subtitr shabloni", scene: "KARAOKE", accent: "#FF5A4E" },
                  { id: "lower-third", label: "Lower third (ism paneli)", scene: "LOWER THIRD", accent: "#EEE8D8" },
                  { id: "neon-promo", label: "Neon promo (matn + zarrachalar)", scene: "NEON", accent: "#2FB8B0" },
                ].map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onMouseEnter={() => setTemplatePreviewId(template.id)}
                    onFocus={() => setTemplatePreviewId(template.id)}
                    onClick={() => {
                      setTemplatePreviewId(template.id);
                      applyTemplate(template.id);
                    }}
                    className="rounded-lg border border-border px-2 py-2 text-left text-[11px] hover:bg-accent"
                  >
                    {template.label}
                  </button>
                ))}
                <div className="mx-auto w-full max-w-[132px]">
                  <LazyTemplatePreview
                    label={
                      [
                        { id: "tiktok-intro", scene: "WAIT FOR IT", accent: "#2FB8B0" },
                        { id: "karaoke-reels", scene: "KARAOKE", accent: "#FF5A4E" },
                        { id: "lower-third", scene: "LOWER THIRD", accent: "#EEE8D8" },
                        { id: "neon-promo", scene: "NEON", accent: "#2FB8B0" },
                      ].find((item) => item.id === templatePreviewId)?.scene ?? "WAIT FOR IT"
                    }
                    accent={
                      [
                        { id: "tiktok-intro", accent: "#2FB8B0" },
                        { id: "karaoke-reels", accent: "#FF5A4E" },
                        { id: "lower-third", accent: "#EEE8D8" },
                        { id: "neon-promo", accent: "#2FB8B0" },
                      ].find((item) => item.id === templatePreviewId)?.accent ?? "#2FB8B0"
                    }
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Shablonlar playheaddan boshlab haqiqiy tahrirlanadigan qatlamlar qo‘shadi. Preview Remotion Player’da chiqadi.</p>
              </div>
            )}

            {sidebarTab === "projects" && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={startNewProject} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
                    + Yangi loyiha
                  </button>
                  <button type="button" onClick={() => void saveProjectToCloud()} disabled={cloudBusy === "save"} className="rounded-md bg-[#2FB8B0] px-2 py-1 text-[10px] font-semibold text-[#03040a] disabled:opacity-50">
                    Bulutga saqlash
                  </button>
                </div>
                <h4 className="mt-1 text-[10px] font-semibold text-muted-foreground">Bulutdagi loyihalar</h4>
                {cloudProjects.length === 0 && <p className="text-[10px] text-muted-foreground">Hozircha saqlangan loyiha yo‘q.</p>}
                {cloudProjects.map((item) => (
                  <div key={item.id} className="rounded-lg border border-border p-2">
                    <p className="truncate text-[11px] font-medium">{item.name}</p>
                    <p className="text-[9px] text-muted-foreground">
                      {item.aspect} · {item.layerCount} qatlam · {new Date(item.updatedAt).toLocaleString("uz-UZ")}
                    </p>
                    <div className="mt-1 flex gap-1">
                      <button type="button" onClick={() => void openCloudProject(item.id)} disabled={cloudBusy === `open:${item.id}`} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">
                        Ochish
                      </button>
                      <button type="button" onClick={() => void deleteCloudProject(item.id)} className="rounded border border-border px-1.5 py-0.5 text-[9px] text-destructive hover:bg-accent">
                        O‘chirish
                      </button>
                    </div>
                  </div>
                ))}
                {loadedCloudId && versions.length > 0 && (
                  <>
                    <h4 className="mt-1 text-[10px] font-semibold text-muted-foreground">Versiyalar</h4>
                    {versions.map((version) => (
                      <button key={version.path} type="button" onClick={() => void loadVersion(version)} className="rounded border border-border px-2 py-1 text-left text-[9px] hover:bg-accent">
                        {new Date(version.at).toLocaleString("uz-UZ")}
                      </button>
                    ))}
                  </>
                )}
                <h4 className="mt-1 text-[10px] font-semibold text-muted-foreground">Saqlangan eksportlar</h4>
                <button type="button" onClick={() => void refreshCloudExports()} className="self-start rounded border border-border px-2 py-0.5 text-[9px] hover:bg-accent">
                  Yangilash
                </button>
                {cloudExports.length === 0 && <p className="text-[10px] text-muted-foreground">Eksportlar hali yo‘q.</p>}
                {cloudExports.map((item) => (
                  <div key={item.id} className="rounded-lg border border-border p-2">
                    <p className="truncate text-[10px] font-medium">{item.fileName}</p>
                    <p className="text-[9px] text-muted-foreground">{(item.size / (1024 * 1024)).toFixed(1)} MB · {new Date(item.createdAt).toLocaleString("uz-UZ")}</p>
                    <div className="mt-1 flex gap-1">
                      <a href={item.url} download={item.fileName} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">
                        Yuklab olish
                      </a>
                      <button type="button" onClick={() => void deleteCloudExport(item.id)} className="rounded border border-border px-1.5 py-0.5 text-[9px] text-destructive hover:bg-accent">
                        O‘chirish
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {sidebarTab === "ai" && isAdmin && (
              <div className="flex flex-col gap-2">
                <div className="rounded-lg border border-border p-2 text-[10px]">
                  <p className="font-semibold">Provayderlar</p>
                  {aiProviders.length === 0 && <p className="text-muted-foreground">AI holati yuklanmoqda…</p>}
                  {aiProviders.map((provider) => (
                    <p key={provider.id} className={provider.available ? "text-[#2FB8B0]" : "text-muted-foreground"}>
                      {provider.priority + 1}. {provider.label} — {provider.available ? "tayyor" : "kalit yo‘q"}
                    </p>
                  ))}
                </div>
                <h4 className="text-[10px] font-semibold">AI Video Editor (reja)</h4>
                <textarea
                  value={aiPlanPrompt}
                  onChange={(event) => setAiPlanPrompt(event.currentTarget.value)}
                  rows={3}
                  placeholder="Masalan: 15 soniyalik kinematik edit, qizil neon matn, beatlarga mos kesimlar…"
                  className="w-full rounded-lg border border-border bg-background/70 px-2 py-1.5 text-[11px]"
                />
                <button type="button" onClick={() => void runAiPlan()} disabled={aiPlanBusy} className="rounded-md bg-[#2FB8B0] px-2 py-1.5 text-[10px] font-semibold text-[#03040a] disabled:opacity-50">
                  {aiPlanBusy ? "AI o‘ylayapti…" : "AI bilan loyiha yaratish"}
                </button>
                {aiPlanSummary && <pre className="whitespace-pre-wrap rounded-lg border border-border bg-background/60 p-2 text-[9px]">{aiPlanSummary}</pre>}
                <h4 className="text-[10px] font-semibold">AI Administrator</h4>
                <div className="max-h-44 overflow-auto rounded-lg border border-border p-2 text-[10px]">
                  {aiMessages.length === 0 && <p className="text-muted-foreground">Admin yordamchiga savol bering: statistika, loyihalar, eksportlar…</p>}
                  {aiMessages.map((message, index) => (
                    <p key={index} className={message.role === "user" ? "mb-1 text-foreground" : "mb-2 text-muted-foreground"}>
                      <strong>{message.role === "user" ? "Siz" : "AI"}:</strong> {message.content}
                    </p>
                  ))}
                </div>
                {aiPending && (
                  <div className="rounded-lg border border-[#E0A458]/50 bg-[#E0A458]/10 p-2 text-[10px]">
                    <p>Tasdiq kerak: <strong>{aiPending.name}</strong></p>
                    <pre className="whitespace-pre-wrap break-all text-[9px]">{JSON.stringify(aiPending.args)}</pre>
                    <div className="mt-1 flex gap-1">
                      <button type="button" onClick={() => void confirmAiPending()} disabled={aiBusy} className="rounded bg-[#E0A458] px-2 py-0.5 font-semibold text-[#03040a]">
                        Tasdiqlash
                      </button>
                      <button type="button" onClick={() => setAiPending(null)} className="rounded border border-border px-2 py-0.5">
                        Bekor qilish
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex gap-1">
                  <input
                    value={aiInput}
                    onChange={(event) => setAiInput(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void sendAiMessage();
                    }}
                    placeholder="Admin yordamchiga yozing…"
                    className="min-w-0 flex-1 rounded-lg border border-border bg-background/70 px-2 py-1.5 text-[11px]"
                  />
                  <button type="button" onClick={() => void sendAiMessage()} disabled={aiBusy} className="rounded-md border border-border px-2 text-[10px] hover:bg-accent disabled:opacity-50">
                    Yuborish
                  </button>
                </div>
                {aiToolsLog.length > 0 && (
                  <div className="rounded-lg border border-border p-2 text-[9px] text-muted-foreground">
                    <p className="font-semibold text-foreground">Tool tarixi</p>
                    {aiToolsLog.slice(-5).map((tool, index) => (
                      <p key={index} className={tool.ok ? "" : "text-destructive"}>
                        {tool.name}: {tool.result.slice(0, 80)}
                      </p>
                    ))}
                  </div>
                )}
                <h4 className="text-[10px] font-semibold">AI video generatsiya</h4>
                <p className="text-[9px] text-muted-foreground">
                  {videoProviders.length === 0
                    ? "Provayderlar aniqlanmoqda…"
                    : videoProviders.map((provider) => `${provider.label}: ${provider.available ? provider.model : "kalit yo‘q"}`).join(" · ")}
                </p>
                <textarea
                  value={videoPrompt}
                  onChange={(event) => setVideoPrompt(event.currentTarget.value)}
                  rows={2}
                  placeholder="Video prompti: masalan, tunda neon shahar ustida kamera parvoz qiladi…"
                  className="w-full rounded-lg border border-border bg-background/70 px-2 py-1.5 text-[11px]"
                />
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => referenceImageRef.current?.click()} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
                    Malumot rasmi (ixtiyoriy)
                  </button>
                  <button type="button" onClick={() => void generateAiVideo()} disabled={Boolean(generatingVideo)} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent disabled:opacity-50">
                    {generatingVideo ? `Generatsiya: ${generatingVideo.status}` : "AI video yaratish"}
                  </button>
                </div>
                <h4 className="text-[10px] font-semibold">Audit jurnali</h4>
                <div className="max-h-32 overflow-auto rounded-lg border border-border p-2 text-[9px] text-muted-foreground">
                  {auditLog.length === 0 && <p>Yozuv yo‘q.</p>}
                  {auditLog.slice(0, 8).map((entry, index) => (
                    <p key={index} className={entry.ok ? "" : "text-destructive"}>
                      {new Date(entry.at).toLocaleString("uz-UZ")} · {entry.tool} · {entry.result.slice(0, 60)}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {sidebarTab === "motion" && isAdmin && (
              <div className="flex flex-col gap-2">
                {!selectedLayer ? (
                  <p className="text-[10px] text-muted-foreground">Motion Studio uchun qatlam tanlang.</p>
                ) : (
                  <>
                    <h4 className="text-[10px] font-semibold">Keyframe qo‘shish</h4>
                    <div className="flex flex-wrap gap-1">
                      <select value={newKfProp} onChange={(event) => setNewKfProp(event.currentTarget.value as JustEditAnimProp)} className="rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]">
                        {ANIM_PROPS.map((prop) => (
                          <option key={prop.id} value={prop.id}>{prop.label}</option>
                        ))}
                      </select>
                      <input value={newKfValue} onChange={(event) => setNewKfValue(event.currentTarget.value)} aria-label="Keyframe qiymati" className="w-16 rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]" />
                      <select value={newKfEasing} onChange={(event) => setNewKfEasing(event.currentTarget.value as JustEditEasing)} className="rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]">
                        {EASINGS.map((easing) => (
                          <option key={easing} value={easing}>{easing}</option>
                        ))}
                      </select>
                      <button type="button" onClick={applyKeyframeToSelected} className="rounded bg-[#2FB8B0] px-2 py-0.5 text-[10px] font-semibold text-[#03040a]">
                        + Keyframe
                      </button>
                    </div>
                    <p className="text-[9px] text-muted-foreground">Joriy playhead: {clamp(playhead - selectedLayer.start, 0, selectedLayer.duration).toFixed(2)}s</p>
                    <h4 className="text-[10px] font-semibold">Keyframelar ({graphProp})</h4>
                    <div className="flex flex-wrap gap-1">
                      {ANIM_PROPS.map((prop) => (
                        <button
                          key={prop.id}
                          type="button"
                          aria-pressed={graphProp === prop.id}
                          onClick={() => setGraphProp(prop.id)}
                          className={cn("rounded border px-1.5 py-0.5 text-[9px]", graphProp === prop.id ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
                        >
                          {prop.label} ({(selectedLayer.keyframes[prop.id] ?? []).length})
                        </button>
                      ))}
                    </div>
                    <div className="max-h-28 overflow-auto rounded-lg border border-border p-1 text-[9px]">
                      {(selectedLayer.keyframes[graphProp] ?? []).length === 0 && <p className="text-muted-foreground">Keyframe yo‘q.</p>}
                      {(selectedLayer.keyframes[graphProp] ?? []).map((frame) => (
                        <div key={frame.id} className="flex items-center justify-between gap-1 border-b border-border/40 py-0.5 last:border-b-0">
                          <button
                            type="button"
                            onClick={() => setSelectedKeyframe({ prop: graphProp, id: frame.id })}
                            className={cn("text-left", selectedKeyframe?.id === frame.id ? "text-[#2FB8B0]" : "")}
                          >
                            {frame.time.toFixed(2)}s · {frame.value.toFixed(2)} · {frame.easing}
                          </button>
                          <button type="button" onClick={() => deleteKeyframe(graphProp, frame.id)} className="text-destructive">
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <MotionNodeGraph project={project} selectedLayerId={selectedLayerId} onSelectLayer={setSelectedLayerId} />
                    <PixiMotionPreview
                      color={selectedLayer.kind === "particles" ? selectedLayer.particleColor : "#2FB8B0"}
                      count={selectedLayer.kind === "particles" ? selectedLayer.count : 26}
                    />
                    <h4 className="text-[10px] font-semibold">Graph Editor</h4>
                    <GraphEditor
                      keyframe={activeKeyframe}
                      onChange={(patch) => {
                        if (!selectedKeyframe) return;
                        editKeyframeEasing(selectedKeyframe.prop, selectedKeyframe.id, patch);
                      }}
                    />
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => setCopyBuffer((selectedLayer.keyframes[graphProp] ?? []).map((frame) => ({ ...frame })))}
                        className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                      >
                        Keyframelarni nusxalash
                      </button>
                      <button
                        type="button"
                        disabled={!copyBuffer}
                        onClick={() => {
                          if (!copyBuffer) return;
                          updateSelected((layer) => ({
                            ...layer,
                            keyframes: {
                              ...layer.keyframes,
                              [graphProp]: copyBuffer.map((frame) => ({ ...frame, id: makeId("kf") })),
                            },
                          }));
                        }}
                        className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent disabled:opacity-40"
                      >
                        Joylashtirish
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected((layer) => ({
                            ...layer,
                            keyframes: {
                              ...layer.keyframes,
                              [graphProp]: (layer.keyframes[graphProp] ?? []).map((frame) => ({
                                ...frame,
                                id: makeId("kf"),
                                time: Math.min(layer.duration, frame.time + 0.25),
                              })),
                            },
                          }))
                        }
                        className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                      >
                        Dublikat (+0.25s)
                      </button>
                    </div>
                    <h4 className="text-[10px] font-semibold">Animatsiya presetlari</h4>
                    <div className="flex flex-wrap gap-1">
                      {([
                        "in-fade",
                        "in-slide-up",
                        "in-pop",
                        "out-fade",
                        "loop-pulse",
                        "loop-float",
                        "loop-shake",
                      ] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateSelected((layer) => applyAnimationPreset(layer, preset))}
                          className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <h4 className="text-[10px] font-semibold">Presetlar</h4>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => savePreset("effects")} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">Effekt preset sifatida</button>
                      <button type="button" onClick={() => savePreset("layer")} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">Qatlamni saqlash</button>
                      <button type="button" onClick={exportPresets} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">Eksport</button>
                      <button type="button" onClick={() => presetInputRef.current?.click()} className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent">Import</button>
                    </div>
                    {presets.length === 0 && <p className="text-[9px] text-muted-foreground">Preset yo‘q.</p>}
                    {presets.map((preset) => (
                      <div key={preset.id} className="flex items-center justify-between gap-1 rounded border border-border px-1.5 py-1 text-[9px]">
                        <span className="truncate">{preset.name} ({preset.kind})</span>
                        <span className="flex gap-1">
                          <button type="button" onClick={() => applyPreset(preset)} className="rounded border border-border px-1 hover:bg-accent">Qo‘llash</button>
                          <button type="button" onClick={() => persistPresets(presets.filter((item) => item.id !== preset.id))} className="text-destructive">×</button>
                        </span>
                      </div>
                    ))}
                    {selectedLayer.kind === "shape" && (
                      <>
                        <h4 className="text-[10px] font-semibold">Bézier nuqtalar</h4>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateSelected((layer) =>
                                layer.kind === "shape"
                                  ? {
                                      ...layer,
                                      shape: "bezier",
                                      points: [
                                        ...layer.points,
                                        { x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6 },
                                      ],
                                    }
                                  : layer,
                              )
                            }
                            className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                          >
                            + Nuqta
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelected((layer) => (layer.kind === "shape" ? { ...layer, points: [] } : layer))
                            }
                            className="rounded border border-border px-1.5 py-0.5 text-[9px] hover:bg-accent"
                          >
                            Tozalash
                          </button>
                        </div>
                        <p className="text-[9px] text-muted-foreground">{selectedLayer.points.length} nuqta</p>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </aside>

        <div className="order-1 flex min-w-0 flex-col gap-2 lg:order-none lg:col-start-2 lg:row-start-1">
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-black/45 p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-3">
            <div
              className="relative mx-auto overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_20px_60px_-30px_rgba(0,0,0,1)]"
              style={{ aspectRatio: `${previewSize.width} / ${previewSize.height}`, width: "100%", maxWidth: previewSize.width, maxHeight: "58vh" }}
            >
              <canvas
                ref={previewCanvasRef}
                width={previewSize.width}
                height={previewSize.height}
                className="absolute inset-0 size-full"
                aria-label="JustEDIT preview kanvasi"
              />
              <PreviewTransformOverlay
                layer={selectedLayer}
                width={previewSize.width}
                height={previewSize.height}
                onBegin={beginHistory}
                onTransform={(patch) => updateSelected((layer) => ({ ...layer, transform: { ...layer.transform, ...patch } }))}
              />
              {previewLayers.length === 0 && (
                <p className="pointer-events-none absolute inset-0 grid place-items-center p-2 text-center text-[11px] text-white/50">
                  <span className="rounded-full border border-white/10 bg-black/60 px-4 py-1.5">Media yuklang va timeline’ga qo‘shing</span>
                </p>
              )}
            </div>
            <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-1.5">
              <button type="button" onClick={() => seekTo(playhead - 1 / project.fps)} aria-label="1 kadr orqaga" className="grid size-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-xs transition hover:bg-white/10">−1</button>
              <button type="button" onClick={togglePlay} className="grid size-10 place-items-center rounded-full bg-[#2FB8B0] text-[#03040a] shadow-[0_8px_24px_-8px_rgba(47,184,176,0.9)] transition hover:bg-[#4fd1c9]" aria-label={playing ? "Pauza" : "Ijro"}>
                {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-0.5" />}
              </button>
              <button type="button" onClick={() => seekTo(playhead + 1 / project.fps)} aria-label="1 kadr oldinga" className="grid size-8 place-items-center rounded-lg border border-white/10 bg-white/5 text-xs transition hover:bg-white/10">+1</button>
              <span className="ml-auto rounded-lg bg-black/50 px-2 py-1 font-mono text-[10px] text-white/70">
                {formatClock(playhead)} <span className="text-white/35">/ {formatClock(duration)}</span>
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-1.5">
              {JUSTEDIT_ASPECTS.map((aspect) => (
                <button
                  key={aspect.id}
                  type="button"
                  aria-pressed={project.aspect === aspect.id}
                  onClick={() => commit((current) => ({ ...current, aspect: aspect.id as JustEditAspectId }))}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[10px]",
                    project.aspect === aspect.id ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border text-muted-foreground",
                  )}
                >
                  {aspect.id}
                </button>
              ))}
              <select
                value={project.fps}
                onChange={(event) => commit((current) => ({ ...current, fps: Number(event.currentTarget.value) }))}
                aria-label="Kadr tezligi"
                className="rounded-md border border-border bg-background/70 px-1.5 py-1 text-[10px]"
              >
                {JUSTEDIT_FPS_OPTIONS.map((fps) => (
                  <option key={fps} value={fps}>{fps} fps</option>
                ))}
              </select>
            </div>
          </div>

          <JustEditTimeline
            project={project}
            playhead={playhead}
            selectedLayerId={selectedLayerId}
            zoom={zoom}
            snapEnabled={snapEnabled}
            waveforms={waveformsRef.current}
            onSeek={seekTo}
            onSelectLayer={setSelectedLayerId}
            onZoomChange={setZoom}
            onToggleSnap={() => setSnapEnabled((value) => !value)}
            onToggleTrackMuted={(trackId) =>
              commit((current) => ({
                ...current,
                tracks: current.tracks.map((track) => (track.id === trackId ? { ...track, muted: !track.muted } : track)),
              }))
            }
            onToggleTrackHidden={(trackId) =>
              commit((current) => ({
                ...current,
                tracks: current.tracks.map((track) => (track.id === trackId ? { ...track, hidden: !track.hidden } : track)),
              }))
            }
            onToggleTrackLocked={(trackId) =>
              commit((current) => ({
                ...current,
                tracks: current.tracks.map((track) => (track.id === trackId ? { ...track, locked: !track.locked } : track)),
              }))
            }
            onAddTrack={(kind: JustEditTrackKind) => commit((current) => addTrack(current, kind))}
            onBeginLayerEdit={beginHistory}
            onSetLayerTiming={setLayerTiming}
            onAddMediaAt={(assetId, trackId, time) => addMediaAssetToTimeline(assetId, trackId, time)}
            onAddTextAt={(trackId, time) => addTextLayer(trackId, time)}
            onSplitPlayhead={splitAtPlayhead}
            onDuplicateSelected={duplicateSelected}
            onDeleteSelected={removeSelected}
          />
          {waveformVersion === -1 && <span className="sr-only">waveform</span>}
        </div>

        <aside className="order-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs backdrop-blur lg:order-none lg:col-start-3 lg:row-start-1 lg:sticky lg:top-16 lg:max-h-[calc(100vh-6rem)] lg:overflow-auto">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="size-3.5 text-[#2FB8B0]" aria-hidden="true" /> Xususiyatlar</h3>
          {!selectedLayer && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Timeline’dan qatlam tanlang. Qatlamni tahrirlash, transform, effekt va animatsiya sozlamalari shu yerda chiqadi.
            </p>
          )}
          {selectedLayer && (
            <div className="mt-2 flex flex-col gap-2">
              <input
                value={selectedLayer.name}
                onChange={(event) => updateSelectedPatch({ name: event.currentTarget.value.slice(0, 80) }, false)}
                aria-label="Qatlam nomi"
                className="w-full rounded-lg border border-border bg-background/70 px-2 py-1.5 text-xs font-medium"
              />
              <div className="grid grid-cols-2 gap-1">
                <label className="text-[10px] text-muted-foreground">
                  Boshlanish (s)
                  <input
                    type="number"
                    step={0.05}
                    value={Number(selectedLayer.start.toFixed(2))}
                    onChange={(event) => commit((current) => trimLayerTimes(current, selectedLayer.id, Number(event.currentTarget.value), selectedLayer.start + selectedLayer.duration), false)}
                    className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                  />
                </label>
                <label className="text-[10px] text-muted-foreground">
                  Davomiylik (s)
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    value={Number(selectedLayer.duration.toFixed(2))}
                    onChange={(event) => commit((current) => trimLayerTimes(current, selectedLayer.id, selectedLayer.start, selectedLayer.start + Number(event.currentTarget.value)), false)}
                    className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  aria-pressed={Boolean(selectedLayer.locked)}
                  onClick={() => updateSelectedPatch({ locked: !selectedLayer.locked })}
                  className={cn("rounded border px-2 py-0.5 text-[10px]", selectedLayer.locked ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
                >
                  Qulflash
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(selectedLayer.hidden)}
                  onClick={() => updateSelectedPatch({ hidden: !selectedLayer.hidden })}
                  className={cn("rounded border px-2 py-0.5 text-[10px]", selectedLayer.hidden ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
                >
                  Yashirish
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(selectedLayer.motionBlur)}
                  onClick={() => updateSelectedPatch({ motionBlur: !selectedLayer.motionBlur })}
                  className={cn("rounded border px-2 py-0.5 text-[10px]", selectedLayer.motionBlur ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
                >
                  Motion blur
                </button>
              </div>

              <h4 className="text-[10px] font-semibold text-muted-foreground">Transform</h4>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { key: "x", label: "X (0–1)", min: 0, max: 1, step: 0.01 },
                  { key: "y", label: "Y (0–1)", min: 0, max: 1, step: 0.01 },
                  { key: "scale", label: "Scale", min: 0.1, max: 4, step: 0.01 },
                  { key: "rotation", label: "Rotatsiya (°)", min: -180, max: 180, step: 1 },
                  { key: "opacity", label: "Opacity", min: 0, max: 1, step: 0.01 },
                  { key: "anchorX", label: "Anchor X", min: 0, max: 1, step: 0.01 },
                  { key: "anchorY", label: "Anchor Y", min: 0, max: 1, step: 0.01 },
                ] as const).map((field) => (
                  <label key={field.key} className="text-[10px] text-muted-foreground">
                    {field.label}
                    <input
                      type="range"
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      value={selectedLayer.transform[field.key]}
                      onChange={(event) =>
                        updateSelected((layer) => ({ ...layer, transform: { ...layer.transform, [field.key]: Number(event.currentTarget.value) } }), false)
                      }
                      className="w-full accent-[#2FB8B0]"
                    />
                    <span className="font-mono text-[9px]">{Number(selectedLayer.transform[field.key]).toFixed(2)}</span>
                  </label>
                ))}
              </div>

              <h4 className="text-[10px] font-semibold text-muted-foreground">Rang va effektlar</h4>
              <label className="text-[10px] text-muted-foreground">
                Kinematik filtr
                <select
                  value={selectedLayer.color.filter}
                  onChange={(event) => updateSelected((layer) => ({ ...layer, color: { ...layer.color, filter: event.currentTarget.value as JustEditLayer["color"]["filter"] } }))}
                  className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                >
                  {JUSTEDIT_COLOR_FILTERS.map((filter) => (
                    <option key={filter.id} value={filter.id}>{filter.label}</option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(["brightness", "contrast", "saturation"] as const).map((key) => (
                  <label key={key} className="text-[9px] text-muted-foreground">
                    {key}
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={selectedLayer.color[key]}
                      onChange={(event) => updateSelected((layer) => ({ ...layer, color: { ...layer.color, [key]: Number(event.currentTarget.value) } }), false)}
                      className="w-full accent-[#2FB8B0]"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1">
                <label className="text-[10px] text-muted-foreground">
                  Blend
                  <select
                    value={selectedLayer.blendMode ?? "source-over"}
                    onChange={(event) => updateSelectedPatch({ blendMode: event.currentTarget.value as JustEditLayer["blendMode"] })}
                    className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                  >
                    {JUSTEDIT_BLEND_MODES.map((mode) => (
                      <option key={mode.id} value={mode.id}>{mode.label}</option>
                    ))}
                  </select>
                </label>
                <label className="text-[10px] text-muted-foreground">
                  Mask
                  <select
                    value={selectedLayer.mask.shape}
                    onChange={(event) =>
                      updateSelected((layer) => ({ ...layer, mask: { ...layer.mask, shape: event.currentTarget.value as JustEditLayer["mask"]["shape"] } }))
                    }
                    className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                  >
                    <option value="none">Yo‘q</option>
                    <option value="rect">Rect</option>
                    <option value="ellipse">Ellipse</option>
                  </select>
                </label>
              </div>
              {selectedLayer.mask.shape !== "none" && (
                <div className="grid grid-cols-2 gap-1 text-[9px] text-muted-foreground">
                  {(["x", "y", "width", "height"] as const).map((key) => (
                    <label key={key} className="capitalize">
                      {key}: {selectedLayer.mask[key].toFixed(2)}
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={selectedLayer.mask[key]}
                        onChange={(event) => updateSelected((layer) => ({ ...layer, mask: { ...layer.mask, [key]: Number(event.currentTarget.value) } }), false)}
                        className="w-full accent-[#2FB8B0]"
                      />
                    </label>
                  ))}
                </div>
              )}
              {isAdmin && (
                <label className="text-[10px] text-muted-foreground">
                  Ota-qatlam (parenting)
                  <select
                    value={selectedLayer.parentId ?? ""}
                    onChange={(event) => updateSelectedPatch({ parentId: event.currentTarget.value || null })}
                    className="mt-0.5 w-full rounded border border-border bg-background/70 px-1.5 py-1 text-[11px]"
                  >
                    <option value="">Yo‘q</option>
                    {project.layers
                      .filter((layer) => layer.id !== selectedLayer.id && layer.kind !== "audio")
                      .map((layer) => (
                        <option key={layer.id} value={layer.id}>{layer.name}</option>
                      ))}
                  </select>
                </label>
              )}

              {selectedLayer.kind === "video" || selectedLayer.kind === "image" ? (
                <VideoInspector
                  layer={selectedLayer}
                  project={project}
                  onUpdate={(updater, pushHistory) => updateSelected((layer) => (layer.kind === "video" || layer.kind === "image" ? updater(layer) : layer), pushHistory)}
                />
              ) : null}
              {selectedLayer.kind === "audio" ? (
                <AudioInspector
                  layer={selectedLayer}
                  onUpdate={(updater, pushHistory) => updateSelected((layer) => (layer.kind === "audio" ? updater(layer) : layer), pushHistory)}
                  peaks={waveformsRef.current.get(selectedLayer.mediaId) ?? []}
                />
              ) : null}
              {selectedLayer.kind === "text" ? (
                <TextInspector
                  layer={selectedLayer}
                  onUpdate={(updater, pushHistory) => updateSelected((layer) => (layer.kind === "text" ? updater(layer) : layer), pushHistory)}
                />
              ) : null}
              {selectedLayer.kind === "captions" ? (
                <CaptionsInspector
                  layer={selectedLayer}
                  onUpdate={(updater) => updateSelected((layer) => (layer.kind === "captions" ? updater(layer) : layer))}
                />
              ) : null}
              {selectedLayer.kind === "shape" ? (
                <ShapeInspector
                  layer={selectedLayer}
                  onUpdate={(updater) => updateSelected((layer) => (layer.kind === "shape" ? updater(layer) : layer))}
                />
              ) : null}
              {selectedLayer.kind === "particles" ? (
                <ParticlesInspector
                  layer={selectedLayer}
                  onUpdate={(updater) => updateSelected((layer) => (layer.kind === "particles" ? updater(layer) : layer))}
                />
              ) : null}
              {selectedTrack && <p className="text-[9px] text-muted-foreground">Trek: {selectedTrack.name}</p>}
            </div>
          )}
        </aside>
      </div>

      {exportOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="JustEDIT eksport">
          <div className="w-full max-w-md rounded-2xl border border-border bg-background p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Video eksport</h3>
              <button type="button" onClick={() => setExportOpen(false)} aria-label="Yopish" className="rounded-md border border-border p-1">
                <X className="size-3.5" />
              </button>
            </div>
            <div className="mt-3 rounded-lg border border-border bg-background/60 p-3 text-[11px]">
              <p>
                Format: <strong>{project.aspect}</strong> · <strong>{project.fps} fps</strong> · {formatClock(duration)}
              </p>
              <label className="mt-2 block text-[10px] text-muted-foreground">
                Konteyner
                <select
                  value={exportFormat}
                  onChange={(event) => setExportFormat(event.currentTarget.value as JustEditRenderFormat)}
                  disabled={exportState.kind === "running"}
                  className="mt-1 w-full rounded border border-border bg-background/70 px-2 py-1.5 text-xs"
                >
                  {JUSTEDIT_RENDER_FORMATS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                  ))}
                </select>
              </label>
              <label className="mt-2 block text-[10px] text-muted-foreground">
                Sifat
                <select
                  value={exportQuality}
                  onChange={(event) => setExportQuality(event.currentTarget.value as JustEditRenderQuality)}
                  disabled={exportState.kind === "running"}
                  className="mt-1 w-full rounded border border-border bg-background/70 px-2 py-1.5 text-xs"
                >
                  <option value="720p">720p — tez</option>
                  <option value="1080p">1080p — Full HD</option>
                  <option value="2k">2K — yuqori bitrate</option>
                  <option value="4k">4K — sekin, katta fayl</option>
                </select>
              </label>
            </div>
            {exportState.kind === "running" && (
              <div className="mt-3" aria-live="polite">
                <div className="flex items-center justify-between text-xs">
                  <span>Video yaratilmoqda…</span>
                  <span className="font-mono text-muted-foreground">{Math.round(exportState.progress * 100)}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(exportState.progress * 100)}>
                  <div className="h-full rounded-full bg-[#2FB8B0] transition-[width]" style={{ width: `${exportState.progress * 100}%` }} />
                </div>
              </div>
            )}
            {exportState.kind === "error" && (
              <div role="alert" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                <p className="font-medium">{exportState.message}</p>
                {exportState.detail && <p className="mt-1 break-words font-mono text-[10px] text-muted-foreground">{exportState.detail}</p>}
              </div>
            )}
            {exportState.kind === "done" && (
              <div className="mt-3">
                <video src={exportState.url} controls playsInline className="mx-auto max-h-64 rounded-lg bg-black" />
                <p className="mt-2 text-center text-[10px] text-muted-foreground">{exportState.fileName} · {exportState.sizeMb} MB</p>
                <a href={exportState.url} download={exportState.fileName} className="btn-primary mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold">
                  <Download className="size-3.5" /> Yuklab olish
                </a>
                <p className="mt-1 text-center text-[9px] text-muted-foreground">Eksport Vercel Blob’ga ham saqlanmoqda (Loyihalar → eksportlar).</p>
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void startExport()}
                disabled={exportState.kind === "running" || project.layers.length === 0}
                className="btn-primary flex-1 rounded-lg px-3 py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                {exportState.kind === "running" ? "Yaratilmoqda…" : "Eksportni boshlash"}
              </button>
              {exportState.kind === "running" && (
                <button type="button" onClick={cancelExport} className="rounded-lg border border-border px-3 py-2.5 text-xs font-medium">
                  Bekor qilish
                </button>
              )}
            </div>
            <p className="mt-2 text-[10px] text-muted-foreground">
              Eksport preview bilan bir xil timeline renderer’idan foydalanadi: keyframe, effekt, o‘tish, subtitr va audio aralashmasi MP4ga tushadi.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

// ── Inspector subcomponents ─────────────────────────────────────────────────

function VideoInspector({
  layer,
  project,
  onUpdate,
}: {
  layer: JustEditVideoLayer;
  project: JustEditProject;
  onUpdate: (updater: (layer: JustEditVideoLayer) => JustEditVideoLayer, pushHistory: boolean) => void;
}) {
  void project;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Klip</h4>
      <label className="text-[10px] text-muted-foreground">
        Tezlik: {layer.speed.toFixed(2)}×
        <input
          type="range"
          min={0.25}
          max={3}
          step={0.05}
          value={layer.speed}
          onChange={(event) => onUpdate((item) => ({ ...item, speed: Number(event.currentTarget.value) }), false)}
          className="w-full accent-[#2FB8B0]"
        />
      </label>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-pressed={layer.reversed}
          onClick={() => onUpdate((item) => ({ ...item, reversed: !item.reversed }), true)}
          className={cn("rounded border px-2 py-0.5 text-[10px]", layer.reversed ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Teskari ijro
        </button>
        <button
          type="button"
          aria-pressed={layer.freeze}
          onClick={() => onUpdate((item) => ({ ...item, freeze: !item.freeze }), true)}
          className={cn("rounded border px-2 py-0.5 text-[10px]", layer.freeze ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Freeze frame
        </button>
      </div>
      <label className="text-[10px] text-muted-foreground">
        Crop zoom: {Math.round(layer.crop.width * 100)}%
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.01}
          value={layer.crop.width}
          onChange={(event) => {
            const value = Number(event.currentTarget.value);
            onUpdate((item) => ({ ...item, crop: { ...item.crop, width: value, height: value } }), false);
          }}
          className="w-full accent-[#2FB8B0]"
        />
      </label>
      <div className="grid grid-cols-2 gap-1 text-[10px] text-muted-foreground">
        <label>
          Crop X
          <input
            type="range"
            min={0}
            max={1 - layer.crop.width}
            step={0.01}
            value={layer.crop.x}
            onChange={(event) => onUpdate((item) => ({ ...item, crop: { ...item.crop, x: Number(event.currentTarget.value) } }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
        <label>
          Crop Y
          <input
            type="range"
            min={0}
            max={1 - layer.crop.height}
            step={0.01}
            value={layer.crop.y}
            onChange={(event) => onUpdate((item) => ({ ...item, crop: { ...item.crop, y: Number(event.currentTarget.value) } }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
      </div>
      <label className="text-[10px] text-muted-foreground">
        Klip ovozi: {Math.round(layer.volume * 100)}%
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={layer.volume}
          onChange={(event) => onUpdate((item) => ({ ...item, volume: Number(event.currentTarget.value) }), false)}
          className="w-full accent-[#2FB8B0]"
        />
      </label>
      <p className="text-[9px] text-muted-foreground">
        Ibn: {layer.sourceStart.toFixed(2)}s · davomiylik: {layer.sourceDuration.toFixed(2)}s
      </p>
    </div>
  );
}

function AudioInspector({
  layer,
  onUpdate,
  peaks,
}: {
  layer: JustEditAudioLayer;
  onUpdate: (updater: (layer: JustEditAudioLayer) => JustEditAudioLayer, pushHistory: boolean) => void;
  peaks: number[];
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Audio</h4>
      {peaks.length > 0 && (
        <div className="flex h-8 items-center gap-px overflow-hidden rounded bg-black/40 px-1">
          {peaks.slice(0, 80).map((peak, index) => (
            <span key={index} className="flex-1 rounded-sm bg-[#E0A458]/70" style={{ height: `${Math.max(6, peak * 100)}%` }} />
          ))}
        </div>
      )}
      <label className="text-[10px] text-muted-foreground">
        Ovoz: {Math.round(layer.volume * 100)}%
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          value={layer.volume}
          onChange={(event) => onUpdate((item) => ({ ...item, volume: Number(event.currentTarget.value) }), false)}
          className="w-full accent-[#2FB8B0]"
        />
      </label>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Fade in: {layer.fadeIn.toFixed(2)}s
          <input
            type="range"
            min={0}
            max={Math.min(5, layer.duration)}
            step={0.05}
            value={layer.fadeIn}
            onChange={(event) => onUpdate((item) => ({ ...item, fadeIn: Number(event.currentTarget.value) }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Fade out: {layer.fadeOut.toFixed(2)}s
          <input
            type="range"
            min={0}
            max={Math.min(5, layer.duration)}
            step={0.05}
            value={layer.fadeOut}
            onChange={(event) => onUpdate((item) => ({ ...item, fadeOut: Number(event.currentTarget.value) }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
      </div>
      <label className="text-[10px] text-muted-foreground">
        Tezlik: {layer.speed.toFixed(2)}×
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={layer.speed}
          onChange={(event) => onUpdate((item) => ({ ...item, speed: Number(event.currentTarget.value) }), false)}
          className="w-full accent-[#2FB8B0]"
        />
      </label>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-pressed={layer.reversed}
          onClick={() => onUpdate((item) => ({ ...item, reversed: !item.reversed }), true)}
          className={cn("rounded border px-2 py-0.5 text-[10px]", layer.reversed ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Teskari
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdate((item) => ({
              ...item,
              automation: [...item.automation, { time: clamp(playheadSafeLocal(item), 0, item.duration), value: 0.6 }].slice(-40),
            }), true)
          }
          className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-accent"
        >
          + Volume nuqtasi
        </button>
      </div>
      {layer.automation.length > 0 && (
        <div className="flex flex-col gap-1">
          {layer.automation.map((point, index) => (
            <div key={index} className="flex items-center gap-1 text-[9px]">
              <input
                type="number"
                step={0.1}
                value={Number(point.time.toFixed(2))}
                onChange={(event) =>
                  onUpdate((item) => ({
                    ...item,
                    automation: item.automation.map((entry, entryIndex) => (entryIndex === index ? { ...entry, time: Number(event.currentTarget.value) } : entry)),
                  }), false)
                }
                className="w-14 rounded border border-border bg-background/70 px-1 py-0.5"
                aria-label="Volume nuqtasi vaqti"
              />
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.01}
                value={point.value}
                onChange={(event) =>
                  onUpdate((item) => ({
                    ...item,
                    automation: item.automation.map((entry, entryIndex) => (entryIndex === index ? { ...entry, value: Number(event.currentTarget.value) } : entry)),
                  }), false)
                }
                className="min-w-0 flex-1 accent-[#E0A458]"
              />
              <button
                type="button"
                onClick={() => onUpdate((item) => ({ ...item, automation: item.automation.filter((_, entryIndex) => entryIndex !== index) }), true)}
                className="text-destructive"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function playheadSafeLocal(layer: JustEditAudioLayer): number {
  return layer.start; // automation point default near the layer start; user edits the exact time
}

function TextInspector({
  layer,
  onUpdate,
}: {
  layer: JustEditTextLayer;
  onUpdate: (updater: (layer: JustEditTextLayer) => JustEditTextLayer, pushHistory: boolean) => void;
}) {
  const style = layer.style;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Matn</h4>
      <textarea
        value={layer.text}
        rows={2}
        onChange={(event) => onUpdate((item) => ({ ...item, text: event.currentTarget.value.slice(0, 500) }), false)}
        className="w-full rounded border border-border bg-background/70 px-2 py-1 text-[11px]"
      />
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Shrift
          <select
            value={JUSTEDIT_FONT_FAMILIES.find((font) => font.family === style.fontFamily)?.id ?? "bebas"}
            onChange={(event) => {
              const family = JUSTEDIT_FONT_FAMILIES.find((font) => font.id === event.currentTarget.value)?.family ?? JUSTEDIT_FONT_FAMILIES[0]!.family;
              onUpdate((item) => ({ ...item, style: { ...item.style, fontFamily: family } }), true);
            }}
            className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
          >
            {JUSTEDIT_FONT_FAMILIES.map((font) => (
              <option key={font.id} value={font.id}>{font.label}</option>
            ))}
          </select>
        </label>
        <label className="text-[10px] text-muted-foreground">
          Hajm: {style.fontSize}%
          <input
            type="range"
            min={2}
            max={24}
            step={0.5}
            value={style.fontSize}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, fontSize: Number(event.currentTarget.value) } }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Qalinlik: {style.fontWeight}
          <input
            type="range"
            min={300}
            max={900}
            step={100}
            value={style.fontWeight}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, fontWeight: Number(event.currentTarget.value) } }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Xat oralig‘i: {style.letterSpacing.toFixed(1)}
          <input
            type="range"
            min={-2}
            max={20}
            step={0.5}
            value={style.letterSpacing}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, letterSpacing: Number(event.currentTarget.value) } }), false)}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1">
        <label className="flex items-center gap-1 text-[10px]">
          Rang
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(style.color) ? style.color : "#EEE8D8"}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, color: event.currentTarget.value } }), true)}
            className="h-6 w-8 rounded border border-border bg-transparent"
          />
        </label>
        <button
          type="button"
          aria-pressed={style.uppercase}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, uppercase: !item.style.uppercase } }), true)}
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.uppercase ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          AA
        </button>
        <button
          type="button"
          aria-pressed={style.italic}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, italic: !item.style.italic } }), true)}
          className={cn("rounded border px-2 py-0.5 text-[10px] italic", style.italic ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          I
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.gradient)}
          onClick={() =>
            onUpdate((item) => ({
              ...item,
              style: { ...item.style, gradient: item.style.gradient ? null : { from: "#2FB8B0", to: "#FF3B30", angle: 90 } },
            }), true)
          }
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.gradient ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Gradient
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.stroke)}
          onClick={() =>
            onUpdate((item) => ({
              ...item,
              style: { ...item.style, stroke: item.style.stroke ? null : { color: "#03040a", width: 6 } },
            }), true)
          }
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.stroke ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Kontur
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.shadow)}
          onClick={() =>
            onUpdate((item) => ({
              ...item,
              style: { ...item.style, shadow: item.style.shadow ? null : { color: "rgba(0,0,0,0.75)", blur: 12, offsetX: 0, offsetY: 6 } },
            }), true)
          }
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.shadow ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Soya
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.background)}
          onClick={() =>
            onUpdate((item) => ({
              ...item,
              style: { ...item.style, background: item.style.background ? null : { color: "#03040a", padding: 30, radius: 20, opacity: 0.65 } },
            }), true)
          }
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.background ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Fon
        </button>
      </div>
      {style.gradient && (
        <div className="grid grid-cols-2 gap-1">
          <label className="text-[10px] text-muted-foreground">
            Gradient 1
            <input
              type="color"
              value={style.gradient.from}
              onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, gradient: item.style.gradient ? { ...item.style.gradient, from: event.currentTarget.value } : null } }), true)}
              className="w-full h-6 rounded border border-border bg-transparent"
            />
          </label>
          <label className="text-[10px] text-muted-foreground">
            Gradient 2
            <input
              type="color"
              value={style.gradient.to}
              onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, gradient: item.style.gradient ? { ...item.style.gradient, to: event.currentTarget.value } : null } }), true)}
              className="w-full h-6 rounded border border-border bg-transparent"
            />
          </label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Kirish animatsiyasi
          <select
            value={layer.animationIn}
            onChange={(event) => onUpdate((item) => ({ ...item, animationIn: event.currentTarget.value as JustEditTextLayer["animationIn"] }), true)}
            className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
          >
            {JUSTEDIT_TEXT_ANIMATIONS.map((animation) => (
              <option key={animation.id} value={animation.id}>{animation.label}</option>
            ))}
          </select>
        </label>
        <label className="text-[10px] text-muted-foreground">
          Chiqish animatsiyasi
          <select
            value={layer.animationOut}
            onChange={(event) => onUpdate((item) => ({ ...item, animationOut: event.currentTarget.value as JustEditTextLayer["animationOut"] }), true)}
            className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
          >
            {JUSTEDIT_TEXT_ANIMATIONS.map((animation) => (
              <option key={animation.id} value={animation.id}>{animation.label}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="text-[10px] text-muted-foreground">
        Loop animatsiyasi
        <select
          value={layer.animationLoop}
          onChange={(event) => onUpdate((item) => ({ ...item, animationLoop: event.currentTarget.value as JustEditTextLayer["animationLoop"] }), true)}
          className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
        >
          {JUSTEDIT_TEXT_LOOPS.map((loop) => (
            <option key={loop.id} value={loop.id}>{loop.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function CaptionsInspector({
  layer,
  onUpdate,
}: {
  layer: JustEditCaptionLayer;
  onUpdate: (updater: (layer: JustEditCaptionLayer) => JustEditCaptionLayer) => void;
}) {
  const style = layer.style;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Subtitr uslubi</h4>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Hajm: {style.fontSize}%
          <input
            type="range"
            min={2}
            max={16}
            step={0.2}
            value={style.fontSize}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, fontSize: Number(event.currentTarget.value) } }))}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Joylashuv Y: {Math.round(style.positionY * 100)}%
          <input
            type="range"
            min={0.1}
            max={0.95}
            step={0.01}
            value={style.positionY}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, positionY: Number(event.currentTarget.value) } }))}
            className="w-full accent-[#2FB8B0]"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Matn rangi
          <input type="color" value={style.color} onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, color: event.currentTarget.value } }))} className="h-6 w-full rounded border border-border bg-transparent" />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Karaoke rangi
          <input type="color" value={style.accentColor} onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, accentColor: event.currentTarget.value } }))} className="h-6 w-full rounded border border-border bg-transparent" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-pressed={style.karaoke}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, karaoke: !item.style.karaoke } }))}
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.karaoke ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Karaoke
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.background)}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, background: item.style.background ? null : "rgba(3,4,10,0.7)" } }))}
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.background ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Fon
        </button>
        <button
          type="button"
          aria-pressed={Boolean(style.outlineColor)}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, outlineColor: item.style.outlineColor ? null : "#03040a", outlineWidth: item.style.outlineColor ? 0 : 4 } }))}
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.outlineColor ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Kontur
        </button>
        <button
          type="button"
          aria-pressed={style.bold}
          onClick={() => onUpdate((item) => ({ ...item, style: { ...item.style, bold: !item.style.bold } }))}
          className={cn("rounded border px-2 py-0.5 text-[10px]", style.bold ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border")}
        >
          Qalin
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Animatsiya
          <select
            value={style.animation}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, animation: event.currentTarget.value as JustEditCaptionLayer["style"]["animation"] } }))}
            className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
          >
            <option value="none">Yo‘q</option>
            <option value="fade">Fade</option>
            <option value="pop">Pop</option>
            <option value="slide">Slide</option>
          </select>
        </label>
        <label className="text-[10px] text-muted-foreground">
          Bir blokda so‘z
          <input
            type="number"
            min={1}
            max={8}
            value={style.wordsPerCaption}
            onChange={(event) => onUpdate((item) => ({ ...item, style: { ...item.style, wordsPerCaption: clamp(Number(event.currentTarget.value), 1, 8) } }))}
            className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
          />
        </label>
      </div>
    </div>
  );
}

function ShapeInspector({
  layer,
  onUpdate,
}: {
  layer: JustEditShapeLayer;
  onUpdate: (updater: (layer: JustEditShapeLayer) => JustEditShapeLayer) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Shakl / vektor</h4>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-muted-foreground">
          Kenglik: {Math.round(layer.width * 100)}%
          <input type="range" min={0.02} max={1} step={0.01} value={layer.width} onChange={(event) => onUpdate((item) => ({ ...item, width: Number(event.currentTarget.value) }))} className="w-full accent-[#2FB8B0]" />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Balandlik: {Math.round(layer.height * 100)}%
          <input type="range" min={0.02} max={1} step={0.01} value={layer.height} onChange={(event) => onUpdate((item) => ({ ...item, height: Number(event.currentTarget.value) }))} className="w-full accent-[#2FB8B0]" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1">
        <label className="flex items-center gap-1 text-[10px]">
          Rang
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(layer.fill) ? layer.fill : "#2FB8B0"} onChange={(event) => onUpdate((item) => ({ ...item, fill: event.currentTarget.value }))} className="h-6 w-8 rounded border border-border bg-transparent" />
        </label>
        <label className="text-[10px] text-muted-foreground">
          Kontur: {layer.strokeWidth}
          <input type="range" min={0} max={20} step={1} value={layer.strokeWidth} onChange={(event) => onUpdate((item) => ({ ...item, strokeWidth: Number(event.currentTarget.value) }))} className="w-20 accent-[#2FB8B0]" />
        </label>
      </div>
      <label className="text-[10px] text-muted-foreground">
        Tur
        <select
          value={layer.shape}
          onChange={(event) => onUpdate((item) => ({ ...item, shape: event.currentTarget.value as JustEditShapeLayer["shape"] }))}
          className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
        >
          <option value="rect">To‘g‘ri to‘rtburchak</option>
          <option value="ellipse">Doira</option>
          <option value="line">Chiziq</option>
          <option value="bezier">Bézier</option>
        </select>
      </label>
    </div>
  );
}

function ParticlesInspector({
  layer,
  onUpdate,
}: {
  layer: JustEditParticleLayer;
  onUpdate: (updater: (layer: JustEditParticleLayer) => JustEditParticleLayer) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2">
      <h4 className="text-[10px] font-semibold text-muted-foreground">Zarrachalar</h4>
      <label className="text-[10px] text-muted-foreground">
        Soni: {layer.count}
        <input type="range" min={10} max={200} step={1} value={layer.count} onChange={(event) => onUpdate((item) => ({ ...item, count: Number(event.currentTarget.value) }))} className="w-full accent-[#2FB8B0]" />
      </label>
      <label className="text-[10px] text-muted-foreground">
        Tezlik: {layer.speed.toFixed(2)}
        <input type="range" min={0.05} max={1.5} step={0.01} value={layer.speed} onChange={(event) => onUpdate((item) => ({ ...item, speed: Number(event.currentTarget.value) }))} className="w-full accent-[#2FB8B0]" />
      </label>
      <label className="text-[10px] text-muted-foreground">
        Tarqalish: {layer.spread.toFixed(2)}
        <input type="range" min={0.1} max={1} step={0.01} value={layer.spread} onChange={(event) => onUpdate((item) => ({ ...item, spread: Number(event.currentTarget.value) }))} className="w-full accent-[#2FB8B0]" />
      </label>
      <label className="flex items-center gap-1 text-[10px]">
        Rang
        <input type="color" value={layer.particleColor} onChange={(event) => onUpdate((item) => ({ ...item, particleColor: event.currentTarget.value }))} className="h-6 w-8 rounded border border-border bg-transparent" />
      </label>
    </div>
  );
}

function GraphEditor({
  keyframe,
  onChange,
}: {
  keyframe: JustEditKeyframe | null;
  onChange: (patch: Partial<JustEditKeyframe>) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [bezier, setBezier] = useState<[number, number, number, number]>(keyframe?.bezier ?? [0.25, 0.1, 0.25, 1]);
  useEffect(() => {
    if (keyframe?.bezier) setBezier(keyframe.bezier);
  }, [keyframe?.id, keyframe?.bezier]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    for (let index = 0; index <= 4; index++) {
      const x = (width * index) / 4;
      const y = (height * index) / 4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    const easing: JustEditEasing = keyframe?.easing ?? "ease-in-out";
    ctx.strokeStyle = "#2FB8B0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let step = 0; step <= 60; step++) {
      const t = step / 60;
      const value =
        easing === "bezier"
          ? cubicBezierForGraph(bezier[0], bezier[1], bezier[2], bezier[3])(t)
          : evaluateEasing(easing, undefined, t);
      const x = t * width;
      const y = height - value * height;
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (easing === "bezier") {
      const c1x = bezier[0] * width;
      const c1y = height - bezier[1] * height;
      const c2x = bezier[2] * width;
      const c2y = height - bezier[3] * height;
      ctx.strokeStyle = "rgba(238,232,216,0.5)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(c1x, c1y);
      ctx.moveTo(width, 0);
      ctx.lineTo(c2x, c2y);
      ctx.stroke();
      ctx.fillStyle = "#EEE8D8";
      ctx.beginPath();
      ctx.arc(c1x, c1y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c2x, c2y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#2FB8B0";
    ctx.beginPath();
    ctx.arc(0, height, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(width, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  }, [bezier, keyframe]);

  function handlePointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!keyframe) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp(1 - (event.clientY - rect.top) / rect.height, 0, 1);
    const next: [number, number, number, number] = [
      event.shiftKey ? bezier[0] : x,
      event.shiftKey ? bezier[1] : y,
      event.shiftKey ? x : bezier[2],
      event.shiftKey ? y : bezier[3],
    ];
    const distance1 = Math.hypot(x - bezier[0], y - bezier[1]);
    const distance2 = Math.hypot(x - bezier[2], y - bezier[3]);
    const adjusted: [number, number, number, number] =
      distance2 < distance1 ? [bezier[0], bezier[1], x, y] : [x, y, bezier[2], bezier[3]];
    void next;
    setBezier(adjusted);
    onChange({ bezier: adjusted, easing: "bezier" });
  }

  return (
    <div className="flex flex-col gap-1">
      <canvas
        ref={canvasRef}
        width={220}
        height={110}
        onPointerDown={handlePointer}
        className="h-auto w-full cursor-crosshair rounded-lg border border-border bg-black/50"
        aria-label="Easing graph editor"
      />
      {keyframe ? (
        <>
          <label className="text-[10px] text-muted-foreground">
            Easing
            <select
              value={keyframe.easing}
              onChange={(event) => onChange({ easing: event.currentTarget.value as JustEditEasing })}
              className="mt-0.5 w-full rounded border border-border bg-background/70 px-1 py-0.5 text-[10px]"
            >
              {EASINGS.map((easing) => (
                <option key={easing} value={easing}>{easing}</option>
              ))}
            </select>
          </label>
          {keyframe.easing === "bezier" && (
            <div className="grid grid-cols-4 gap-1 text-[9px]">
              {bezier.map((value, index) => (
                <input
                  key={index}
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Number(value.toFixed(2))}
                  onChange={(event) => {
                    const next = [...bezier] as [number, number, number, number];
                    next[index] = clamp(Number(event.currentTarget.value), 0, 1);
                    setBezier(next);
                    onChange({ bezier: next, easing: "bezier" });
                  }}
                  className="rounded border border-border bg-background/70 px-1 py-0.5"
                  aria-label={`Bézier ${index + 1}`}
                />
              ))}
            </div>
          )}
          <p className="text-[9px] text-muted-foreground">
            Grafikni sudrab Bézier kontrol nuqtalarini o‘zgartirasiz.
          </p>
        </>
      ) : (
        <p className="text-[9px] text-muted-foreground">Keyframe tanlang yoki qo‘shing — grafik shu yerda ko‘rinadi.</p>
      )}
    </div>
  );
}

function cubicBezierForGraph(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const sample = (t: number, a1: number, a2: number) => 3 * (1 - t) ** 2 * t * a1 + 3 * (1 - t) * t ** 2 * a2 + t ** 3;
  return (t: number) => {
    const x = clamp(t, 0, 1);
    let low = 0;
    let high = 1;
    let middle = x;
    for (let step = 0; step < 16; step++) {
      middle = (low + high) / 2;
      if (sample(middle, x1, x2) < x) low = middle;
      else high = middle;
    }
    return sample(middle, y1, y2);
  };
}
