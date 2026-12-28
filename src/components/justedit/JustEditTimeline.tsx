import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { JustEditLayer, JustEditProject, JustEditTrack, JustEditTrackKind } from "@/lib/justedit/schema";
import { clamp } from "@/lib/justedit/timeline";
import { cn } from "@/lib/utils";

export type JustEditTimelineProps = {
  project: JustEditProject;
  playhead: number;
  selectedLayerId: string | null;
  zoom: number;
  snapEnabled: boolean;
  waveforms: Map<string, number[]>;
  onSeek: (time: number) => void;
  onSelectLayer: (layerId: string | null) => void;
  onZoomChange: (zoom: number) => void;
  onToggleSnap: () => void;
  onToggleTrackMuted: (trackId: string) => void;
  onToggleTrackHidden: (trackId: string) => void;
  onToggleTrackLocked: (trackId: string) => void;
  onAddTrack: (kind: JustEditTrackKind) => void;
  onBeginLayerEdit: () => void;
  onSetLayerTiming: (layerId: string, start: number, end: number) => void;
  onAddMediaAt: (assetId: string, trackId: string, time: number) => void;
  onAddTextAt: (trackId: string, time: number) => void;
  onSplitPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
};

function WaveformMini({ peaks, layer, waveforms }: { peaks: number[]; layer: JustEditLayer; waveforms: Map<string, number[]> }): null {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.clientWidth || 120;
    const height = canvas.clientHeight || 26;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const full = layer.kind === "audio" ? waveforms.get(layer.mediaId) : undefined;
    const source = full ?? peaks;
    if (!source || source.length === 0) return;
    ctx.fillStyle = "rgba(238,232,216,0.55)";
    const bars = Math.max(8, Math.floor(width / 3));
    for (let index = 0; index < bars; index++) {
      const sampleIndex = Math.floor((index / bars) * source.length);
      const value = source[sampleIndex] ?? 0;
      const barHeight = Math.max(1.5, value * (height - 4));
      ctx.fillRect(index * 3, (height - barHeight) / 2, 2, barHeight);
    }
  }, [layer, peaks, waveforms]);
  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-x-1 bottom-1 h-6 w-[calc(100%-8px)] opacity-80" aria-hidden="true" />;
}

function layerColor(layer: JustEditLayer): string {
  if (layer.kind === "video" || layer.kind === "image") return "border-[#2FB8B0]/55 bg-[#2FB8B0]/15";
  if (layer.kind === "audio") return "border-[#E0A458]/60 bg-[#E0A458]/12";
  if (layer.kind === "text") return "border-[#EEE8D8]/40 bg-[#EEE8D8]/12";
  if (layer.kind === "captions") return "border-[#7AA2F7]/60 bg-[#7AA2F7]/15";
  if (layer.kind === "shape") return "border-[#C792EA]/50 bg-[#C792EA]/12";
  return "border-[#FF7B72]/50 bg-[#FF7B72]/12";
}

function layerKindLabel(layer: JustEditLayer): string {
  if (layer.kind === "video") return "Video";
  if (layer.kind === "image") return "Rasm";
  if (layer.kind === "audio") return "Audio";
  if (layer.kind === "text") return "Matn";
  if (layer.kind === "captions") return "Subtitr";
  if (layer.kind === "shape") return "Shakl";
  return "Zarra";
}

export function JustEditTimeline({
  project,
  playhead,
  selectedLayerId,
  zoom,
  snapEnabled,
  waveforms,
  onSeek,
  onSelectLayer,
  onZoomChange,
  onToggleSnap,
  onToggleTrackMuted,
  onToggleTrackHidden,
  onToggleTrackLocked,
  onAddTrack,
  onBeginLayerEdit,
  onSetLayerTiming,
  onAddMediaAt,
  onAddTextAt,
  onSplitPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
}: JustEditTimelineProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const laneWidth = Math.max(600, Math.ceil((project.duration + 4) * zoom));

  const trackLayouts = useMemo(() => {
    return project.tracks.map((track) => {
      const layers = project.layers
        .filter((layer) => layer.trackId === track.id)
        .sort((a, b) => a.start - b.start);
      const rows: JustEditLayer[][] = [];
      for (const layer of layers) {
        let placed = false;
        for (const row of rows) {
          const last = row[row.length - 1];
          if (!last || last.start + last.duration <= layer.start + 0.001) {
            row.push(layer);
            placed = true;
            break;
          }
        }
        if (!placed) rows.push([layer]);
      }
      return { track, layers, rows };
    });
  }, [project.layers, project.tracks]);

  const snapCandidates = useMemo(() => {
    const list = [0, playhead, project.duration];
    for (const layer of project.layers) {
      list.push(layer.start, layer.start + layer.duration);
    }
    return list;
  }, [playhead, project.duration, project.layers]);

  function snapValue(raw: number): number {
    if (!snapEnabled) return Math.max(0, raw);
    const frame = 1 / Math.max(1, project.fps);
    let best = Math.round(raw / frame) * frame;
    let bestDistance = Math.abs(raw - best);
    for (const candidate of snapCandidates) {
      const distance = Math.abs(raw - candidate);
      if (distance < bestDistance && distance <= 0.2) {
        best = candidate;
        bestDistance = distance;
      }
    }
    return Math.max(0, best);
  }

  function timeFromPointer(clientX: number): number {
    const scroller = scrollerRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return Math.max(0, x / zoom);
  }

  function startScrub(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    onSeek(timeFromPointer(event.clientX));
    const move = (moveEvent: PointerEvent) => onSeek(timeFromPointer(moveEvent.clientX));
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  function startClipDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    layer: JustEditLayer,
    mode: "move" | "trim-start" | "trim-end",
  ) {
    event.stopPropagation();
    if (event.button !== 0) return;
    const track = project.tracks.find((item) => item.id === layer.trackId);
    if (track?.locked || layer.locked) {
      onSelectLayer(layer.id);
      return;
    }
    onSelectLayer(layer.id);
    const startX = event.clientX;
    const originalStart = layer.start;
    const originalEnd = layer.start + layer.duration;
    onBeginLayerEdit();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) / zoom;
      if (Math.abs(delta) < 0.002 && !moved) return;
      moved = true;
      if (mode === "move") {
        const nextStart = snapValue(Math.max(0, originalStart + delta));
        onSetLayerTiming(layer.id, nextStart, nextStart + layer.duration);
      } else if (mode === "trim-start") {
        const nextStart = Math.min(snapValue(Math.max(0, originalStart + delta)), originalEnd - 0.1);
        onSetLayerTiming(layer.id, nextStart, originalEnd);
      } else {
        const nextEnd = Math.max(snapValue(originalEnd + delta), originalStart + 0.1);
        onSetLayerTiming(layer.id, originalStart, nextEnd);
      }
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  const tickStep = zoom >= 90 ? 1 : zoom >= 45 ? 2 : 5;
  const totalTicks = Math.ceil((laneWidth / zoom) / tickStep);
  const selectedTrack = project.layers.find((layer) => layer.id === selectedLayerId)?.trackId ?? null;

  function renderTrack(track: JustEditTrack, rows: JustEditLayer[][]) {
    const laneHeight = Math.max(44, rows.length * 34 + 10);
    return (
      <div key={track.id} className="flex border-b border-border/50">
        <div className="flex w-24 shrink-0 flex-col justify-center gap-1 border-r border-border/50 bg-background/60 px-2 py-1 sm:w-32">
          <span className="truncate text-[10px] font-semibold sm:text-xs">{track.name}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleTrackLocked(track.id)}
              aria-pressed={Boolean(track.locked)}
              title="Qulflash"
              className={cn(
                "rounded border px-1 text-[9px] leading-4",
                track.locked ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border text-muted-foreground",
              )}
            >
              🔒
            </button>
            <button
              type="button"
              onClick={() => onToggleTrackHidden(track.id)}
              aria-pressed={Boolean(track.hidden)}
              title="Ko‘rinishi"
              className={cn(
                "rounded border px-1 text-[9px] leading-4",
                track.hidden ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border text-muted-foreground",
              )}
            >
              👁
            </button>
            {track.kind === "audio" && (
              <button
                type="button"
                onClick={() => onToggleTrackMuted(track.id)}
                aria-pressed={Boolean(track.muted)}
                title="Ovoz"
                className={cn(
                  "rounded border px-1 text-[9px] leading-4",
                  track.muted ? "border-[#E0A458] text-[#E0A458]" : "border-border text-muted-foreground",
                )}
              >
                🔇
              </button>
            )}
          </div>
        </div>
        <div
          className="relative flex-1"
          style={{ height: laneHeight, minWidth: laneWidth }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("text/justedit-media") || event.dataTransfer.types.includes("text/justedit-text")) {
              event.preventDefault();
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            const time = snapValue(timeFromPointer(event.clientX));
            const assetId = event.dataTransfer.getData("text/justedit-media");
            if (assetId) {
              onAddMediaAt(assetId, track.id, time);
              return;
            }
            if (event.dataTransfer.getData("text/justedit-text")) {
              onAddTextAt(track.id, time);
            }
          }}
        >
          <div
            className={cn("absolute inset-0", selectedTrack === track.id ? "bg-[#2FB8B0]/[0.04]" : "")}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) {
                onSelectLayer(null);
                onSeek(snapValue(timeFromPointer(event.clientX)));
              }
            }}
          />
          {rows.map((row) =>
            row.map((layer) => {
              const selected = layer.id === selectedLayerId;
              const audioPeaks =
                layer.kind === "audio"
                  ? waveforms.get(layer.mediaId) ?? []
                  : [];
              return (
                <div
                  key={layer.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${layer.name} klipi`}
                  onPointerDown={(event) => startClipDrag(event, layer, "move")}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") onSelectLayer(layer.id);
                  }}
                  className={cn(
                    "absolute flex h-8 cursor-grab select-none items-center overflow-hidden rounded-md border text-[10px] text-foreground/90 shadow-sm",
                    layerColor(layer),
                    selected && "ring-2 ring-[#2FB8B0]",
                    layer.hidden && "opacity-40",
                  )}
                  style={{
                    left: layer.start * zoom,
                    top: 6 + rows.findIndex((row) => row.includes(layer)) * 34,
                    width: Math.max(18, layer.duration * zoom),
                  }}
                  title={`${layer.name} · ${layerKindLabel(layer)} · ${layer.duration.toFixed(2)}s`}
                >
                  <div
                    className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-white/25"
                    onPointerDown={(event) => startClipDrag(event, layer, "trim-start")}
                    aria-hidden="true"
                  />
                  <span className="pointer-events-none relative z-10 truncate px-2">
                    {layerKindLabel(layer)} · {layer.name}
                  </span>
                  {layer.kind === "audio" && audioPeaks.length > 0 && (
                    <WaveformMini peaks={audioPeaks} layer={layer} waveforms={waveforms} />
                  )}
                  <div
                    className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-white/25"
                    onPointerDown={(event) => startClipDrag(event, layer, "trim-end")}
                    aria-hidden="true"
                  />
                </div>
              );
            }),
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-background/45 p-2" aria-label="JustEDIT timeline">
      <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
        <button
          type="button"
          onClick={onSplitPlayhead}
          disabled={!selectedLayerId}
          className="rounded-md border border-border px-2 py-1 text-[10px] transition hover:bg-accent disabled:opacity-40"
        >
          ✂ Bo‘lish
        </button>
        <button
          type="button"
          onClick={onDuplicateSelected}
          disabled={!selectedLayerId}
          className="rounded-md border border-border px-2 py-1 text-[10px] transition hover:bg-accent disabled:opacity-40"
        >
          Nusxa
        </button>
        <button
          type="button"
          onClick={onDeleteSelected}
          disabled={!selectedLayerId}
          className="rounded-md border border-border px-2 py-1 text-[10px] text-destructive transition hover:bg-accent disabled:opacity-40"
        >
          O‘chirish
        </button>
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <button
          type="button"
          onClick={onToggleSnap}
          aria-pressed={snapEnabled}
          className={cn(
            "rounded-md border px-2 py-1 text-[10px] transition",
            snapEnabled ? "border-[#2FB8B0] text-[#2FB8B0]" : "border-border text-muted-foreground",
          )}
        >
          Magnit {snapEnabled ? "yoq" : "o‘chiq"}
        </button>
        <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
          Zoom
          <input
            type="range"
            min={20}
            max={200}
            step={5}
            value={zoom}
            onChange={(event) => onZoomChange(Number(event.currentTarget.value))}
            className="w-20 accent-[#2FB8B0]"
            aria-label="Timeline zoom"
          />
        </label>
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <button type="button" onClick={() => onAddTrack("video")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
          + Video trek
        </button>
        <button type="button" onClick={() => onAddTrack("audio")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
          + Audio trek
        </button>
        <button type="button" onClick={() => onAddTrack("text")} className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-accent">
          + Matn trek
        </button>
      </div>
      <div ref={scrollerRef} className="max-h-72 overflow-auto rounded-xl border border-border bg-[#05060b]/70">
        <div style={{ minWidth: laneWidth + 96 }}>
          <div className="flex border-b border-border/50">
            <div className="w-24 shrink-0 border-r border-border/50 bg-background/60 sm:w-32" />
            <div
              className="relative h-7 flex-1 cursor-pointer select-none"
              style={{ minWidth: laneWidth }}
              onPointerDown={startScrub}
              aria-label="Timeline vaqt chizig‘i"
            >
              {Array.from({ length: totalTicks + 1 }, (_, index) => {
                const seconds = index * tickStep;
                return (
                  <div key={seconds} className="absolute top-0 flex h-full flex-col justify-between" style={{ left: seconds * zoom }}>
                    <span className="pointer-events-none pl-1 font-mono text-[9px] text-muted-foreground">{seconds}s</span>
                    <span className="h-2 w-px bg-border" aria-hidden="true" />
                  </div>
                );
              })}
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-[#2FB8B0]"
                style={{ left: playhead * zoom, boxShadow: "0 0 8px #2FB8B0" }}
              >
                <span className="absolute -left-1 -top-0 size-2 rounded-full bg-[#2FB8B0]" />
              </div>
            </div>
          </div>
          {trackLayouts.map(({ track, rows }) => renderTrack(track, rows))}
          <div className="relative flex">
            <div className="w-24 shrink-0 border-r border-border/50 bg-background/40 px-2 py-1 text-[9px] text-muted-foreground sm:w-32">
              {project.duration.toFixed(1)}s
            </div>
            <div className="relative h-6 flex-1" style={{ minWidth: laneWidth }}>
              <div className="pointer-events-none absolute inset-y-0 w-px bg-[#2FB8B0]" style={{ left: playhead * zoom }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
