// Browser-only: encodes the mixed timeline audio to MP3 with ffmpeg.wasm (loaded on demand).
import { mixProjectAudio } from "./audio";
import type { JustEditProject } from "./schema";

type FfmpegInstance = {
  load: (config: { coreURL: string; wasmURL: string }) => Promise<void>;
  writeFile: (path: string, data: Uint8Array) => Promise<unknown>;
  exec: (args: string[]) => Promise<number>;
  readFile: (path: string) => Promise<Uint8Array | string>;
  terminate: () => Promise<void> | void;
};

function audioBufferToWav(buffer: AudioBuffer): Uint8Array {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytes = new ArrayBuffer(44 + frames * channels * 2);
  const view = new DataView(bytes);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + frames * channels * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, frames * channels * 2, true);
  const data: Float32Array[] = [];
  for (let channel = 0; channel < channels; channel++) data.push(buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = Math.max(-1, Math.min(1, data[channel]?.[frame] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(bytes);
}

export async function exportMixedAudioMp3(
  project: JustEditProject,
  buffers: Map<string, AudioBuffer>,
  duration: number,
): Promise<Blob> {
  const mixed = mixProjectAudio(project, buffers, duration);
  if (!mixed) throw new Error("MP3 eksporti uchun audio qatlam qo‘shing.");
  const wav = audioBufferToWav(mixed);
  const ffmpegModule: unknown = await import("@ffmpeg/ffmpeg");
  const FFmpeg = (ffmpegModule as { FFmpeg: new () => FfmpegInstance }).FFmpeg;
  const utilModule: unknown = await import("@ffmpeg/util");
  const toBlobURL = (utilModule as { toBlobURL: (url: string, type: string) => Promise<string> })
    .toBlobURL;
  const ffmpeg = new FFmpeg();
  const coreBase = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";
  try {
    await ffmpeg.load({
      coreURL: await toBlobURL(`${coreBase}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${coreBase}/ffmpeg-core.wasm`, "application/wasm"),
    });
    await ffmpeg.writeFile("justedit.wav", wav);
    const code = await ffmpeg.exec(["-i", "justedit.wav", "-b:a", "192k", "justedit.mp3"]);
    if (code !== 0) throw new Error("ffmpeg.wasm MP3 ga o‘gira olmadi.");
    const output = await ffmpeg.readFile("justedit.mp3");
    const bytes =
      typeof output === "string" ? new TextEncoder().encode(output) : output;
    return new Blob([bytes as unknown as BlobPart], { type: "audio/mpeg" });
  } finally {
    await Promise.resolve(ffmpeg.terminate()).catch(() => undefined);
  }
}
