import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { Player } from "@remotion/player";

type TemplatePreviewProps = {
  label: string;
  accent?: string;
};

function TemplateScene({ label, accent = "#2FB8B0" }: TemplatePreviewProps) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 11, stiffness: 140 } });
  const opacity = interpolate(
    frame,
    [0, 6, durationInFrames - 8, durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const slide = interpolate(pop, [0, 1], [26, 0]);
  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(circle at 30% 15%, rgba(47,184,176,0.25), transparent 55%), linear-gradient(165deg, #0b0e17, #03040a)",
        alignItems: "center",
        justifyContent: "center",
        color: "#EEE8D8",
        fontFamily: '"Bebas Neue", Impact, sans-serif',
      }}
    >
      <div
        style={{
          fontSize: height * 0.15,
          letterSpacing: 2,
          opacity,
          transform: `translateY(${slide}px) scale(${interpolate(pop, [0, 1], [0.7, 1])})`,
          textShadow: `0 0 18px ${accent}88`,
          padding: "0 12px",
          textAlign: "center",
          lineHeight: 1,
        }}
      >
        {label}
      </div>
      <div
        style={{
          position: "absolute",
          bottom: height * 0.12,
          width: width * 0.52 * pop,
          height: 5,
          background: accent,
          borderRadius: 99,
          boxShadow: `0 0 16px ${accent}`,
        }}
      />
    </AbsoluteFill>
  );
}

/** Remotion Player preview of the template animation (same timing language as the timeline). */
export function TemplatePreview({ label, accent = "#2FB8B0" }: TemplatePreviewProps) {
  return (
    <Player
      component={TemplateScene}
      inputProps={{ label, accent }}
      durationInFrames={75}
      fps={30}
      compositionWidth={270}
      compositionHeight={480}
      style={{ width: "100%", aspectRatio: "9 / 16", borderRadius: 12, overflow: "hidden" }}
      autoPlay
      loop
      controls={false}
    />
  );
}
