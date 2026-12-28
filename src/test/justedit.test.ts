import { describe, expect, it } from "vitest";
import type { JustEditAiPlan, JustEditMediaAsset } from "@/lib/justedit/schema";
import {
  addLayer,
  applyAiPlan,
  applyAnimationPreset,
  computeLayerMatrix,
  createAudioLayer,
  createEmptyProject,
  createTextLayer,
  createVideoLayer,
} from "@/lib/justedit/timeline";
import {
  evaluateEasing,
  evaluateKeyframes,
  importWordsAsCaptions,
  parseProject,
  projectDuration,
  refreshCaptionWords,
  serializeProject,
  splitLayerAt,
  trimLayerTimes,
} from "@/lib/justedit/timeline";
import {
  parseSrt,
  parseSubtitles,
  parseVtt,
  serializeSrt,
  serializeVtt,
} from "@/lib/justedit/subtitles";

function videoAsset(): JustEditMediaAsset {
  return {
    id: "media-video-1",
    name: "clip.mp4",
    kind: "video",
    mimeType: "video/mp4",
    size: 1024,
    duration: 10,
    width: 1920,
    height: 1080,
    createdAt: Date.now(),
    source: "device",
  };
}

function projectWithVideo() {
  const base = createEmptyProject("Test loyiha");
  const asset = videoAsset();
  const withMedia = { ...base, media: [asset] };
  const layer = createVideoLayer(withMedia, asset, { start: 1, duration: 4 });
  const project = addLayer(withMedia, layer);
  return { project, layerId: layer.id, asset };
}

describe("JustEDIT timeline model", () => {
  it("creates a project with default tracks and computes duration", () => {
    const { project } = projectWithVideo();
    expect(project.tracks.map((track) => track.kind)).toEqual(["video", "audio", "text", "captions"]);
    expect(projectDuration(project)).toBeGreaterThanOrEqual(5);
  });

  it("splits a clip while keeping the source window aligned", () => {
    const { project, layerId } = projectWithVideo();
    const result = splitLayerAt(project, layerId, 3);
    expect(result.project.layers).toHaveLength(2);
    const first = result.project.layers[0]!;
    const second = result.project.layers[1]!;
    expect(first.start).toBe(1);
    expect(first.duration).toBeCloseTo(2);
    expect(second.start).toBeCloseTo(3);
    expect(second.duration).toBeCloseTo(2);
    if (first.kind === "video" && second.kind === "video") {
      expect(first.sourceDuration).toBeCloseTo(2);
      expect(second.sourceStart).toBeCloseTo(2);
      expect(second.sourceDuration).toBeCloseTo(2);
    }
    expect(result.createdId).toBe(second.id);
  });

  it("trims a clip from both edges and updates source in/out", () => {
    const { project, layerId } = projectWithVideo();
    const trimmed = trimLayerTimes(project, layerId, 2, 4);
    const layer = trimmed.layers[0]!;
    expect(layer.start).toBe(2);
    expect(layer.duration).toBe(2);
    if (layer.kind === "video") {
      expect(layer.sourceStart).toBe(1);
      expect(layer.sourceDuration).toBe(2);
    }
  });

  it("interpolates keyframes with easing and avoids out-of-range jumps", () => {
    const frames = [
      { id: "a", time: 0, value: 0, easing: "linear" as const },
      { id: "b", time: 1, value: 10, easing: "linear" as const },
    ];
    expect(evaluateKeyframes(frames, 0.5, 0)).toBeCloseTo(5);
    expect(evaluateKeyframes(frames, -1, 0)).toBe(0);
    expect(evaluateKeyframes(frames, 2, 0)).toBe(10);
    expect(evaluateEasing("linear", undefined, 0.25)).toBeCloseTo(0.25);
    expect(evaluateEasing("ease-in-out", undefined, 0)).toBe(0);
    expect(evaluateEasing("ease-in-out", undefined, 1)).toBeCloseTo(1);
    expect(evaluateEasing("ease-in-out", undefined, 0.5)).toBeCloseTo(0.5, 1);
  });

  it("composes parent transforms and multiplies opacity through the chain", () => {
    const base = createEmptyProject("Parent test");
    const parent = createTextLayer(base, { text: "Parent", start: 0, duration: 4 });
    parent.transform = { x: 0.5, y: 0.5, scale: 2, rotation: 0, opacity: 0.5, anchorX: 0.5, anchorY: 0.5 };
    const withParent = addLayer(base, parent);
    const child = createTextLayer(withParent, { text: "Child", start: 0, duration: 4 });
    child.parentId = parent.id;
    child.transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 0.8, anchorX: 0.5, anchorY: 0.5 };
    const withChild = addLayer(withParent, child);
    const result = computeLayerMatrix(withChild, child, 1, 100, 100);
    expect(result.matrix[0]).toBeCloseTo(2);
    expect(result.opacity).toBeCloseTo(0.4);
  });

  it("round-trips projects through the versioned JSON format", () => {
    const { project } = projectWithVideo();
    const raw = serializeProject(project);
    const parsed = parseProject(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.name).toBe(project.name);
    expect(parsed?.layers).toHaveLength(project.layers.length);
    expect(parsed?.layers[0]?.kind).toBe("video");
    expect(parseProject("not json")).toBeNull();
  });

  it("applies AI plans with the same layer operations as manual editing", () => {
    const base = createEmptyProject("AI test");
    const asset = videoAsset();
    const withMedia = { ...base, media: [asset] };
    const plan: JustEditAiPlan = {
      title: "AI montaj",
      summary: "Test reja",
      actions: [
        { type: "setAspect", aspect: "9:16" },
        { type: "addMediaClip", mediaId: asset.id, start: 0, duration: 2 },
        { type: "addText", text: "SALOM", start: 0.5, duration: 1.5, animationIn: "pop" },
        { type: "addCaption", text: "Birinchi qator", start: 1, duration: 1.2 },
        { type: "addEffect", layerName: asset.name, effect: "glow", intensity: 18 },
        { type: "setTransition", layerIndex: 0, kind: "fade", duration: 0.4 },
      ],
    };
    const applied = applyAiPlan(withMedia, plan);
    expect(applied.project.name).toBe("AI montaj");
    expect(applied.project.aspect).toBe("9:16");
    const kinds = applied.project.layers.map((layer) => layer.kind);
    expect(kinds).toContain("video");
    expect(kinds).toContain("text");
    expect(kinds).toContain("captions");
    const video = applied.project.layers.find((layer) => layer.kind === "video");
    if (video && video.kind === "video") {
      expect(video.effects.some((effect) => effect.id === "glow")).toBe(true);
      expect(video.transitionIn?.kind).toBe("fade");
    }
    expect(applied.log.length).toBeGreaterThan(2);
  });

  it("creates keyframes from an animation preset", () => {
    const base = createEmptyProject("Preset test");
    const text = createTextLayer(base, { text: "Pulse", start: 0, duration: 4 });
    const animated = applyAnimationPreset(text, "loop-pulse");
    expect(animated.keyframes.scale?.length).toBe(5);
  });

  it("adds audio layers and keeps their source duration", () => {
    const base = createEmptyProject("Audio test");
    const audio: JustEditMediaAsset = { ...videoAsset(), id: "media-audio-1", name: "song.mp3", kind: "audio", mimeType: "audio/mpeg", width: 0, height: 0, duration: 6 };
    const layer = createAudioLayer(base, audio, { start: 0 });
    expect(layer.kind).toBe("audio");
    expect(layer.duration).toBe(6);
  });
});

describe("JustEDIT subtitles", () => {
  it("groups word timings into caption blocks", () => {
    const words = [
      { text: "Salom", start: 0, end: 0.4 },
      { text: "dunyo", start: 0.5, end: 0.9 },
      { text: "yana", start: 1, end: 1.4 },
    ];
    const captions = importWordsAsCaptions(words, 2);
    expect(captions).toHaveLength(2);
    expect(captions[0]?.text).toBe("Salom dunyo");
    expect(captions[0]?.words).toHaveLength(2);
    expect(captions[1]?.text).toBe("yana");
  });

  it("round-trips SRT and VTT files", () => {
    const captions = importWordsAsCaptions(
      [
        { text: "O‘zbekiston", start: 0.25, end: 1.2 },
        { text: "monmalakasi", start: 1.3, end: 2.4 },
      ],
      2,
    );
    const srt = serializeSrt(captions);
    const parsedSrt = parseSrt(srt);
    expect(parsedSrt).toHaveLength(1);
    expect(parsedSrt[0]?.text).toBe("O‘zbekiston monmalakasi");
    expect(parsedSrt[0]?.start).toBeCloseTo(0.25, 2);
    const vtt = serializeVtt(captions);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    const parsedVtt = parseVtt(vtt);
    expect(parsedVtt).toHaveLength(1);
    expect(parsedVtt[0]?.end).toBeCloseTo(2.4, 2);
    expect(parseSubtitles(vtt)).toHaveLength(1);
  });

  it("reflows edited caption text across the existing time span", () => {
    const caption = {
      id: "c1",
      text: "old",
      start: 1,
      end: 3,
      words: [],
    };
    const refreshed = refreshCaptionWords({ ...caption, text: "yangi matn shu yerda" });
    expect(refreshed.words.map((word) => word.text)).toEqual(["yangi", "matn", "shu", "yerda"]);
    expect(refreshed.words[0]?.start).toBe(1);
    expect(refreshed.words[refreshed.words.length - 1]?.end).toBeCloseTo(3, 5);
  });
});
