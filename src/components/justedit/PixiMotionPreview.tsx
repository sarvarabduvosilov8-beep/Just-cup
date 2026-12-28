import { useEffect, useRef } from "react";

type PixiGraphics = {
  circle: (x: number, y: number, radius: number) => PixiGraphics;
  fill: (color: number) => PixiGraphics;
  x: number;
  y: number;
  alpha: number;
};

type PixiApp = {
  init: (options: Record<string, unknown>) => Promise<void>;
  canvas: HTMLCanvasElement;
  stage: { addChild: (child: unknown) => void };
  ticker: { add: (fn: (ticker: { deltaTime: number }) => void) => void };
  destroy: (removeView?: boolean) => void;
};

type PixiApi = {
  Application: new () => PixiApp;
  Graphics: new () => PixiGraphics;
};

type PixiMotionPreviewProps = {
  color?: string;
  count?: number;
  label?: string;
};

function tintToNumber(hex: string): number {
  const value = Number.parseInt(hex.replace("#", "").slice(0, 6), 16);
  return Number.isFinite(value) ? value : 0x2fb8b0;
}

/** PixiJS (WebGL) particle preview for the Motion Studio. */
export function PixiMotionPreview({
  color = "#2FB8B0",
  count = 26,
  label = "WebGL zarrachalar preview",
}: PixiMotionPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let destroyed = false;
    let app: PixiApp | null = null;
    void (async () => {
      try {
        const imported: unknown = await import("pixi.js");
        const mod = imported as Partial<PixiApi>;
        if (!mod.Application || !mod.Graphics) return;
        const active = new mod.Application();
        if (destroyed) return;
        await active.init({
          width: 240,
          height: 120,
          backgroundAlpha: 0,
          antialias: true,
          resolution: Math.min(2, window.devicePixelRatio || 1),
        });
        if (destroyed) {
          active.destroy(true);
          return;
        }
        app = active;
        active.canvas.style.width = "100%";
        active.canvas.style.height = "100%";
        active.canvas.style.display = "block";
        container.appendChild(active.canvas);
        const tint = tintToNumber(color);
        const particles: { graphic: PixiGraphics; vx: number; vy: number }[] = [];
        for (let index = 0; index < Math.min(80, Math.max(6, count)); index++) {
          const graphic = new mod.Graphics();
          graphic.circle(0, 0, 1.5 + (index % 4)).fill(tint);
          graphic.x = Math.random() * 240;
          graphic.y = Math.random() * 120;
          graphic.alpha = 0.35 + Math.random() * 0.5;
          active.stage.addChild(graphic);
          particles.push({
            graphic,
            vx: (Math.random() - 0.5) * 0.9,
            vy: (Math.random() - 0.5) * 0.7,
          });
        }
        active.ticker.add((ticker) => {
          for (const particle of particles) {
            particle.graphic.x += particle.vx * ticker.deltaTime;
            particle.graphic.y += particle.vy * ticker.deltaTime;
            if (particle.graphic.x < 0 || particle.graphic.x > 240) particle.vx *= -1;
            if (particle.graphic.y < 0 || particle.graphic.y > 120) particle.vy *= -1;
          }
        });
      } catch {
        // If WebGL/Pixi is unavailable the preview simply stays empty.
      }
    })();
    return () => {
      destroyed = true;
      app?.destroy(true);
      app = null;
      container.innerHTML = "";
    };
  }, [color, count]);

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold text-[#2FB8B0]">{label}</span>
      <div
        ref={containerRef}
        className="h-[110px] w-full overflow-hidden rounded-lg border border-border bg-[radial-gradient(circle_at_30%_20%,rgba(47,184,176,0.16),transparent_60%),#05070c]"
      />
    </div>
  );
}
