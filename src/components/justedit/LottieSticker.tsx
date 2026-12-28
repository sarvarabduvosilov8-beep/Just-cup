import { useEffect, useRef } from "react";

type LottieStickerProps = {
  color?: string;
  label?: string;
};

type LottieInstance = { destroy: () => void };
type LottieApi = {
  loadAnimation: (config: Record<string, unknown>) => LottieInstance;
};

function buildLottieAnimation(color: string): Record<string, unknown> {
  const hex = color.replace("#", "");
  const r = parseInt(hex.slice(0, 2) || "2f", 16) / 255;
  const g = parseInt(hex.slice(2, 4) || "b8", 16) / 255;
  const b = parseInt(hex.slice(4, 6) || "b0", 16) / 255;
  return {
    v: "5.7.4",
    fr: 30,
    ip: 0,
    op: 60,
    w: 120,
    h: 120,
    nm: "JustEDIT sticker",
    ddd: 0,
    assets: [],
    layers: [
      {
        ddd: 0,
        ind: 1,
        ty: 4,
        nm: "pulse",
        sr: 1,
        ks: {
          o: { a: 0, k: 100 },
          r: {
            a: 1,
            k: [
              { t: 0, s: [0], i: { x: [0.4], y: [1] }, o: { x: [0.6], y: [0] } },
              { t: 60, s: [360] },
            ],
          },
          p: { a: 0, k: [60, 60, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: {
            a: 1,
            k: [
              {
                t: 0,
                s: [55, 55, 100],
                i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] },
                o: { x: [0.6, 0.6, 0.6], y: [0, 0, 0] },
              },
              {
                t: 30,
                s: [115, 115, 100],
                i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] },
                o: { x: [0.6, 0.6, 0.6], y: [0, 0, 0] },
              },
              { t: 60, s: [55, 55, 100] },
            ],
          },
        },
        ao: 0,
        shapes: [
          {
            ty: "gr",
            it: [
              { ty: "el", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [82, 82] } },
              { ty: "st", c: { a: 0, k: [r, g, b, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 7 }, lc: 2, lj: 2 },
              {
                ty: "tr",
                p: { a: 0, k: [0, 0] },
                a: { a: 0, k: [0, 0] },
                s: { a: 0, k: [100, 100] },
                r: { a: 0, k: 0 },
                o: { a: 0, k: 100 },
              },
            ],
          },
        ],
        ip: 0,
        op: 60,
        st: 0,
        bm: 0,
      },
    ],
  };
}

/** Real Lottie animated sticker drawn by lottie-web (SVG renderer). */
export function LottieSticker({ color = "#2FB8B0", label }: LottieStickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let destroyed = false;
    let instance: LottieInstance | null = null;
    void (async () => {
      try {
        const imported: unknown = await import("lottie-web");
        const mod = imported as { default?: LottieApi } & LottieApi;
        const lottie = mod.default ?? mod;
        if (destroyed || typeof lottie.loadAnimation !== "function") return;
        instance = lottie.loadAnimation({
          container,
          renderer: "svg",
          loop: true,
          autoplay: true,
          animationData: buildLottieAnimation(color),
        });
      } catch {
        // If lottie-web fails to load the sticker picker stays usable.
      }
    })();
    return () => {
      destroyed = true;
      instance?.destroy();
      container.innerHTML = "";
    };
  }, [color]);

  return (
    <div className="flex flex-col items-center gap-0.5">
      <div ref={containerRef} className="h-10 w-10" aria-hidden="true" />
      {label && <span className="text-[9px] text-muted-foreground">{label}</span>}
    </div>
  );
}
