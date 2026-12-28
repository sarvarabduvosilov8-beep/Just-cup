import type { JustEditAudioLayer, JustEditProject } from "./schema";

let sharedContext: AudioContext | null = null;

export function getJustEditAudioContext(): AudioContext {
  if (!sharedContext || sharedContext.state === "closed") {
    sharedContext = new AudioContext();
  }
  return sharedContext;
}

export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const context = getJustEditAudioContext();
  const bytes = await file.arrayBuffer();
  return context.decodeAudioData(bytes.slice(0));
}

export async function decodeAudioUrl(url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Audio faylni yuklab bo‘lmadi.");
  const bytes = await response.arrayBuffer();
  return getJustEditAudioContext().decodeAudioData(bytes);
}

export function waveformPeaks(buffer: AudioBuffer, buckets = 96): number[] {
  const channel = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(channel.length / buckets));
  const peaks: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    const start = bucket * step;
    let peak = 0;
    const end = Math.min(channel.length, start + step);
    for (let index = start; index < end; index += Math.max(1, Math.floor(step / 24))) {
      const value = Math.abs(channel[index] ?? 0);
      if (value > peak) peak = value;
    }
    peaks.push(Math.min(1, peak));
  }
  return peaks;
}

function automationValueAt(layer: JustEditAudioLayer, localTime: number): number {
  const points = [...layer.automation].sort((a, b) => a.time - b.time);
  if (points.length === 0) return 1;
  if (localTime <= points[0]!.time) return points[0]!.value;
  const last = points[points.length - 1]!;
  if (localTime >= last.time) return last.value;
  for (let index = 0; index < points.length - 1; index++) {
    const from = points[index]!;
    const to = points[index + 1]!;
    if (localTime >= from.time && localTime <= to.time) {
      const span = Math.max(1e-6, to.time - from.time);
      const progress = (localTime - from.time) / span;
      return from.value + (to.value - from.value) * progress;
    }
  }
  return 1;
}

export function audioLayerGainAt(layer: JustEditAudioLayer, localTime: number): number {
  let gain = layer.volume;
  if (layer.fadeIn > 0 && localTime < layer.fadeIn) {
    gain *= Math.max(0, localTime / layer.fadeIn);
  }
  const remaining = layer.duration - localTime;
  if (layer.fadeOut > 0 && remaining < layer.fadeOut) {
    gain *= Math.max(0, remaining / layer.fadeOut);
  }
  gain *= automationValueAt(layer, localTime);
  return Math.max(0, gain);
}

/** Mixes every audible audio layer of the timeline into one stereo buffer. */
export function mixProjectAudio(
  project: JustEditProject,
  buffers: Map<string, AudioBuffer>,
  duration: number,
): AudioBuffer | null {
  const audioLayers = project.layers.filter(
    (layer): layer is JustEditAudioLayer => layer.kind === "audio" && !layer.hidden,
  );
  const usable = audioLayers.filter((layer) => buffers.has(layer.mediaId));
  if (usable.length === 0) return null;
  const sampleRate = usable[0] ? buffers.get(usable[0].mediaId)!.sampleRate : 48000;
  const length = Math.max(1, Math.ceil(duration * sampleRate));
  const output = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
  const left = output.getChannelData(0);
  const right = output.getChannelData(1);

  for (const layer of usable) {
    const buffer = buffers.get(layer.mediaId);
    if (!buffer) continue;
    const mutedTracks = new Set(
      project.tracks.filter((track) => track.kind === "audio" && track.muted).map((track) => track.id),
    );
    if (mutedTracks.has(layer.trackId)) continue;
    const speed = Math.max(0.05, layer.speed || 1);
    const sourceChannels = Math.min(2, buffer.numberOfChannels);
    const sourceLeft = buffer.getChannelData(0);
    const sourceRight = sourceChannels > 1 ? buffer.getChannelData(1) : sourceLeft;
    const startSample = Math.max(0, Math.floor(layer.start * sampleRate));
    const endSample = Math.min(length, Math.ceil((layer.start + layer.duration) * sampleRate));
    const ratio = buffer.sampleRate / sampleRate;
    for (let sample = startSample; sample < endSample; sample++) {
      const localTime = sample / sampleRate - layer.start;
      const gain = audioLayerGainAt(layer, localTime);
      if (gain <= 0) continue;
      const played = localTime * speed;
      const sourceTime = layer.reversed
        ? layer.sourceStart + layer.sourceDuration - played
        : layer.sourceStart + played;
      const sourcePosition = sourceTime * buffer.sampleRate;
      const index = Math.floor(sourcePosition);
      if (index < 0 || index >= buffer.length - 1) continue;
      const fraction = sourcePosition - index;
      const nextIndex = Math.min(buffer.length - 1, index + 1);
      const l = (sourceLeft[index] ?? 0) * (1 - fraction) + (sourceLeft[nextIndex] ?? 0) * fraction;
      const r = (sourceRight[index] ?? 0) * (1 - fraction) + (sourceRight[nextIndex] ?? 0) * fraction;
      left[sample] = (left[sample] ?? 0) + l * gain;
      right[sample] = (right[sample] ?? 0) + r * gain;
    }
    void ratio;
  }

  for (let index = 0; index < length; index++) {
    left[index] = Math.max(-1, Math.min(1, left[index] ?? 0));
    right[index] = Math.max(-1, Math.min(1, right[index] ?? 0));
  }
  return output;
}

export type PreviewAudioHandle = { stop: () => void };

/** Schedules the timeline audio from `fromTime` for live preview. */
export function startPreviewAudio(
  project: JustEditProject,
  buffers: Map<string, AudioBuffer>,
  fromTime: number,
  onEnded?: () => void,
): PreviewAudioHandle {
  const context = getJustEditAudioContext();
  const master = context.createGain();
  master.gain.value = 0.9;
  master.connect(context.destination);
  const sources: AudioBufferSourceNode[] = [];
  const mutedTracks = new Set(
    project.tracks.filter((track) => track.kind === "audio" && track.muted).map((track) => track.id),
  );
  let latestEnd = 0;
  for (const layer of project.layers) {
    if (layer.kind !== "audio" || layer.hidden || mutedTracks.has(layer.trackId)) continue;
    const buffer = buffers.get(layer.mediaId);
    if (!buffer) continue;
    const layerEnd = layer.start + layer.duration;
    if (layerEnd <= fromTime) continue;
    const playStart = Math.max(fromTime, layer.start);
    const delay = Math.max(0, playStart - fromTime);
    const offset = playStart - layer.start;
    const speed = Math.max(0.05, layer.speed || 1);
    const source = context.createBufferSource();
    const gain = context.createGain();
    const reversedBuffer = layer.reversed ? reverseBuffer(context, buffer) : buffer;
    source.buffer = reversedBuffer;
    source.playbackRate.value = speed;
    const localStart = layer.reversed ? layer.sourceStart + layer.sourceDuration - offset * speed : layer.sourceStart + offset * speed;
    const remainingTimeline = Math.max(0.01, layerEnd - playStart);
    const remainingSource = Math.max(0.01, layer.sourceDuration - offset * speed);
    const playDuration = Math.min(remainingTimeline, remainingSource / speed);
    const baseGain = layer.volume;
    gain.gain.setValueAtTime(Math.max(0, baseGain * automationOrFade(layer, offset)), context.currentTime + delay);
    const steps = 24;
    for (let step = 1; step <= steps; step++) {
      const t = (playDuration * step) / steps;
      const value = baseGain * automationOrFade(layer, offset + t);
      gain.gain.linearRampToValueAtTime(Math.max(0, value), context.currentTime + delay + t);
    }
    source.connect(gain);
    gain.connect(master);
    try {
      source.start(context.currentTime + delay, clampOffset(localStart, reversedBuffer.duration), Math.max(0.01, playDuration));
      sources.push(source);
    } catch {
      // Some buffers cannot be scheduled at the very end of the timeline.
    }
    latestEnd = Math.max(latestEnd, delay + playDuration);
  }
  if (sources.length > 0 && onEnded) {
    const timer = window.setTimeout(onEnded, latestEnd * 1000 + 60);
    sources[0]?.addEventListener("ended", () => window.clearTimeout(timer));
  }
  return {
    stop() {
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // already stopped
        }
        source.disconnect();
      }
      master.disconnect();
    },
  };
}

function clampOffset(offset: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.max(0, Math.min(duration - 0.01, offset));
}

function automationOrFade(layer: JustEditAudioLayer, localTime: number): number {
  let gain = 1;
  if (layer.fadeIn > 0 && localTime < layer.fadeIn) gain *= Math.max(0, localTime / layer.fadeIn);
  const remaining = layer.duration - localTime;
  if (layer.fadeOut > 0 && remaining < layer.fadeOut) gain *= Math.max(0, remaining / layer.fadeOut);
  return gain * automationValueAt(layer, localTime);
}

function reverseBuffer(context: BaseAudioContext, source: AudioBuffer): AudioBuffer {
  const output = new AudioBuffer({
    length: source.length,
    numberOfChannels: source.numberOfChannels,
    sampleRate: source.sampleRate,
  });
  for (let channel = 0; channel < source.numberOfChannels; channel++) {
    const input = source.getChannelData(channel);
    const reversed = output.getChannelData(channel);
    for (let index = 0; index < input.length; index++) {
      reversed[index] = input[input.length - 1 - index] ?? 0;
    }
  }
  void context;
  return output;
}

export function detectBeats(buffer: AudioBuffer, limit = 200): { beats: number[]; bpm: number } {
  const channel = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const hop = Math.max(1, Math.floor(sampleRate * 0.02));
  const frames = Math.floor(channel.length / hop);
  const energies: number[] = [];
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let offset = 0; offset < hop; offset += 4) {
      const value = channel[frame * hop + offset] ?? 0;
      sum += value * value;
    }
    energies.push(sum);
  }
  const onsets = energies.map((energy, index) =>
    index === 0 ? 0 : Math.max(0, energy - (energies[index - 1] ?? 0)),
  );
  const average = onsets.reduce((sum, value) => sum + value, 0) / Math.max(1, onsets.length);
  const beats: number[] = [];
  let last = -10;
  for (let index = 1; index < onsets.length - 1; index++) {
    const value = onsets[index] ?? 0;
    if (value > average * 2.2 && value >= (onsets[index - 1] ?? 0) && value >= (onsets[index + 1] ?? 0)) {
      const time = (index * hop) / sampleRate;
      if (time - last > 0.25) {
        beats.push(Number(time.toFixed(3)));
        last = time;
      }
      if (beats.length >= limit) break;
    }
  }
  const intervals = beats
    .slice(1)
    .map((time, index) => time - (beats[index] ?? 0))
    .filter((interval) => interval > 0.25 && interval < 1.2)
    .sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)] ?? 0.6977;
  const bpm = Math.round(60 / median);
  return { beats, bpm: bpm > 40 && bpm < 220 ? bpm : 86 };
}

export type JustEditSoundEffectId = "whoosh" | "pop" | "click" | "riser" | "impact" | "sparkle";

export const JUSTEDIT_SOUND_EFFECTS: readonly { id: JustEditSoundEffectId; label: string }[] = [
  { id: "whoosh", label: "Whoosh" },
  { id: "pop", label: "Pop" },
  { id: "click", label: "Click" },
  { id: "riser", label: "Riser" },
  { id: "impact", label: "Impact" },
  { id: "sparkle", label: "Sparkle" },
];

/** Synthesises a small reusable sound effect buffer (no external assets). */
export function createSoundEffectBuffer(id: JustEditSoundEffectId): AudioBuffer {
  const context = getJustEditAudioContext();
  const sampleRate = context.sampleRate;
  const configs: Record<JustEditSoundEffectId, { duration: number; build: (t: number, i: number, sr: number) => number }> = {
    whoosh: {
      duration: 0.7,
      build: (t) => {
        const noise = Math.random() * 2 - 1;
        const envelope = Math.sin(Math.PI * Math.min(1, t / 0.7)) ** 2;
        return noise * envelope * 0.5;
      },
    },
    pop: {
      duration: 0.18,
      build: (t) => Math.sin(2 * Math.PI * (220 + t * 1400) * t) * Math.exp(-t * 26) * 0.8,
    },
    click: {
      duration: 0.06,
      build: (t) => (Math.random() * 2 - 1) * Math.exp(-t * 85) * 0.8,
    },
    riser: {
      duration: 1.2,
      build: (t) => Math.sin(2 * Math.PI * (180 + t * t * 900) * t) * Math.min(1, t / 1.2) * 0.5,
    },
    impact: {
      duration: 0.6,
      build: (t) => Math.sin(2 * Math.PI * 58 * t) * Math.exp(-t * 7) * 0.9 + (Math.random() * 2 - 1) * Math.exp(-t * 20) * 0.25,
    },
    sparkle: {
      duration: 0.5,
      build: (t) => Math.sin(2 * Math.PI * (880 + Math.sin(t * 38) * 240) * t) * Math.exp(-t * 9) * 0.35,
    },
  };
  const config = configs[id];
  const length = Math.max(1, Math.floor(config.duration * sampleRate));
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let index = 0; index < length; index++) {
    const t = index / sampleRate;
    const sample = Math.max(-1, Math.min(1, config.build(t, index, sampleRate)));
    left[index] = sample;
    right[index] = sample;
  }
  return buffer;
}
