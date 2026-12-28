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
  UploadCloud,
  X,
} from "lucide-react";
import * as THREE from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import { createMediaUpload, deleteTempMedia, transcribeAudio } from "@/lib/studio.functions";
import { studioStatusQuery } from "@/lib/studio/status-query";
import {
  buildKineticWords,
  COSMIC_BACKGROUNDS,
  COSMIC_COLORS,
  COSMIC_EFFECTS,
  COSMIC_FPS,
  COSMIC_LAST_FRAME,
  COSMIC_PREVIEW_DURATION,
  COSMIC_WATERMARK_END_FRAME,
  COSMIC_WATERMARK_START_FRAME,
  getCosmicBackgroundLabel,
  getCosmicEffectLabel,
  getCosmicFrameState,
  getCosmicReferenceCue,
  type CosmicBackgroundSetting,
  type CosmicEffectSetting,
} from "@/lib/studio/cosmic-kinetic";
import {
  createCosmicStage,
  type CosmicMediaInput,
  type CosmicStage,
} from "@/lib/studio/cosmic-scene";
import type { TimedWord } from "@/lib/studio/timed-captions";
import { cn } from "@/lib/utils";

type CosmicMedia = { url: string; kind: "image" | "video"; fileName: string };
type CosmicExportState =
  | { kind: "idle" }
  | { kind: "rendering"; progress: number }
  | { kind: "done"; url: string; fileName: string; sizeMb: string }
  | { kind: "error"; message: string; detail: string | null };

function loadStageImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Rasmni ochib bo‘lmadi."));
    image.src = url;
  });
}

function loadStageVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.preload = "auto";
    const cleanup = () => {
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve(video);
    };
    const onError = () => {
      cleanup();
      reject(new Error("Videoni ochib bo‘lmadi."));
    };
    video.addEventListener("loadeddata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

export function CosmicKineticStudio() {
  const queryClient = useQueryClient();
  const createUploadFn = useServerFn(createMediaUpload);
  const deleteTempMediaFn = useServerFn(deleteTempMedia);
  const transcribeFn = useServerFn(transcribeAudio);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioName, setAudioName] = useState("");
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState("");
  const [timedWords, setTimedWords] = useState<TimedWord[]>([]);
  const [media, setMedia] = useState<CosmicMedia | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [background, setBackground] = useState<CosmicBackgroundSetting>("auto");
  const [effect, setEffect] = useState<CosmicEffectSetting>("auto");
  const [watermark, setWatermark] = useState(false);
  const [frame, setFrame] = useState(12);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [exportState, setExportState] = useState<CosmicExportState>({ kind: "idle" });
  const audioInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<CosmicStage | null>(null);
  const mediaUrlRef = useRef<string | null>(null);
  const mediaVideoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef(12);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackStartedAtRef = useRef(0);
  const playbackStartFrameRef = useRef(0);
  const playbackStartedPerformanceRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportUrlRef = useRef<string | null>(null);

  const sampleWords = useMemo(
    () => buildKineticWords("SEN BILAN KOINOTDA", [], COSMIC_PREVIEW_DURATION),
    [],
  );
  const words = useMemo(
    () =>
      lyrics.trim()
        ? buildKineticWords(lyrics, timedWords, audioBuffer?.duration ?? COSMIC_PREVIEW_DURATION)
        : sampleWords,
    [audioBuffer?.duration, lyrics, sampleWords, timedWords],
  );
  const hasMedia = media !== null;
  const previewState = useMemo(
    () =>
      getCosmicFrameState(frame, {
        words,
        background,
        effect,
        watermark,
        hasMedia,
      }),
    [background, effect, frame, hasMedia, watermark, words],
  );
  const referenceCue = getCosmicReferenceCue(frame);
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const settingsRef = useRef({ background, effect, watermark });
  settingsRef.current = { background, effect, watermark };

  function resetExportResult(): void {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
    setExportState((current) => (current.kind === "done" ? { kind: "idle" } : current));
  }

  function setPreviewFrame(nextFrame: number): void {
    const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, Math.round(nextFrame)));
    frameRef.current = safeFrame;
    setFrame(safeFrame);
  }

  function pausePreview(): void {
    const source = audioSourceRef.current;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source can finish between a frame tick and a pause action.
      }
      source.disconnect();
      audioSourceRef.current = null;
    }
    mediaVideoRef.current?.pause();
    setIsPreviewPlaying(false);
  }

  async function startPreview(): Promise<void> {
    if (isPreviewPlaying) {
      pausePreview();
      return;
    }

    const startFrame = frameRef.current >= COSMIC_LAST_FRAME ? 0 : frameRef.current;
    const startTime = startFrame / COSMIC_FPS;
    setPreviewFrame(startFrame);
    playbackStartFrameRef.current = startFrame;
    playbackStartedPerformanceRef.current = performance.now();
    const mediaVideo = mediaVideoRef.current;
    if (
      mediaVideo &&
      mediaVideo.readyState >= 1 &&
      Number.isFinite(mediaVideo.duration) &&
      mediaVideo.duration > 0
    ) {
      mediaVideo.currentTime = startTime % mediaVideo.duration;
      void mediaVideo.play().catch(() => undefined);
    }

    if (audioBuffer && startTime < audioBuffer.duration) {
      try {
        const audioContext = audioContextRef.current ?? new AudioContext();
        audioContextRef.current = audioContext;
        await audioContext.resume();
        const source = audioContext.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(audioContext.destination);
        source.start(
          0,
          startTime,
          Math.max(0.01, Math.min(audioBuffer.duration, COSMIC_PREVIEW_DURATION) - startTime),
        );
        audioSourceRef.current = source;
        playbackStartedAtRef.current = audioContext.currentTime;
      } catch (error) {
        setAudioError(error instanceof Error ? error.message : "Ovozni oldindan tinglab bo‘lmadi.");
      }
    }

    setIsPreviewPlaying(true);
  }

  async function chooseAudio(file: File): Promise<void> {
    pausePreview();
    resetExportResult();
    setAudioLoading(true);
    setAudioError(null);
    setAudioBuffer(null);
    setAudioName(file.name);
    setLyrics("");
    setTimedWords([]);
    setPreviewFrame(0);
    let temporaryPath: string | null = null;

    try {
      const { decodeAudio, toSpeechWav } = await import("@/lib/studio/audio");
      const decodedAudio = await decodeAudio(file);
      setAudioBuffer(decodedAudio);
      const speechFile = await toSpeechWav(decodedAudio);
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
        throw new Error(
          `Ovozni tahlilga yuborib bo‘lmadi: ${detail || `HTTP ${uploadResponse.status}`}`,
        );
      }

      const response = await transcribeFn({ data: { path: ticket.path, language: "auto" } });
      void queryClient.invalidateQueries({ queryKey: studioStatusQuery.queryKey });
      if (!response.ok) {
        throw new Error(response.detail ? `${response.error} ${response.detail}` : response.error);
      }
      const transcript = response.words
        .map((word) => word.text.trim())
        .join(" ")
        .replace(/\s+([,.;!?…])/gu, "$1")
        .trim();
      setTimedWords(response.words);
      setLyrics(transcript);
    } catch (error) {
      setAudioError(error instanceof Error ? error.message : "Ovoz yoki matnni o‘qib bo‘lmadi.");
    } finally {
      if (temporaryPath) {
        await deleteTempMediaFn({ data: { path: temporaryPath } }).catch(() => undefined);
      }
      setAudioLoading(false);
    }
  }

  function chooseVisualMedia(file: File): void {
    setMediaError(null);
    resetExportResult();
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    const kind =
      file.type.toLowerCase().startsWith("image/") ||
      ["jpg", "jpeg", "png", "webp", "gif"].includes(extension ?? "")
        ? "image"
        : file.type.toLowerCase().startsWith("video/") ||
            ["mp4", "webm", "mov", "m4v"].includes(extension ?? "")
          ? "video"
          : null;
    if (!kind) {
      setMediaError("Rasm yoki video faylini tanlang.");
      return;
    }

    pausePreview();
    if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
    const url = URL.createObjectURL(file);
    mediaUrlRef.current = url;
    setMedia({ url, kind, fileName: file.name });
  }

  function removeVisualMedia(): void {
    pausePreview();
    resetExportResult();
    if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
    mediaUrlRef.current = null;
    setMedia(null);
    setMediaError(null);
  }

  function seekPreview(nextFrame: number): void {
    if (isPreviewPlaying) pausePreview();
    const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, Math.round(nextFrame)));
    setPreviewFrame(safeFrame);
    const video = mediaVideoRef.current;
    if (video && Number.isFinite(video.duration) && video.duration > 0 && video.readyState >= 1) {
      video.currentTime = (safeFrame / COSMIC_FPS) % video.duration;
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let stage: CosmicStage | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let resizeHandler: (() => void) | null = null;
    let mediaVideo: HTMLVideoElement | null = null;

    const setup = async () => {
      await Promise.all([
        document.fonts.load('700 80px "Bebas Neue"').catch(() => []),
        document.fonts.load('400 60px "Yellowtail"').catch(() => []),
      ]);
      if (cancelled) return;

      let mediaInput: CosmicMediaInput | null = null;
      if (media?.kind === "image") {
        const image = await loadStageImage(media.url).catch(() => null);
        if (!image && !cancelled) setRenderError("Tanlangan rasmni sahnaga qo‘sha olmadik.");
        if (image) mediaInput = { kind: "image", image };
      } else if (media?.kind === "video") {
        const video = await loadStageVideo(media.url).catch(() => null);
        if (!video && !cancelled) setRenderError("Tanlangan videoni sahnaga qo‘sha olmadik.");
        if (video) {
          mediaVideo = video;
          mediaInput = { kind: "video", video };
        }
      }
      if (cancelled) {
        if (mediaVideo) {
          mediaVideo.pause();
          mediaVideo.removeAttribute("src");
          mediaVideo.load();
        }
        return;
      }

      try {
        const activeRenderer = new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          alpha: false,
          powerPreference: "low-power",
        });
        renderer = activeRenderer;
        activeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
        activeRenderer.outputColorSpace = THREE.SRGBColorSpace;
        activeRenderer.setClearColor(COSMIC_COLORS.black);

        const nextStage = createCosmicStage();
        stage = nextStage;
        nextStage.setWords(wordsRef.current);
        nextStage.setSettings(settingsRef.current);
        nextStage.setMedia(mediaInput);
        stageRef.current = nextStage;
        mediaVideoRef.current = mediaVideo;
        setRenderError(null);

        const resize = () => {
          const width = canvas.clientWidth;
          const height = canvas.clientHeight;
          if (!width || !height) return;
          activeRenderer.setSize(width, height, false);
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(canvas);
        resizeHandler = resize;
        window.addEventListener("resize", resize);
        resize();

        activeRenderer.setAnimationLoop(() => {
          if (!canvas.clientWidth || !canvas.clientHeight) return;
          nextStage.update(frameRef.current);
          activeRenderer.render(nextStage.scene, nextStage.camera);
        });
      } catch (error) {
        setRenderError(
          error instanceof Error ? error.message : "WebGL sahnasini ishga tushirib bo‘lmadi.",
        );
      }
    };
    void setup();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (resizeHandler) window.removeEventListener("resize", resizeHandler);
      renderer?.setAnimationLoop(null);
      if (mediaVideo) {
        mediaVideo.pause();
        mediaVideo.removeAttribute("src");
        mediaVideo.load();
      }
      if (stageRef.current === stage) stageRef.current = null;
      if (mediaVideoRef.current === mediaVideo) mediaVideoRef.current = null;
      stage?.dispose();
      renderer?.dispose();
    };
  }, [media?.kind, media?.url]);

  useEffect(() => {
    stageRef.current?.setWords(words);
  }, [words]);

  useEffect(() => {
    stageRef.current?.setSettings({ background, effect, watermark });
  }, [background, effect, watermark]);

  useEffect(() => {
    if (!isPreviewPlaying) return;
    const timer = window.setInterval(() => {
      const audioContext = audioContextRef.current;
      const elapsed =
        audioBuffer && audioContext && audioSourceRef.current
          ? audioContext.currentTime - playbackStartedAtRef.current
          : (performance.now() - playbackStartedPerformanceRef.current) / 1000;
      const nextFrame = Math.min(
        COSMIC_LAST_FRAME,
        playbackStartFrameRef.current + Math.floor(Math.max(0, elapsed) * COSMIC_FPS),
      );
      frameRef.current = nextFrame;
      setFrame(nextFrame);
      if (nextFrame >= COSMIC_LAST_FRAME) {
        const source = audioSourceRef.current;
        if (source) {
          source.onended = null;
          try {
            source.stop();
          } catch {
            // The audio can finish on the same tick as the last preview frame.
          }
          source.disconnect();
          audioSourceRef.current = null;
        }
        mediaVideoRef.current?.pause();
        setIsPreviewPlaying(false);
      }
    }, 1000 / COSMIC_FPS);
    return () => window.clearInterval(timer);
  }, [audioBuffer, isPreviewPlaying]);

  useEffect(
    () => () => {
      exportAbortRef.current?.abort();
      if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
      if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
      const source = audioSourceRef.current;
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // The source can finish while the screen closes.
        }
      }
      const audioContext = audioContextRef.current;
      if (audioContext && audioContext.state !== "closed") {
        void audioContext.close().catch(() => undefined);
      }
    },
    [],
  );

  async function exportVideo(): Promise<void> {
    if (exportState.kind === "rendering") return;
    pausePreview();
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportState({ kind: "rendering", progress: 0 });
    try {
      const { exportCosmicKineticVideo } = await import("@/lib/studio/cosmic-export");
      const blob = await exportCosmicKineticVideo({
        words,
        audio: audioBuffer,
        background,
        effect,
        watermark,
        media: media ? { kind: media.kind, url: media.url } : null,
        onProgress: (progress) => setExportState({ kind: "rendering", progress }),
        signal: controller.signal,
      });
      const url = URL.createObjectURL(blob);
      exportUrlRef.current = url;
      const base =
        (audioName || "cosmic-kinetic")
          .replace(/\.[^.]+$/u, "")
          .trim()
          .slice(0, 40) || "cosmic-kinetic";
      setExportState({
        kind: "done",
        url,
        fileName: `${base}-cosmic.mp4`,
        sizeMb: (blob.size / (1024 * 1024)).toFixed(1),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setExportState({ kind: "idle" });
        return;
      }
      let detail: string | null = null;
      if (error && typeof error === "object" && "detail" in error) {
        const rawDetail = error.detail;
        if (typeof rawDetail === "string") detail = rawDetail;
      }
      setExportState({
        kind: "error",
        message: error instanceof Error ? error.message : "MP4 eksportida xatolik yuz berdi.",
        detail,
      });
    } finally {
      exportAbortRef.current = null;
    }
  }

  function cancelExport(): void {
    exportAbortRef.current?.abort();
  }

  const sampleFrame = Math.min(510, Math.round(frame / 6) * 6);
  const backgroundOptions: { id: CosmicBackgroundSetting; label: string }[] = [
    { id: "auto", label: "Avto · timeline" },
    ...COSMIC_BACKGROUNDS.map((item) => ({
      id: item.id as CosmicBackgroundSetting,
      label: `${item.letter} · ${item.label}`,
    })),
  ];
  const effectOptions: { id: CosmicEffectSetting; label: string }[] = [
    { id: "auto", label: "Avto · adaptiv" },
    ...COSMIC_EFFECTS.map((item) => ({ id: item.id as CosmicEffectSetting, label: item.label })),
  ];

  return (
    <section className="panel overflow-hidden rounded-2xl p-4" aria-label="Cosmic Kinetic Lyrics">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            className="text-xl font-semibold"
            style={{ fontFamily: '"Bebas Neue", Impact, sans-serif' }}
          >
            Cosmic Kinetic Lyrics
          </h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
            24 fps · 9:16 · 516 kadr (21.5 s). A–G fonlari, 12 ta effekt, adaptiv qoidalar,
            Yellowtail watermark va MP4 eksport.
          </p>
        </div>
        <span className="rounded-full border border-[#2FB8B0]/35 bg-[#2FB8B0]/10 px-3 py-1 text-[10px] font-medium text-[#2FB8B0]">
          To‘liq nashr
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(220px,0.8fr)_minmax(0,1.2fr)] lg:items-start">
        <div className="flex flex-col items-center">
          <div
            className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-white/10 bg-[#03040a]"
            style={{ aspectRatio: "9 / 16" }}
          >
            <canvas
              ref={canvasRef}
              className="absolute inset-0 size-full"
              aria-label="Cosmic Kinetic jonli sahna ko‘rinishi"
            />
            {renderError && (
              <div
                role="alert"
                className="absolute inset-0 grid place-items-center bg-[#03040a] p-4 text-center text-xs text-white/75"
              >
                WebGL preview ochilmadi: {renderError}
              </div>
            )}
            <span className="pointer-events-none absolute left-2 top-2 rounded-md border border-white/10 bg-black/55 px-2 py-1 text-[9px] tracking-wide text-white/75">
              {getCosmicBackgroundLabel(previewState.background)}
            </span>
            <span className="pointer-events-none absolute left-2 top-8 rounded-md bg-black/55 px-2 py-1 text-[9px] text-[#2FB8B0]">
              {getCosmicEffectLabel(previewState.effect)}
            </span>
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/55 px-2 py-1 font-mono text-[9px] text-white/65">
              {String(frame).padStart(3, "0")} / 515
            </span>
          </div>
          <p className="mt-2 text-center text-[10px] text-muted-foreground">
            Har bir so‘z va harf alohida 3D obyekt sifatida animatsiyalanadi.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Qo‘shiq</h3>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {audioLoading
                    ? "Audio yuklanmoqda va matn aniqlanmoqda…"
                    : audioName || "Audio yuklang; matn avtomatik aniqlanadi"}
                </p>
              </div>
              <Music2 className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" />
            </div>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,video/mp4,video/webm,video/quicktime,.mp3,.m4a,.wav,.ogg,.aac,.flac,.mp4,.mov,.webm"
              className="sr-only"
              aria-label="Cosmic Kinetic Lyrics uchun audio yuklang"
              disabled={audioLoading}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void chooseAudio(file);
              }}
            />
            <button
              type="button"
              disabled={audioLoading}
              onClick={() => audioInputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
            >
              <UploadCloud className="size-3.5" aria-hidden="true" />
              {audioName ? "Audio almashtirish" : "Audio tanlash"}
            </button>
            {audioError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {audioError}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Rasm yoki video qatlam (G)</h3>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {media?.fileName ?? "Ixtiyoriy · G fonida ko‘rsatiladi"}
                </p>
              </div>
              {media?.kind === "video" ? (
                <Film className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" />
              ) : (
                <ImagePlus className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" />
              )}
            </div>
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              aria-label="Ixtiyoriy rasm yoki video qatlamini tanlang"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) chooseVisualMedia(file);
              }}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent"
              >
                <UploadCloud className="size-3.5" aria-hidden="true" />
                {media ? "Faylni almashtirish" : "Rasm/video tanlash"}
              </button>
              {media && (
                <button
                  type="button"
                  onClick={removeVisualMedia}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent"
                >
                  Olib tashlash
                </button>
              )}
            </div>
            {mediaError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {mediaError}
              </p>
            )}
          </section>

          <label className="rounded-xl border border-border bg-background/35 p-3">
            <span className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>Matn</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                tahrirlash mumkin
              </span>
            </span>
            <textarea
              value={lyrics}
              rows={3}
              maxLength={700}
              onChange={(event) => setLyrics(event.currentTarget.value)}
              placeholder="Audio matni shu yerda paydo bo‘ladi…"
              className="mt-2 w-full resize-y rounded-lg border border-border bg-background/70 px-3 py-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="mt-1 block text-[10px] text-muted-foreground">
              {timedWords.length
                ? "Tayming saqlanadi; apostrof va uzun so‘zlar sig‘diriladi."
                : "Matn kiriting yoki audio yuklab avtomatik aniqlating."}
            </span>
          </label>

          <fieldset className="rounded-xl border border-border bg-background/35 p-3">
            <legend className="px-1 text-xs font-semibold">Fon (A–G)</legend>
            <div className="grid grid-cols-2 gap-2">
              {backgroundOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={background === option.id}
                  onClick={() => setBackground(option.id)}
                  className={cn(
                    "min-h-10 rounded-lg border px-2 py-2 text-xs font-medium transition",
                    background === option.id
                      ? "border-[#2FB8B0] bg-[#2FB8B0]/10 text-[#2FB8B0]"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-border bg-background/35 p-3">
            <legend className="px-1 text-xs font-semibold">Effektlar (12 ta)</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {effectOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={effect === option.id}
                  onClick={() => setEffect(option.id)}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-xs font-medium transition",
                    effect === option.id
                      ? "border-[#2FB8B0] bg-[#2FB8B0]/10 text-[#2FB8B0]"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className="mt-3 flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-xs">
              <input
                type="checkbox"
                checked={watermark}
                onChange={(event) => setWatermark(event.currentTarget.checked)}
                className="size-3.5 accent-[#2FB8B0]"
              />
              <span>
                Yellowtail turquoise watermark ({COSMIC_WATERMARK_START_FRAME}–
                {COSMIC_WATERMARK_END_FRAME}-kadrlar)
              </span>
            </label>
          </fieldset>

          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold">Sahna vaqti</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {String(frame).padStart(3, "0")} / 515 · {(frame / COSMIC_FPS).toFixed(2)} s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={510}
              step={6}
              value={sampleFrame}
              aria-label="Har 6-kadrda sahnani tekshirish"
              onChange={(event) => seekPreview(Number(event.currentTarget.value))}
              className="mt-2 w-full accent-[#2FB8B0]"
            />
            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>0-kadr</span>
              <span>Har 6 kadrda tekshiring</span>
              <span>510</span>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => seekPreview(frame - 6)}
                aria-label="6 kadr orqaga"
                className="rounded-lg border border-border px-3 py-2 text-xs transition hover:bg-accent"
              >
                −6
              </button>
              <button
                type="button"
                onClick={() => void startPreview()}
                className="btn-primary flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold"
              >
                {isPreviewPlaying ? (
                  <Pause className="size-3.5" aria-hidden="true" />
                ) : (
                  <Play className="size-3.5" aria-hidden="true" />
                )}
                {isPreviewPlaying ? "To‘xtatish" : "Previewni ko‘rish"}
              </button>
              <button
                type="button"
                onClick={() => seekPreview(frame + 6)}
                aria-label="6 kadr oldinga"
                className="rounded-lg border border-border px-3 py-2 text-xs transition hover:bg-accent"
              >
                +6
              </button>
            </div>
            <div className="mt-3 rounded-lg border border-[#2FB8B0]/25 bg-[#2FB8B0]/5 px-3 py-2">
              <p className="text-xs font-medium text-[#2FB8B0]">
                {previewState.activeWordIndex >= 0
                  ? `So‘z ${previewState.activeWordIndex + 1}: ${getCosmicEffectLabel(previewState.effect)}`
                  : "So‘zlar oralig‘i"}
              </p>
              {referenceCue && (
                <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                  Timeline: {referenceCue.label}
                </p>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">MP4 eksport</h3>
              <span className="font-mono text-[10px] text-muted-foreground">1080×1920 · 24 fps</span>
            </div>
            {exportState.kind === "rendering" && (
              <div className="mt-3" aria-live="polite">
                <div className="flex items-center justify-between text-xs">
                  <span>MP4 yaratilmoqda…</span>
                  <span className="font-mono text-muted-foreground">
                    {Math.round(exportState.progress * 100)}%
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Cosmic Kinetic videosi tayyorlanishi"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(exportState.progress * 100)}
                >
                  <div
                    className="h-full rounded-full bg-[#2FB8B0] transition-[width]"
                    style={{ width: `${exportState.progress * 100}%` }}
                  />
                </div>
              </div>
            )}
            {exportState.kind === "error" && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
              >
                <p className="text-sm font-medium">{exportState.message}</p>
                {exportState.detail && (
                  <p className="mt-1 break-words font-mono text-[10px] text-muted-foreground">
                    {exportState.detail}
                  </p>
                )}
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={exportState.kind === "rendering" || audioLoading}
                onClick={() => void exportVideo()}
                className="btn-primary flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={cn(
                    "size-3.5",
                    exportState.kind === "rendering" && "animate-spin",
                  )}
                  aria-hidden="true"
                />
                {exportState.kind === "rendering" ? "Video yaratilmoqda…" : "MP4 eksport qilish"}
              </button>
              {exportState.kind === "rendering" && (
                <button
                  type="button"
                  onClick={cancelExport}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2.5 text-xs font-medium transition hover:bg-accent"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  Bekor qilish
                </button>
              )}
            </div>
            {exportState.kind === "done" && (
              <div className="mt-4">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#2FB8B0]">
                    <Check className="size-3.5" aria-hidden="true" /> Tayyor MP4
                  </h4>
                  <span className="text-[10px] text-muted-foreground">
                    {exportState.sizeMb} MB
                  </span>
                </div>
                <div
                  className="mx-auto mt-3 max-w-[200px] overflow-hidden rounded-lg bg-black"
                  style={{ aspectRatio: "9 / 16" }}
                >
                  <video
                    src={exportState.url}
                    controls
                    playsInline
                    preload="metadata"
                    className="size-full object-contain"
                    aria-label="Tayyor Cosmic Kinetic video"
                  />
                </div>
                <p className="mt-2 truncate text-[10px] text-muted-foreground">
                  {exportState.fileName}
                </p>
                <a
                  href={exportState.url}
                  download={exportState.fileName}
                  className="btn-primary mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold"
                >
                  <Download className="size-3.5" aria-hidden="true" /> MP4 yuklab olish
                </a>
              </div>
            )}
          </section>

          <p className="rounded-xl border border-[#6E1F1A]/35 bg-[#6E1F1A]/10 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            Avto rejim adaptiv qoidalarni qo‘llaydi: qisqa so‘zlarga DropIn/GhostZoom, uzun
            so‘zlarga EchoTunnel/GlowPulse, 2–3 so‘zli guruhlarga Stack/SideBySide, kuchli
            beatlarga ThroughLetter va flash. Bir xil effekt ketma-ket takrorlanmaydi, maqsadli
            temp 86 BPM.
          </p>
        </div>
      </div>
    </section>
  );
}
