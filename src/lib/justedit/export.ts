// Browser-only: renders a JustEDIT project frame by frame and encodes it to MP4.
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import { StudioError } from "@/lib/studio/audio";
import { mixProjectAudio } from "./audio";
import {
  getRenderBitrate,
  getRenderDimensions,
  getRenderMimeType,
  normalizeRenderFormat,
  type JustEditRenderFormat,
  type JustEditRenderQuality,
} from "./render-settings";
import {
  drawProjectFrame,
  resolveLayerSourceTime,
  seekVideoFrame,
  type JustEditMediaMap,
} from "./renderer";
import type { JustEditProject } from "./schema";
import { RENDER_AUDIO_BITRATE } from "@/lib/studio/render-limits";

export {
  getRenderDimensions,
  getRenderBitrate,
  getRenderFileExtension,
  getRenderMimeType,
  JUSTEDIT_RENDER_QUALITIES,
  JUSTEDIT_RENDER_FORMATS,
  type JustEditRenderFormat,
  type JustEditRenderQuality,
} from "./render-settings";

export type JustEditRenderOptions = {
  project: JustEditProject;
  media: JustEditMediaMap;
  duration: number;
  quality: JustEditRenderQuality;
  fps: number;
  format?: JustEditRenderFormat;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
};

export type JustEditRenderAdapter = {
  id: string;
  label: string;
  description: string;
  isAvailable: () => boolean;
  render: (options: JustEditRenderOptions) => Promise<Blob>;
};

async function renderWithCanvas(options: JustEditRenderOptions): Promise<Blob> {
  const { project, media, duration, quality, fps, onProgress, signal } = options;
  if (typeof VideoEncoder === "undefined") {
    throw new StudioError(
      "Bu brauzer video eksportni qo‘llab-quvvatlamaydi. Chrome, Edge yoki yangi Safari’da ochib ko‘ring.",
      "WebCodecs (VideoEncoder) mavjud emas",
    );
  }

  const dimensions = getRenderDimensions(project.aspect, quality);
  const width = dimensions.width;
  const height = dimensions.height;
  const bitrate = getRenderBitrate(quality);
  const containerFormat = normalizeRenderFormat(options.format);
  const blobType = getRenderMimeType(containerFormat);

  const format =
    containerFormat === "webm" ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: "in-memory" });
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

  const audioBuffers = new Map<string, AudioBuffer>();
  for (const runtime of media.values()) {
    if (runtime.asset.kind === "audio" && runtime.audioBuffer) {
      audioBuffers.set(runtime.asset.id, runtime.audioBuffer);
    }
  }
  const mixedAudio = mixProjectAudio(project, audioBuffers, duration);
  const audioChannels = mixedAudio ? Math.min(2, mixedAudio.numberOfChannels) : 0;
  const audioCodec = mixedAudio
    ? await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), {
        numberOfChannels: audioChannels,
        sampleRate: mixedAudio.sampleRate,
      })
    : null;
  if (mixedAudio && !audioCodec) {
    throw new StudioError(
      "Brauzer ovozni MP4 ga yoza olmadi.",
      `${mixedAudio.sampleRate} Hz, ${audioChannels} kanal uchun audio kodek topilmadi`,
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    throw new StudioError("Brauzer video chizishni qo‘llab-quvvatlamadi.", "canvas 2d context yo‘q");
  }

  const output = new Output({ format, target: new BufferTarget() });
  const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2 });
  const audioSource =
    mixedAudio && audioCodec
      ? new AudioBufferSource({ codec: audioCodec, bitrate: RENDER_AUDIO_BITRATE })
      : null;
  output.addVideoTrack(videoSource, { frameRate: fps });
  if (audioSource) output.addAudioTrack(audioSource);

  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const videoLayers = project.layers.filter(
    (layer) => layer.kind === "video" && !layer.hidden,
  );

  try {
    await output.start();
    for (let frame = 0; frame < totalFrames; frame++) {
      if (signal?.aborted) throw new DOMException("Bekor qilindi", "AbortError");
      const time = frame / fps;
      for (const layer of videoLayers) {
        if (layer.kind !== "video") continue;
        const runtime = media.get(layer.mediaId);
        if (!runtime?.video) continue;
        const localTime = Math.max(0, Math.min(layer.duration - 0.001, time - layer.start));
        const needed = time >= layer.start - 2 && time <= layer.start + layer.duration + 2;
        if (!needed) continue;
        await seekVideoFrame(runtime.video, resolveLayerSourceTime(layer, localTime));
      }
      drawProjectFrame(context, project, time, media, width, height);
      await videoSource.add(time, 1 / fps);
      if (frame % 4 === 0 || frame === totalFrames - 1) {
        onProgress((frame + 1) / totalFrames);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    if (audioSource && mixedAudio) {
      await audioSource.add(mixedAudio);
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    if (error instanceof StudioError || (error instanceof DOMException && error.name === "AbortError")) {
      throw error;
    }
    throw new StudioError(
      "Videoni yozishda xatolik yuz berdi. Pastroq sifatni tanlab qayta urinib ko‘ring.",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  }

  onProgress(1);
  const buffer = output.target.buffer;
  if (!buffer) throw new StudioError("Video fayli bo‘sh chiqdi.", "BufferTarget.buffer null");
  return new Blob([buffer], { type: blobType });
}

export const browserCanvasRenderAdapter: JustEditRenderAdapter = {
  id: "browser-webcodecs",
  label: "Brauzer WebCodecs",
  description: "Canvas + WebCodecs orqali qurilmada tez MP4 yoki WebM eksport.",
  isAvailable: () => typeof VideoEncoder !== "undefined",
  render: renderWithCanvas,
};

/**
 * Adapter registry. A Remotion composition renderer, an ffmpeg.wasm transcoder or a
 * dedicated render worker can be registered at runtime without touching the editor.
 */
export const justEditRenderAdapters: JustEditRenderAdapter[] = [browserCanvasRenderAdapter];

export function registerJustEditRenderAdapter(adapter: JustEditRenderAdapter): void {
  const existing = justEditRenderAdapters.findIndex((item) => item.id === adapter.id);
  if (existing >= 0) justEditRenderAdapters[existing] = adapter;
  else justEditRenderAdapters.push(adapter);
}

export async function exportJustEditProject(
  options: JustEditRenderOptions & { adapterId?: string },
): Promise<Blob> {
  const adapter =
    justEditRenderAdapters.find((item) => item.id === options.adapterId) ??
    justEditRenderAdapters.find((item) => item.isAvailable()) ??
    browserCanvasRenderAdapter;
  if (!adapter.isAvailable()) {
    throw new StudioError(
      "Bu brauzerda MP4 eksport adapteri ishlamaydi. Chrome, Edge yoki yangi Safari’da urinib ko‘ring.",
    );
  }
  return adapter.render(options);
}
