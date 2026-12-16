// Browser-only: decodes an uploaded MP3 / video into audio and prepares the small file sent for subtitles.
export class StudioError extends Error {
  readonly detail: string | null;
  constructor(message: string, detail: string | null = null) {
    super(message);
    this.name = "StudioError";
    this.detail = detail;
  }
}

export const MAX_FILE_BYTES = 300 * 1024 * 1024;
export const MAX_DURATION_SECONDS = 600;
const SPEECH_RATE = 16_000;

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function decodeWithMediabunny(file: File): Promise<AudioBuffer> {
  const { Input, BlobSource, ALL_FORMATS, AudioBufferSink } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new StudioError("Bu faylda ovoz yo‘lagi topilmadi.", `${file.name} (${file.type || "noma’lum tur"})`);
    const sink = new AudioBufferSink(track);
    const parts: AudioBuffer[] = [];
    let length = 0;
    for await (const { buffer } of sink.buffers()) {
      parts.push(buffer);
      length += buffer.length;
    }
    const first = parts[0];
    if (!first || length === 0) throw new StudioError("Fayldagi ovozni o‘qib bo‘lmadi.", "Dekoder bo‘sh natija qaytardi");
    const channels = Math.min(2, first.numberOfChannels);
    const out = new AudioBuffer({ length, numberOfChannels: channels, sampleRate: first.sampleRate });
    let offset = 0;
    for (const part of parts) {
      for (let c = 0; c < channels; c++) {
        out.copyToChannel(part.getChannelData(Math.min(c, part.numberOfChannels - 1)), c, offset);
      }
      offset += part.length;
    }
    return out;
  } finally {
    input.dispose();
  }
}

export async function decodeAudio(file: File): Promise<AudioBuffer> {
  if (file.size === 0) throw new StudioError("Fayl bo‘sh.", file.name);
  if (file.size > MAX_FILE_BYTES) {
    throw new StudioError("Fayl juda katta (300 MB dan oshmasin).", `${(file.size / 1048576).toFixed(1)} MB`);
  }
  let buffer: AudioBuffer;
  const context = new AudioContext();
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch (nativeError) {
    try {
      buffer = await decodeWithMediabunny(file);
    } catch (fallbackError) {
      if (fallbackError instanceof StudioError) throw fallbackError;
      throw new StudioError(
        "Fayldagi ovozni o‘qib bo‘lmadi. MP3, M4A, WAV yoki MP4 fayl yuklab ko‘ring.",
        `${file.name} (${file.type || "noma’lum tur"}) — ${describe(nativeError)}; ${describe(fallbackError)}`,
      );
    }
  } finally {
    void context.close();
  }
  if (buffer.duration > MAX_DURATION_SECONDS) {
    throw new StudioError(
      "Fayl juda uzun — 10 daqiqadan qisqa bo‘lsin.",
      `Davomiyligi: ${Math.round(buffer.duration)} soniya`,
    );
  }
  return buffer;
}

/** 16 kHz mono WAV: small enough to send, and what Whisper works with internally. */
export async function toSpeechWav(buffer: AudioBuffer): Promise<File> {
  const frames = Math.max(1, Math.ceil(buffer.duration * SPEECH_RATE));
  const offline = new OfflineAudioContext(1, frames, SPEECH_RATE);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);

  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SPEECH_RATE, true);
  view.setUint32(28, SPEECH_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new File([bytes], "audio.wav", { type: "audio/wav" });
}
