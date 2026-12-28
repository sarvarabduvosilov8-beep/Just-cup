import { useEffect, useRef } from "react";
import type { JustEditLayer } from "@/lib/justedit/schema";
import { clamp } from "@/lib/justedit/timeline";

type OverlayTransform = {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
};

type PreviewTransformOverlayProps = {
  layer: JustEditLayer | null;
  width: number;
  height: number;
  onBegin: () => void;
  onTransform: (patch: OverlayTransform) => void;
};

type KonvaStage = {
  add: (layer: unknown) => void;
  destroy: () => void;
};

type KonvaLayer = {
  add: (shape: unknown) => void;
  draw: () => void;
};

type KonvaRect = {
  x: () => number;
  y: () => number;
  scaleX: () => number;
  rotation: () => number;
  on: (event: string, handler: () => void) => void;
};

type KonvaTransformer = { destroy: () => void };

type KonvaApi = {
  Stage: new (config: { container: HTMLDivElement; width: number; height: number }) => KonvaStage;
  Layer: new (config?: Record<string, unknown>) => KonvaLayer;
  Rect: new (config: Record<string, unknown>) => KonvaRect;
  Transformer: new (config: Record<string, unknown>) => KonvaTransformer;
};

function layerBoxSize(
  layer: JustEditLayer,
  width: number,
  height: number,
): { width: number; height: number } {
  if (layer.kind === "video" || layer.kind === "image") {
    return { width: width * 0.84, height: height * 0.84 };
  }
  if (layer.kind === "shape") {
    return {
      width: Math.max(24, layer.width * width),
      height: Math.max(24, layer.height * height),
    };
  }
  if (layer.kind === "text") {
    const lines = layer.text.split("\n").length;
    return {
      width: width * 0.72,
      height: Math.max(height * 0.08, height * 0.035 * layer.style.fontSize * lines),
    };
  }
  if (layer.kind === "captions") {
    return { width: width * 0.8, height: height * 0.14 };
  }
  if (layer.kind === "particles") {
    return { width: width * 0.5, height: height * 0.45 };
  }
  return { width: width * 0.6, height: height * 0.18 };
}

/** Konva based direct-manipulation overlay: drag to move, pull handles to scale and rotate. */
export function PreviewTransformOverlay({
  layer,
  width,
  height,
  onBegin,
  onTransform,
}: PreviewTransformOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onBeginRef = useRef(onBegin);
  onBeginRef.current = onBegin;
  const onTransformRef = useRef(onTransform);
  onTransformRef.current = onTransform;
  const transform = layer?.transform;
  const anchorX = transform?.anchorX;
  const anchorY = transform?.anchorY;
  const posX = transform?.x;
  const posY = transform?.y;
  const scale = transform?.scale;
  const rotation = transform?.rotation;
  const shapeWidth = layer && layer.kind === "shape" ? layer.width : 0;
  const shapeHeight = layer && layer.kind === "shape" ? layer.height : 0;
  const textValue = layer && layer.kind === "text" ? layer.text : "";
  const textFontSize = layer && layer.kind === "text" ? layer.style.fontSize : 0;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !layer || layer.kind === "audio" || width <= 0 || height <= 0) return;
    let destroyed = false;
    let stage: KonvaStage | null = null;
    let transformer: KonvaTransformer | null = null;

    void (async () => {
      try {
        const imported: unknown = await import("konva");
        const mod = (imported as { default?: unknown }).default ?? imported;
        const Konva = mod as KonvaApi;
        if (destroyed) return;
        stage = new Konva.Stage({ container, width, height });
        const nodeLayer = new Konva.Layer({ listening: true });
        stage.add(nodeLayer);
        const box = layerBoxSize(layer, width, height);
        const rect = new Konva.Rect({
          x: layer.transform.x * width,
          y: layer.transform.y * height,
          width: box.width,
          height: box.height,
          offsetX: layer.transform.anchorX * box.width,
          offsetY: layer.transform.anchorY * box.height,
          scaleX: layer.transform.scale,
          scaleY: layer.transform.scale,
          rotation: layer.transform.rotation,
          fill: "rgba(47,184,176,0.08)",
          stroke: "#2FB8B0",
          strokeWidth: 1.5,
          dash: [6, 4],
          draggable: true,
        });
        nodeLayer.add(rect);
        transformer = new Konva.Transformer({
          nodes: [rect],
          rotateEnabled: true,
          keepRatio: true,
          anchorSize: 9,
          borderStroke: "#2FB8B0",
          anchorStroke: "#2FB8B0",
          anchorFill: "#03040a",
          ignoreStroke: true,
          boundBoxFunc: (oldBox: { width: number; height: number }, nextBox: { width: number; height: number }) =>
            nextBox.width < 18 || nextBox.height < 18 ? oldBox : nextBox,
        });
        nodeLayer.add(transformer);
        rect.on("dragstart", () => onBeginRef.current());
        rect.on("dragend", () => {
          onTransformRef.current({
            x: clamp(rect.x() / width, 0, 1),
            y: clamp(rect.y() / height, 0, 1),
          });
        });
        rect.on("transformstart", () => onBeginRef.current());
        rect.on("transformend", () => {
          onTransformRef.current({
            x: clamp(rect.x() / width, 0, 1),
            y: clamp(rect.y() / height, 0, 1),
            scale: Math.max(0.05, rect.scaleX()),
            rotation: rect.rotation(),
          });
        });
        nodeLayer.draw();
      } catch {
        // Without WebGL/canvas the overlay is simply skipped; the preview keeps working.
      }
    })();

    return () => {
      destroyed = true;
      transformer?.destroy();
      stage?.destroy();
      container.innerHTML = "";
    };
  }, [
    layer,
    layer?.id,
    layer?.kind,
    shapeWidth,
    shapeHeight,
    textValue,
    textFontSize,
    width,
    height,
    anchorX,
    anchorY,
    posX,
    posY,
    scale,
    rotation,
  ]);

  if (!layer || layer.kind === "audio") {
    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-10" />;
  }
  return <div ref={containerRef} className="absolute inset-0 z-10" aria-hidden="true" />;
}
