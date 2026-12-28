import { useEffect, useRef } from "react";

type AudioWaveformPreviewProps = {
  peaks: number[];
  duration: number;
  height?: number;
  label?: string;
};

type WaveSurferInstance = { destroy: () => void };
type WaveSurferFactory = {
  create: (options: Record<string, unknown>) => WaveSurferInstance;
};

/** Wavesurfer.js waveform for the selected audio layer, driven by already-decoded peaks. */
export function AudioWaveformPreview({
  peaks,
  duration,
  height = 52,
  label,
}: AudioWaveformPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || peaks.length === 0 || duration <= 0) return;
    let destroyed = false;
    let instance: WaveSurferInstance | null = null;
    void (async () => {
      try {
        const imported: unknown = await import("wavesurfer.js");
        const mod = imported as { default?: WaveSurferFactory } & WaveSurferFactory;
        const factory = mod.default ?? mod;
        if (destroyed || typeof factory.create !== "function") return;
        instance = factory.create({
          container,
          height,
          duration,
          peaks: [peaks],
          waveColor: "rgba(238,232,216,0.38)",
          progressColor: "#2FB8B0",
          cursorColor: "rgba(238,232,216,0.7)",
          cursorWidth: 1,
          barWidth: 2,
          barGap: 2,
          barRadius: 2,
          normalize: true,
          interact: false,
        });
      } catch {
        // Waveform is a visual aid only; keep the panel usable without it.
      }
    })();
    return () => {
      destroyed = true;
      instance?.destroy();
      container.innerHTML = "";
    };
  }, [peaks, duration, height]);

  if (peaks.length === 0 || duration <= 0) {
    return (
      <p className="rounded-lg border border-dashed border-border p-2 text-[10px] text-muted-foreground">
        Waveform uchun audio qatlam tanlang.
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-black/30 p-1">
      {label && <p className="truncate px-1 text-[9px] text-muted-foreground">{label}</p>}
      <div ref={containerRef} className="w-full" />
    </div>
  );
}
