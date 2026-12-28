// Browser-only: renders the deterministic Cosmic Kinetic scene frame by frame and encodes it to MP4.
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import * as THREE from "three";
import { StudioError } from "./audio";
import {
  COSMIC_COLORS,
  COSMIC_EXPORT_HEIGHT,
  COSMIC_EXPORT_WIDTH,
  COSMIC_FPS,
  COSMIC_FRAME_COUNT,
  COSMIC_PREVIEW_DURATION,
  getCosmicFrameState,
  scheduleCosmicEffects,
  type CosmicBackgroundSetting,
  type CosmicEffectSetting,
  type KineticWord,
} from "./cosmic-kinetic";
import { createCosmicStage } from "./cosmic-scene";
import { getQuality } from "./quality";
import { getRenderVideoBitrate, RENDER_AUDIO_BITRATE } from "./render-limits";

export type CosmicExportMedia = { kind: "image" | "video"; url: string };

export type CosmicExportOptions = {
  words: KineticWord[];
  audio: AudioBuffer | null;
  background: CosmicBackgroundSetting;
  effect: CosmicEffectSetting;
  watermark: boolean;
  media: CosmicExportMedia | null;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
};

function sliceAudio(audio: AudioBuffer, length: number, channels: number): AudioBuffer {
  const out = new AudioBuffer({
    length,
    numberOfChannels: channels,
    sampleRate: audio.sampleRate,
  });
  for (let channel = 0; channel < channels; channel++) {
    out.copyToChannel(
      audio.getChannelData(Math.min(channel, audio.numberOfChannels - 1)).subarray(0, length),
      channel,
    );
  }
  return out;
}

function silenceAudio(duration: number, channels: number, sampleRate: number): AudioBuffer | null {
  const length = Math.round(duration * sampleRate);
  return length > 0 ? new AudioBuffer({ length, numberOfChannels: channels, sampleRate }) : null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new StudioError("Tanlangan rasmni MP4 uchun ochib bo‘lmadi.", "Rasm yuklanmadi"));
    image.src = url;
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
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
      if (!video.videoWidth || !video.videoHeight) {
        reject(new StudioError("Tanlangan videoni MP4 uchun ochib bo‘lmadi.", "Video o‘lchami noma’lum"));
        return;
      }
      resolve(video);
    };
    const onError = () => {
      cleanup();
      reject(new StudioError("Tanlangan videoni MP4 uchun ochib bo‘lmadi.", "Video dekoderi xatolik qaytardi"));
    };
    video.addEventListener("loadeddata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

async function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const target = time % duration;
  if (Math.abs(video.currentTime - target) < 0.0005 && video.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 900);
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}

export async function exportCosmicKineticVideo(options: CosmicExportOptions): Promise<Blob> {
  const { words, audio, background, effect, watermark, media, onProgress, signal } = options;
  if (typeof VideoEncoder === "undefined") {
    throw new StudioError(
      "Bu brauzer video eksportni qo‘llab-quvvatlamaydi. Chrome, Edge yoki yangi Safari’da ochib ko‘ring.",
      "WebCodecs (VideoEncoder) mavjud emas",
    );
  }

  await Promise.all([
    document.fonts.load('700 40px "Bebas Neue"').catch(() => []),
    document.fonts.load('400 60px "Yellowtail"').catch(() => []),
  ]);

  const width = COSMIC_EXPORT_WIDTH;
  const height = COSMIC_EXPORT_HEIGHT;
  const quality = getQuality("1080p");
  const bitrate = getRenderVideoBitrate(quality, COSMIC_PREVIEW_DURATION);

  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  const videoCodec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), {
    width,
    height,
    bitrate,
  });
  if (!videoCodec) {
    throw new StudioError(
      "Qurilmangiz bu sifatda video yoza olmadi. Pastroq sifatni tanlab qayta urinib ko‘ring.",
      `${width}×${height} uchun video kodek topilmadi`,
    );
  }
  const audioChannels = audio ? Math.min(2, audio.numberOfChannels) : 0;
  const audioCodec =
    audio && audioChannels > 0
      ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
          numberOfChannels: audioChannels,
          sampleRate: audio.sampleRate,
        })
      : null;
  if (audio && audioChannels > 0 && !audioCodec) {
    throw new StudioError(
      "Brauzer ovozni MP4 ga yoza olmadi.",
      `${audio.sampleRate} Hz, ${audioChannels} kanal uchun audio kodek topilmadi`,
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  let renderer: THREE.WebGLRenderer | null = null;
  let image: HTMLImageElement | null = null;
  let video: HTMLVideoElement | null = null;
  const stage = createCosmicStage();
  stage.setWords(words);
  stage.setSettings({ background, effect, watermark });
  const schedule = scheduleCosmicEffects(words);

  try {
    const activeRenderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer = activeRenderer;
    activeRenderer.setPixelRatio(1);
    activeRenderer.setSize(width, height, false);
    activeRenderer.outputColorSpace = THREE.SRGBColorSpace;
    activeRenderer.setClearColor(COSMIC_COLORS.black);

    if (media?.kind === "image") {
      image = await loadImage(media.url);
      stage.setMedia({ kind: "image", image });
    } else if (media?.kind === "video") {
      video = await loadVideo(media.url);
      stage.setMedia({ kind: "video", video });
    }

    const output = new Output({ format, target: new BufferTarget() });
    const videoSource = new CanvasSource(canvas, {
      codec: videoCodec,
      bitrate,
      keyFrameInterval: 2,
    });
    const audioSource =
      audio && audioCodec
        ? new AudioBufferSource({ codec: audioCodec, bitrate: RENDER_AUDIO_BITRATE })
        : null;
    output.addVideoTrack(videoSource, { frameRate: COSMIC_FPS });
    if (audioSource) output.addAudioTrack(audioSource);

    await output.start();
    for (let frame = 0; frame < COSMIC_FRAME_COUNT; frame++) {
      if (signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError");
      const time = frame / COSMIC_FPS;
      if (video) {
        const state = getCosmicFrameState(frame, {
          words,
          effectSchedule: schedule,
          background,
          effect,
          watermark,
          hasMedia: true,
        });
        if (state.background === "user-media") await seekVideo(video, time);
        else if (!video.paused) video.pause();
      }
      stage.update(frame);
      activeRenderer.render(stage.scene, stage.camera);
      await videoSource.add(time, 1 / COSMIC_FPS);
      if (frame % 6 === 0) {
        onProgress(frame / COSMIC_FRAME_COUNT);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (audioSource && audio) {
      const audioLength = Math.min(
        audio.length,
        Math.floor(COSMIC_PREVIEW_DURATION * audio.sampleRate),
      );
      if (audioLength > 0) {
        await audioSource.add(sliceAudio(audio, audioLength, audioChannels));
      }
      const audioDuration = audioLength / audio.sampleRate;
      const trailingSilence = silenceAudio(
        COSMIC_PREVIEW_DURATION - audioDuration,
        audioChannels,
        audio.sampleRate,
      );
      if (trailingSilence) await audioSource.add(trailingSilence);
    }

    await output.finalize();
    onProgress(1);
    const buffer = output.target.buffer;
    if (!buffer) throw new StudioError("Video fayli bo‘sh chiqdi.", "BufferTarget.buffer null");
    return new Blob([buffer], { type: "video/mp4" });
  } catch (error) {
    if (error instanceof StudioError || (error instanceof DOMException && error.name === "AbortError")) {
      throw error;
    }
    throw new StudioError(
      "Cosmic Kinetic videosini yozishda xatolik yuz berdi. Qayta urinib ko‘ring.",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  } finally {
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    image = null;
    stage.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
