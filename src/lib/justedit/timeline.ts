import {
  DEFAULT_COLOR_GRADE,
  DEFAULT_MASK,
  DEFAULT_TEXT_STYLE,
  DEFAULT_TRANSFORM,
  JUSTEDIT_DEFAULT_DURATION,
  JUSTEDIT_FPS_OPTIONS,
  JUSTEDIT_MAX_CAPTIONS,
  JUSTEDIT_MAX_DURATION,
  JUSTEDIT_MAX_PROJECT_LAYERS,
  JUSTEDIT_PROJECT_VERSION,
  getCaptionTemplate,
  type JustEditAiPlan,
  type JustEditAnimProp,
  type JustEditAudioLayer,
  type JustEditBaseLayer,
  type JustEditCaption,
  type JustEditCaptionLayer,
  type JustEditEffect,
  type JustEditEasing,
  type JustEditKeyframe,
  type JustEditKeyframeTrack,
  type JustEditLayer,
  type JustEditMediaAsset,
  type JustEditParticleLayer,
  type JustEditProject,
  type JustEditShapeLayer,
  type JustEditTextAnimation,
  type JustEditTextLayer,
  type JustEditTextLoop,
  type JustEditTrack,
  type JustEditTrackKind,
  type JustEditTransform,
  type JustEditVideoLayer,
} from "./schema";

export type Mat = [number, number, number, number, number, number];

export const IDENTITY_MATRIX: Mat = [1, 0, 0, 1, 0, 0];

export function makeId(prefix = "id"): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Deterministic 0..1 value from an integer seed (used for particles, glitch and scatter). */
export function seededUnit(seed: number): number {
  let value = (Math.imul(seed | 0, 0x9e3779b1) + 0x85ebca6b) | 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x2c1b3c6d);
  value ^= value >>> 12;
  value = Math.imul(value, 0x297a2d39);
  value ^= value >>> 15;
  return ((value >>> 0) % 100000) / 100000;
}

export function roundToFrame(time: number, fps: number): number {
  if (!Number.isFinite(time) || fps <= 0) return 0;
  return Math.round(time * fps) / fps;
}

export function snapTime(time: number, fps: number, enabled: boolean): number {
  return enabled ? roundToFrame(time, fps) : time;
}

// ── Keyframes and easing ────────────────────────────────────────────────────

function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const sample = (t: number, a1: number, a2: number) =>
    3 * (1 - t) ** 2 * t * a1 + 3 * (1 - t) * t ** 2 * a2 + t ** 3;
  return (t: number) => {
    const x = clamp(t, 0, 1);
    let low = 0;
    let high = 1;
    let middle = x;
    for (let step = 0; step < 18; step++) {
      middle = (low + high) / 2;
      const estimate = sample(middle, x1, x2);
      if (estimate < x) low = middle;
      else high = middle;
    }
    return sample(middle, y1, y2);
  };
}

export function evaluateEasing(
  easing: JustEditEasing,
  bezier: [number, number, number, number] | undefined,
  progress: number,
): number {
  const t = clamp(progress, 0, 1);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (easing === "linear") return t;
  if (easing === "ease-in") return cubicBezier(0.42, 0, 1, 1)(t);
  if (easing === "ease-out") return cubicBezier(0, 0, 0.58, 1)(t);
  if (easing === "ease-in-out") return cubicBezier(0.42, 0, 0.58, 1)(t);
  const b = bezier ?? [0.25, 0.1, 0.25, 1];
  return cubicBezier(b[0], b[1], b[2], b[3])(t);
}

export function sortKeyframes(frames: JustEditKeyframe[]): JustEditKeyframe[] {
  return [...frames].sort((a, b) => a.time - b.time);
}

export function evaluateKeyframes(
  frames: JustEditKeyframe[] | undefined,
  time: number,
  fallback: number,
): number {
  if (!frames || frames.length === 0) return fallback;
  const sorted = sortKeyframes(frames);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  if (time <= first.time) return first.value;
  if (time >= last.time) return last.value;
  for (let index = 0; index < sorted.length - 1; index++) {
    const from = sorted[index]!;
    const to = sorted[index + 1]!;
    if (time >= from.time && time <= to.time) {
      const span = Math.max(1e-6, to.time - from.time);
      const progress = (time - from.time) / span;
      const eased = evaluateEasing(to.easing, to.bezier, progress);
      return from.value + (to.value - from.value) * eased;
    }
  }
  return last.value;
}

export function resolveTransformAt(
  transform: JustEditTransform,
  track: JustEditKeyframeTrack,
  localTime: number,
): JustEditTransform {
  return {
    x: evaluateKeyframes(track.x, localTime, transform.x),
    y: evaluateKeyframes(track.y, localTime, transform.y),
    scale: evaluateKeyframes(track.scale, localTime, transform.scale),
    rotation: evaluateKeyframes(track.rotation, localTime, transform.rotation),
    opacity: evaluateKeyframes(track.opacity, localTime, transform.opacity),
    anchorX: evaluateKeyframes(track.anchorX, localTime, transform.anchorX),
    anchorY: evaluateKeyframes(track.anchorY, localTime, transform.anchorY),
  };
}

export function setKeyframe(
  track: JustEditKeyframeTrack,
  prop: JustEditAnimProp,
  keyframe: JustEditKeyframe,
): JustEditKeyframeTrack {
  const existing = (track[prop] ?? []).filter((item) => item.id !== keyframe.id);
  const next = sortKeyframes([...existing, keyframe]);
  return { ...track, [prop]: next };
}

export function removeKeyframe(
  track: JustEditKeyframeTrack,
  prop: JustEditAnimProp,
  keyframeId: string,
): JustEditKeyframeTrack {
  const existing = (track[prop] ?? []).filter((item) => item.id !== keyframeId);
  return { ...track, [prop]: existing.length > 0 ? existing : undefined };
}

// ── 2D matrix helpers ───────────────────────────────────────────────────────

export function multiplyMatrices(parent: Mat, child: Mat): Mat {
  return [
    parent[0] * child[0] + parent[2] * child[1],
    parent[1] * child[0] + parent[3] * child[1],
    parent[0] * child[2] + parent[2] * child[3],
    parent[1] * child[2] + parent[3] * child[3],
    parent[0] * child[4] + parent[2] * child[5] + parent[4],
    parent[1] * child[4] + parent[3] * child[5] + parent[5],
  ];
}

export function localTransformMatrix(
  transform: JustEditTransform,
  width: number,
  height: number,
): Mat {
  const px = transform.x * width;
  const py = transform.y * height;
  const ax = transform.anchorX * width;
  const ay = transform.anchorY * height;
  const radians = (transform.rotation * Math.PI) / 180;
  const cos = Math.cos(radians) * transform.scale;
  const sin = Math.sin(radians) * transform.scale;
  const rotationScale: Mat = [cos, sin, -sin, cos, 0, 0];
  const toOrigin: Mat = [1, 0, 0, 1, -ax, -ay];
  const toPosition: Mat = [1, 0, 0, 1, px, py];
  return multiplyMatrices(toPosition, multiplyMatrices(rotationScale, toOrigin));
}

export function computeLayerMatrix(
  project: JustEditProject,
  layer: JustEditLayer,
  localTime: number,
  width: number,
  height: number,
): { matrix: Mat; opacity: number } {
  const chain: JustEditLayer[] = [];
  let current: JustEditLayer | undefined = layer;
  let guard = 0;
  while (current && guard < 12) {
    chain.unshift(current);
    guard += 1;
    if (!current.parentId) break;
    current = project.layers.find((item) => item.id === current!.parentId);
  }
  let matrix: Mat = IDENTITY_MATRIX;
  let opacity = 1;
  for (const item of chain) {
    const parent = item.parentId
      ? project.layers.find((candidate) => candidate.id === item.parentId)
      : undefined;
    const itemLocalTime = clamp(
      localTime + (layer.start - item.start) + (parent ? 0 : 0),
      0,
      Math.max(0.001, item.duration),
    );
    const resolved = resolveTransformAt(item.transform, item.keyframes, itemLocalTime);
    matrix = multiplyMatrices(matrix, localTransformMatrix(resolved, width, height));
    opacity *= resolved.opacity;
  }
  return { matrix, opacity: clamp(opacity, 0, 1) };
}

// ── Project factories ───────────────────────────────────────────────────────

export function createTrack(kind: JustEditTrackKind, name?: string): JustEditTrack {
  const labels: Record<JustEditTrackKind, string> = {
    video: "Video",
    audio: "Audio",
    text: "Matn",
    captions: "Subtitr",
  };
  return {
    id: makeId("track"),
    kind,
    name: name ?? labels[kind],
  };
}

export function createEmptyProject(name = "JustEDIT loyihasi"): JustEditProject {
  const now = Date.now();
  return {
    version: JUSTEDIT_PROJECT_VERSION,
    id: makeId("project"),
    name,
    createdAt: now,
    updatedAt: now,
    aspect: "9:16",
    fps: JUSTEDIT_FPS_OPTIONS[1],
    duration: JUSTEDIT_DEFAULT_DURATION,
    media: [],
    tracks: [
      createTrack("video", "Video 1"),
      createTrack("audio", "Audio 1"),
      createTrack("text", "Matn 1"),
      createTrack("captions", "Subtitr"),
    ],
    layers: [],
  };
}

function baseLayerDefaults(partial: Partial<JustEditBaseLayer> & Pick<JustEditBaseLayer, "id" | "name" | "trackId" | "start" | "duration">): JustEditBaseLayer {
  return {
    id: partial.id,
    name: partial.name,
    trackId: partial.trackId,
    start: partial.start,
    duration: partial.duration,
    locked: partial.locked ?? false,
    hidden: partial.hidden ?? false,
    parentId: partial.parentId ?? null,
    blendMode: partial.blendMode ?? "source-over",
    transform: partial.transform ?? { ...DEFAULT_TRANSFORM },
    keyframes: partial.keyframes ?? {},
    effects: partial.effects ?? [],
    color: partial.color ?? { ...DEFAULT_COLOR_GRADE },
    mask: partial.mask ?? { ...DEFAULT_MASK },
    motionBlur: partial.motionBlur ?? false,
  };
}

export function createVideoLayer(
  project: JustEditProject,
  asset: JustEditMediaAsset,
  options: { start?: number; duration?: number; trackId?: string; name?: string } = {},
): JustEditVideoLayer {
  const track = project.tracks.find((item) => item.id === options.trackId) ??
    project.tracks.find((item) => item.kind === "video") ??
    createTrack("video");
  const duration = Math.max(
    0.1,
    options.duration ?? (asset.kind === "image" ? 4 : Math.max(0.2, asset.duration || 4)),
  );
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: options.name ?? asset.name,
      trackId: track.id,
      start: Math.max(0, options.start ?? 0),
      duration,
    }),
    kind: asset.kind === "image" ? "image" : "video",
    mediaId: asset.id,
    sourceStart: 0,
    sourceDuration: asset.kind === "image" ? duration : Math.max(0.1, asset.duration || duration),
    speed: 1,
    reversed: false,
    freeze: false,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    volume: 1,
    transitionIn: null,
  };
}

export function createAudioLayer(
  project: JustEditProject,
  asset: JustEditMediaAsset,
  options: { start?: number; duration?: number; trackId?: string; name?: string } = {},
): JustEditAudioLayer {
  const track = project.tracks.find((item) => item.id === options.trackId) ??
    project.tracks.find((item) => item.kind === "audio") ??
    createTrack("audio");
  const duration = Math.max(0.1, options.duration ?? Math.max(0.2, asset.duration || 4));
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: options.name ?? asset.name,
      trackId: track.id,
      start: Math.max(0, options.start ?? 0),
      duration,
    }),
    kind: "audio",
    mediaId: asset.id,
    sourceStart: 0,
    sourceDuration: Math.max(0.1, asset.duration || duration),
    speed: 1,
    reversed: false,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    automation: [],
  };
}

export function createTextLayer(
  project: JustEditProject,
  options: {
    text?: string;
    start?: number;
    duration?: number;
    trackId?: string;
    x?: number;
    y?: number;
    fontSize?: number;
    color?: string;
    animationIn?: JustEditTextAnimation;
    animationLoop?: JustEditTextLoop;
    name?: string;
  } = {},
): JustEditTextLayer {
  const track = project.tracks.find((item) => item.id === options.trackId) ??
    project.tracks.find((item) => item.kind === "text") ??
    createTrack("text");
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: options.name ?? "Matn",
      trackId: track.id,
      start: Math.max(0, options.start ?? 0),
      duration: Math.max(0.2, options.duration ?? 3),
      transform: {
        ...DEFAULT_TRANSFORM,
        x: options.x ?? 0.5,
        y: options.y ?? 0.5,
      },
    }),
    kind: "text",
    text: options.text ?? "Yangi matn",
    style: {
      ...DEFAULT_TEXT_STYLE,
      fontSize: options.fontSize ?? DEFAULT_TEXT_STYLE.fontSize,
      color: options.color ?? DEFAULT_TEXT_STYLE.color,
    },
    animationIn: options.animationIn ?? "fade",
    animationOut: "fade",
    animationLoop: options.animationLoop ?? "none",
  };
}

export function createCaptionLayer(
  project: JustEditProject,
  captions: JustEditCaption[] = [],
  styleId = "clean",
): JustEditCaptionLayer {
  const track = project.tracks.find((item) => item.kind === "captions") ?? createTrack("captions");
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: "Subtitr",
      trackId: track.id,
      start: 0,
      duration: Math.max(1, project.duration),
    }),
    kind: "captions",
    captions,
    style: getCaptionTemplate(styleId),
  };
}

export function createShapeLayer(
  project: JustEditProject,
  options: {
    shape?: JustEditShapeLayer["shape"];
    width?: number;
    height?: number;
    fill?: string;
    start?: number;
    duration?: number;
  } = {},
): JustEditShapeLayer {
  const track = project.tracks.find((item) => item.kind === "text") ?? createTrack("text");
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: options.shape === "ellipse" ? "Doira" : "Shakl",
      trackId: track.id,
      start: options.start ?? 0,
      duration: options.duration ?? 3,
    }),
    kind: "shape",
    shape: options.shape ?? "rect",
    width: options.width ?? 0.42,
    height: options.height ?? 0.18,
    fill: options.fill ?? "#2FB8B0",
    stroke: "#EEE8D8",
    strokeWidth: 0,
    radius: 0.04,
    points: [],
  };
}

export function createParticleLayer(
  project: JustEditProject,
  options: { start?: number; duration?: number; color?: string } = {},
): JustEditParticleLayer {
  const track = project.tracks.find((item) => item.kind === "text") ?? createTrack("text");
  return {
    ...baseLayerDefaults({
      id: makeId("layer"),
      name: "Zarrachalar",
      trackId: track.id,
      start: options.start ?? 0,
      duration: options.duration ?? 4,
    }),
    kind: "particles",
    count: 70,
    particleColor: options.color ?? "#EEE8D8",
    size: 0.012,
    speed: 0.35,
    spread: 0.5,
    seed: Math.floor(Math.random() * 100000),
  };
}

// ── Project mutations (immutable) ───────────────────────────────────────────

export function projectDuration(project: JustEditProject): number {
  let max = 0;
  for (const layer of project.layers) {
    max = Math.max(max, layer.start + layer.duration);
  }
  return clamp(Math.max(project.duration, max), 0.5, JUSTEDIT_MAX_DURATION);
}

function touch(project: JustEditProject): JustEditProject {
  return { ...project, updatedAt: Date.now() };
}

export function normalizeProject(project: JustEditProject): JustEditProject {
  const tracks = [...project.tracks];
  const layers = project.layers.slice(0, JUSTEDIT_MAX_PROJECT_LAYERS).map((layer) => {
    let validTrack = tracks.find((track) => track.id === layer.trackId);
    if (!validTrack) {
      const kind: JustEditTrackKind = layer.kind === "audio" ? "audio" : layer.kind === "captions" ? "captions" : "video";
      validTrack = createTrack(kind);
      tracks.push(validTrack);
    }
    return { ...layer, trackId: validTrack.id };
  });
  return touch({
    ...project,
    tracks,
    layers,
    duration: projectDuration({ ...project, tracks, layers }),
  });
}

export function ensureTrack(project: JustEditProject, kind: JustEditTrackKind): { project: JustEditProject; trackId: string } {
  const existing = project.tracks.find((track) => track.kind === kind);
  if (existing) return { project, trackId: existing.id };
  const track = createTrack(kind, `${kind} 1`);
  return { project: { ...project, tracks: [...project.tracks, track] }, trackId: track.id };
}

export function addTrack(project: JustEditProject, kind: JustEditTrackKind, name?: string): JustEditProject {
  return touch({ ...project, tracks: [...project.tracks, createTrack(kind, name)] });
}

export function addLayer(project: JustEditProject, layer: JustEditLayer): JustEditProject {
  return normalizeProject({ ...project, layers: [...project.layers, layer] });
}

export function updateLayer(
  project: JustEditProject,
  layerId: string,
  updater: (layer: JustEditLayer) => JustEditLayer,
): JustEditProject {
  return touch({
    ...project,
    layers: project.layers.map((layer) => (layer.id === layerId ? updater(layer) : layer)),
  });
}

export function patchLayer(
  project: JustEditProject,
  layerId: string,
  patch: Partial<JustEditLayer>,
): JustEditProject {
  return updateLayer(project, layerId, (layer) => ({ ...layer, ...patch }) as JustEditLayer);
}

export function removeLayer(project: JustEditProject, layerId: string): JustEditProject {
  return normalizeProject({
    ...project,
    layers: project.layers
      .filter((layer) => layer.id !== layerId)
      .map((layer) => (layer.parentId === layerId ? { ...layer, parentId: null } : layer)),
  });
}

export function duplicateLayer(project: JustEditProject, layerId: string): { project: JustEditProject; layer: JustEditLayer | null } {
  const source = project.layers.find((layer) => layer.id === layerId);
  if (!source) return { project, layer: null };
  const clone: JustEditLayer = {
    ...source,
    id: makeId("layer"),
    name: `${source.name} nusxa`,
    start: source.start + Math.min(source.duration, 0.5),
    keyframes: JSON.parse(JSON.stringify(source.keyframes)) as JustEditKeyframeTrack,
    effects: source.effects.map((effect) => ({ ...effect })),
    transform: { ...source.transform },
    mask: { ...source.mask },
    color: { ...source.color },
  };
  return { project: addLayer(project, clone), layer: clone };
}

export function trimLayerTimes(
  project: JustEditProject,
  layerId: string,
  nextStart: number,
  nextEnd: number,
): JustEditProject {
  const layer = project.layers.find((item) => item.id === layerId);
  if (!layer) return project;
  const start = Math.max(0, Math.min(nextStart, nextEnd - 0.05));
  const end = Math.max(start + 0.05, nextEnd);
  const deltaStart = start - layer.start;
  const removedEnd = layer.start + layer.duration - end;
  let sourceStartDelta = 0;
  let sourceDurationDelta = -removedEnd;
  if (layer.kind === "video" || layer.kind === "image" || layer.kind === "audio") {
    const speed = Math.max(0.05, layer.speed || 1);
    const reversed = layer.kind === "audio" ? layer.reversed : layer.reversed;
    if (reversed) {
      sourceDurationDelta -= deltaStart * speed;
    } else {
      sourceStartDelta = deltaStart * speed;
      sourceDurationDelta -= deltaStart * speed;
    }
  }
  return updateLayer(project, layerId, (current) => {
    const next = {
      ...current,
      start,
      duration: end - start,
    } as JustEditLayer;
    if (next.kind === "video" || next.kind === "image" || next.kind === "audio") {
      const speed = Math.max(0.05, next.speed || 1);
      const sourceDuration = Math.max(
        0.05,
        Math.min(next.sourceDuration + sourceDurationDelta, next.duration * speed),
      );
      return {
        ...next,
        sourceStart: Math.max(0, next.sourceStart + sourceStartDelta),
        sourceDuration,
      } as JustEditLayer;
    }
    return next;
  });
}

export function splitLayerAt(
  project: JustEditProject,
  layerId: string,
  time: number,
): { project: JustEditProject; createdId: string | null } {
  const layer = project.layers.find((item) => item.id === layerId);
  if (!layer) return { project, createdId: null };
  const local = time - layer.start;
  if (local <= 0.06 || local >= layer.duration - 0.06) {
    return { project, createdId: null };
  }
  const firstDuration = local;
  const secondDuration = layer.duration - local;
  let firstLayer: JustEditLayer = { ...layer, duration: firstDuration };
  let secondLayer: JustEditLayer = {
    ...layer,
    id: makeId("layer"),
    start: layer.start + local,
    duration: secondDuration,
  };
  if (layer.kind === "video" || layer.kind === "image" || layer.kind === "audio") {
    const speed = Math.max(0.05, layer.speed || 1);
    const consumed = local * speed;
    if (layer.reversed) {
      const secondSourceDuration = Math.max(
        0.05,
        Math.min(layer.sourceDuration - consumed, secondDuration * speed),
      );
      firstLayer = {
        ...(firstLayer as JustEditVideoLayer | JustEditAudioLayer),
        sourceStart: layer.sourceStart + layer.sourceDuration - consumed,
        sourceDuration: consumed,
      } as JustEditLayer;
      secondLayer = {
        ...(secondLayer as JustEditVideoLayer | JustEditAudioLayer),
        sourceStart: layer.sourceStart,
        sourceDuration: secondSourceDuration,
      } as JustEditLayer;
    } else {
      firstLayer = {
        ...(firstLayer as JustEditVideoLayer | JustEditAudioLayer),
        sourceDuration: Math.max(0.05, Math.min(consumed, firstDuration * speed)),
      } as JustEditLayer;
      secondLayer = {
        ...(secondLayer as JustEditVideoLayer | JustEditAudioLayer),
        sourceStart: layer.sourceStart + consumed,
        sourceDuration: Math.max(
          0.05,
          Math.min(layer.sourceDuration - consumed, secondDuration * speed),
        ),
      } as JustEditLayer;
    }
  }
  const nextLayers = project.layers.flatMap((item) =>
    item.id === layerId ? [firstLayer, secondLayer] : [item],
  );
  return {
    project: touch({ ...project, layers: nextLayers }),
    createdId: secondLayer.id,
  };
}

export function duplicateMediaAsset(project: JustEditProject, asset: JustEditMediaAsset): JustEditProject {
  if (project.media.some((item) => item.id === asset.id)) return project;
  return touch({ ...project, media: [...project.media, asset] });
}

export function activeLayersAt(project: JustEditProject, time: number): JustEditLayer[] {
  return project.layers.filter(
    (layer) => !layer.hidden && time >= layer.start && time < layer.start + layer.duration,
  );
}

export function layerIsActive(layer: JustEditLayer, time: number): boolean {
  return time >= layer.start && time < layer.start + layer.duration;
}

// ── Text animation helpers ──────────────────────────────────────────────────

export function textAnimationProgress(layer: JustEditTextLayer, localTime: number): {
  inProgress: number;
  outProgress: number;
  loopPhase: number;
  visibleChars: number;
} {
  const inDuration = Math.min(0.6, Math.max(0.15, layer.duration * 0.25));
  const outDuration = Math.min(0.45, Math.max(0.12, layer.duration * 0.2));
  const inProgress = clamp(localTime / inDuration, 0, 1);
  const outStart = layer.duration - outDuration;
  const outProgress = localTime > outStart ? clamp((localTime - outStart) / outDuration, 0, 1) : 0;
  const loopPhase = localTime;
  const totalChars = [...layer.text].length;
  const visibleChars =
    layer.animationIn === "typewriter"
      ? Math.ceil(totalChars * clamp(localTime / Math.min(1.4, layer.duration * 0.5), 0, 1))
      : totalChars;
  return { inProgress, outProgress, loopPhase, visibleChars };
}

export function applyAnimationPreset(
  layer: JustEditLayer,
  preset: "in-fade" | "in-slide-up" | "in-pop" | "out-fade" | "loop-pulse" | "loop-float" | "loop-shake",
): JustEditLayer {
  const duration = layer.duration;
  const add = (prop: JustEditAnimProp, time: number, value: number, easing: JustEditEasing): JustEditKeyframe => ({
    id: makeId("kf"),
    time: clamp(time, 0, duration),
    value,
    easing,
  });
  const track: JustEditKeyframeTrack = { ...layer.keyframes };
  const base = emitBaseValue(layer, preset);
  if (preset === "in-fade") {
    track.opacity = [add("opacity", 0, 0, "linear"), add("opacity", Math.min(0.5, duration), base, "linear")];
  } else if (preset === "in-slide-up") {
    track.y = [add("y", 0, 0.72, "ease-out"), add("y", Math.min(0.55, duration), 0.5, "linear")];
    track.opacity = [add("opacity", 0, 0, "linear"), add("opacity", 0.2, 1, "linear")];
  } else if (preset === "in-pop") {
    track.scale = [add("scale", 0, 0.35, "ease-out"), add("scale", Math.min(0.4, duration), 1.15, "ease-in-out"), add("scale", Math.min(0.55, duration), 1, "linear")];
    track.opacity = [add("opacity", 0, 0, "linear"), add("opacity", 0.15, 1, "linear")];
  } else if (preset === "out-fade") {
    track.opacity = [add("opacity", Math.max(0, duration - 0.5), base, "linear"), add("opacity", duration, 0, "linear")];
  } else if (preset === "loop-pulse") {
    track.scale = [
      add("scale", 0, 1, "ease-in-out"),
      add("scale", duration * 0.25, 1.05, "ease-in-out"),
      add("scale", duration * 0.5, 1, "ease-in-out"),
      add("scale", duration * 0.75, 1.05, "ease-in-out"),
      add("scale", duration, 1, "linear"),
    ];
  } else if (preset === "loop-float") {
    track.y = [
      add("y", 0, layer.transform.y, "ease-in-out"),
      add("y", duration * 0.5, layer.transform.y - 0.03, "ease-in-out"),
      add("y", duration, layer.transform.y, "linear"),
    ];
  } else if (preset === "loop-shake") {
    track.rotation = [
      add("rotation", 0, 0, "linear"),
      add("rotation", duration * 0.25, 2.4, "linear"),
      add("rotation", duration * 0.5, -2.4, "linear"),
      add("rotation", duration * 0.75, 1.6, "linear"),
      add("rotation", duration, 0, "linear"),
    ];
  }
  return { ...layer, keyframes: track };
}

function emitBaseValue(layer: JustEditLayer, preset: string): number {
  if (preset === "in-fade" || preset === "out-fade") return layer.transform.opacity;
  return 1;
}

// ── Serialization and AI plans ──────────────────────────────────────────────

export function serializeProject(project: JustEditProject): string {
  return JSON.stringify({ ...project, version: JUSTEDIT_PROJECT_VERSION, updatedAt: Date.now() });
}

export function parseProject(raw: string): JustEditProject | null {
  try {
    const parsed = JSON.parse(raw) as Partial<JustEditProject> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (!Array.isArray(parsed.tracks) || !Array.isArray(parsed.layers) || !Array.isArray(parsed.media)) {
      return null;
    }
    const base = createEmptyProject(typeof parsed.name === "string" ? parsed.name : "JustEDIT loyihasi");
    const project: JustEditProject = {
      ...base,
      id: typeof parsed.id === "string" ? parsed.id : base.id,
      name: typeof parsed.name === "string" ? parsed.name : base.name,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : base.createdAt,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : base.updatedAt,
      aspect: parsed.aspect === "16:9" || parsed.aspect === "1:1" || parsed.aspect === "4:5" ? parsed.aspect : "9:16",
      fps: typeof parsed.fps === "number" && parsed.fps > 0 ? parsed.fps : base.fps,
      duration: typeof parsed.duration === "number" ? parsed.duration : base.duration,
      media: parsed.media as JustEditProject["media"],
      tracks: parsed.tracks as JustEditProject["tracks"],
      layers: (parsed.layers as JustEditProject["layers"]).map((layer) => ({
        ...layer,
        transform: { ...DEFAULT_TRANSFORM, ...(layer.transform ?? {}) },
        keyframes: layer.keyframes ?? {},
        effects: Array.isArray(layer.effects) ? layer.effects : [],
        color: { ...DEFAULT_COLOR_GRADE, ...(layer.color ?? {}) },
        mask: { ...DEFAULT_MASK, ...(layer.mask ?? {}) },
      })),
    };
    return normalizeProject(project);
  } catch {
    return null;
  }
}

export function summarizeProject(project: JustEditProject): {
  id: string;
  name: string;
  updatedAt: number;
  duration: number;
  aspect: JustEditProject["aspect"];
  layerCount: number;
  version: number;
} {
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    duration: projectDuration(project),
    aspect: project.aspect,
    layerCount: project.layers.length,
    version: project.version,
  };
}

export function applyAiPlan(
  project: JustEditProject,
  plan: JustEditAiPlan,
): { project: JustEditProject; log: string[] } {
  let next = { ...project, name: plan.title || project.name };
  const log: string[] = [];
  const addOrReuseTrack = (kind: JustEditTrackKind): JustEditTrack => {
    const track = next.tracks.find((item) => item.kind === kind);
    if (track) return track;
    const created = createTrack(kind);
    next = { ...next, tracks: [...next.tracks, created] };
    return created;
  };
  for (const action of plan.actions) {
    if (action.type === "setAspect") {
      next = { ...next, aspect: action.aspect };
      log.push(`Format ${action.aspect}`);
    } else if (action.type === "setDuration") {
      next = { ...next, duration: clamp(action.duration, 1, JUSTEDIT_MAX_DURATION) };
      log.push(`Davomiylik ${Math.round(action.duration)}s`);
    } else if (action.type === "addMediaClip") {
      const asset = next.media.find((item) => item.id === action.mediaId);
      if (!asset) continue;
      if (asset.kind === "audio") {
        const track = addOrReuseTrack("audio");
        next = addLayer(next, createAudioLayer(next, asset, { start: action.start ?? 0, duration: action.duration, trackId: track.id }));
      } else {
        const track = addOrReuseTrack("video");
        next = addLayer(next, createVideoLayer(next, asset, { start: action.start ?? 0, duration: action.duration, trackId: track.id }));
      }
      log.push(`Media: ${asset.name}`);
    } else if (action.type === "addText") {
      const track = addOrReuseTrack("text");
      next = addLayer(
        next,
        createTextLayer(next, {
          text: action.text,
          start: action.start,
          duration: action.duration,
          trackId: track.id,
          x: action.x,
          y: action.y,
          fontSize: action.fontSize,
          color: action.color,
          animationIn: action.animationIn,
          animationLoop: action.animationLoop,
        }),
      );
      log.push(`Matn: ${action.text.slice(0, 24)}`);
    } else if (action.type === "addCaption") {
      const existing = next.layers.find((layer) => layer.kind === "captions");
      if (existing && existing.kind === "captions") {
        if (existing.captions.length >= JUSTEDIT_MAX_CAPTIONS) continue;
        next = updateLayer(next, existing.id, (layer) =>
          layer.kind === "captions"
            ? {
                ...layer,
                captions: [
                  ...layer.captions,
                  {
                    id: makeId("caption"),
                    text: action.text,
                    start: action.start,
                    end: action.start + action.duration,
                    words: splitCaptionWords(action.text, action.start, action.start + action.duration),
                  },
                ],
              }
            : layer,
        );
      } else {
        const track = addOrReuseTrack("captions");
        const layer: JustEditCaptionLayer = {
          ...createCaptionLayer(next, [
            {
              id: makeId("caption"),
              text: action.text,
              start: action.start,
              end: action.start + action.duration,
              words: splitCaptionWords(action.text, action.start, action.start + action.duration),
            },
          ]),
          trackId: track.id,
        };
        next = addLayer(next, layer);
      }
      log.push(`Subtitr: ${action.text.slice(0, 24)}`);
    } else if (action.type === "addEffect") {
      const targets = next.layers.filter(
        (layer) =>
          (layer.kind === "video" || layer.kind === "image") &&
          (!action.layerName || layer.name.toLowerCase().includes(action.layerName.toLowerCase())),
      );
      for (const target of targets.slice(0, 8)) {
        const effect: JustEditEffect = {
          id: action.effect,
          intensity: action.intensity ?? 10,
        };
        next = updateLayer(next, target.id, (layer) => ({ ...layer, effects: [...layer.effects, effect] }));
      }
      log.push(`Effekt: ${action.effect}`);
    } else if (action.type === "setTransition") {
      const videoLayers = next.layers.filter((layer) => layer.kind === "video" || layer.kind === "image");
      const target = videoLayers[action.layerIndex];
      if (target && (target.kind === "video" || target.kind === "image")) {
        next = updateLayer(next, target.id, (layer) =>
          layer.kind === "video" || layer.kind === "image"
            ? { ...layer, transitionIn: { kind: action.kind, duration: clamp(action.duration ?? 0.5, 0.1, 2) } }
            : layer,
        );
        log.push(`O‘tish: ${action.kind}`);
      }
    }
  }
  return { project: normalizeProject(next), log };
}

export function splitCaptionWords(text: string, start: number, end: number): JustEditCaption["words"] {
  const tokens = text.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalWeight = tokens.reduce((sum, token) => sum + Math.max(1, [...token].length), 0);
  let cursor = start;
  return tokens.map((token) => {
    const weight = Math.max(1, [...token].length) / totalWeight;
    const wordStart = cursor;
    const wordEnd = Math.min(end, cursor + (end - start) * weight);
    cursor = wordEnd;
    return { text: token, start: wordStart, end: wordEnd };
  });
}

export function importWordsAsCaptions(
  words: { text: string; start: number; end: number }[],
  wordsPerCaption: number,
): JustEditCaption[] {
  const limit = clamp(Math.round(wordsPerCaption), 1, 8);
  const captions: JustEditCaption[] = [];
  for (let index = 0; index < words.length; index += limit) {
    const group = words.slice(index, index + limit);
    if (group.length === 0) continue;
    captions.push({
      id: makeId("caption"),
      text: group.map((word) => word.text).join(" "),
      start: group[0]!.start,
      end: group[group.length - 1]!.end,
      words: group.map((word) => ({ text: word.text, start: word.start, end: word.end })),
    });
    if (captions.length >= JUSTEDIT_MAX_CAPTIONS) break;
  }
  return captions;
}

export function refreshCaptionWords(caption: JustEditCaption): JustEditCaption {
  const tokens = caption.text.trim().split(/\s+/u).filter(Boolean);
  const words = splitCaptionWords(caption.text, caption.start, caption.end);
  if (words.length === tokens.length) return { ...caption, words };
  return caption;
}

export function countLayersByKind(project: JustEditProject): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const layer of project.layers) {
    counts[layer.kind] = (counts[layer.kind] ?? 0) + 1;
  }
  return counts;
}
