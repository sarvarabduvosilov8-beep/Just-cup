export const JUSTEDIT_PROJECT_VERSION = 1;
export const JUSTEDIT_FPS_OPTIONS = [24, 25, 30, 50, 60] as const;
export const JUSTEDIT_DEFAULT_FPS = 30;
export const JUSTEDIT_DEFAULT_DURATION = 10;
export const JUSTEDIT_MAX_DURATION = 3600;

export type JustEditFps = (typeof JUSTEDIT_FPS_OPTIONS)[number];

export type JustEditAspectId = "9:16" | "16:9" | "1:1" | "4:5";

export const JUSTEDIT_ASPECTS: readonly {
  id: JustEditAspectId;
  label: string;
  width: number;
  height: number;
}[] = [
  { id: "9:16", label: "9:16 vertikal", width: 1080, height: 1920 },
  { id: "16:9", label: "16:9 gorizontal", width: 1920, height: 1080 },
  { id: "1:1", label: "1:1 kvadrat", width: 1080, height: 1080 },
  { id: "4:5", label: "4:5 portret", width: 1080, height: 1350 },
];

export function getAspectDimensions(aspect: JustEditAspectId): { width: number; height: number } {
  const preset = JUSTEDIT_ASPECTS.find((item) => item.id === aspect);
  if (!preset) return { width: 1080, height: 1920 };
  return { width: preset.width, height: preset.height };
}

export type JustEditMediaKind = "video" | "image" | "audio";

export type JustEditMediaAsset = {
  id: string;
  name: string;
  kind: JustEditMediaKind;
  mimeType: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  createdAt: number;
  blobPath?: string | null;
  remoteUrl?: string | null;
  thumbnailDataUrl?: string | null;
  source: "device" | "generated" | "template";
};

export type JustEditEasing = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "bezier";

export type JustEditKeyframe = {
  id: string;
  time: number;
  value: number;
  easing: JustEditEasing;
  bezier?: [number, number, number, number];
};

export type JustEditAnimProp =
  | "x"
  | "y"
  | "scale"
  | "rotation"
  | "opacity"
  | "anchorX"
  | "anchorY";

export type JustEditKeyframeTrack = Partial<Record<JustEditAnimProp, JustEditKeyframe[]>>;

export type JustEditEffectId =
  | "blur"
  | "sharpen"
  | "glow"
  | "distortion"
  | "rgb-split"
  | "glitch"
  | "shake"
  | "zoom"
  | "brightness"
  | "contrast"
  | "saturation"
  | "grayscale"
  | "sepia"
  | "chromatic";

export type JustEditEffect = { id: JustEditEffectId; intensity: number };

export const JUSTEDIT_EFFECTS: readonly {
  id: JustEditEffectId;
  label: string;
  min: number;
  max: number;
  defaultValue: number;
}[] = [
  { id: "blur", label: "Blur", min: 0, max: 40, defaultValue: 8 },
  { id: "sharpen", label: "Sharpen", min: 0, max: 10, defaultValue: 3 },
  { id: "glow", label: "Glow", min: 0, max: 60, defaultValue: 20 },
  { id: "distortion", label: "Distortion", min: 0, max: 30, defaultValue: 8 },
  { id: "rgb-split", label: "RGB split", min: 0, max: 30, defaultValue: 8 },
  { id: "glitch", label: "Glitch", min: 0, max: 30, defaultValue: 10 },
  { id: "shake", label: "Shake", min: 0, max: 30, defaultValue: 8 },
  { id: "zoom", label: "Zoom pulse", min: 0, max: 40, defaultValue: 10 },
  { id: "brightness", label: "Brightness", min: -80, max: 80, defaultValue: 15 },
  { id: "contrast", label: "Contrast", min: -80, max: 80, defaultValue: 15 },
  { id: "saturation", label: "Saturation", min: -100, max: 100, defaultValue: 25 },
  { id: "grayscale", label: "Grayscale", min: 0, max: 100, defaultValue: 100 },
  { id: "sepia", label: "Sepia", min: 0, max: 100, defaultValue: 100 },
  { id: "chromatic", label: "Chromatic aberration", min: 0, max: 20, defaultValue: 6 },
];

export type JustEditColorFilter = "none" | "warm" | "cool" | "noir" | "vintage";

export const JUSTEDIT_COLOR_FILTERS: readonly { id: JustEditColorFilter; label: string }[] = [
  { id: "none", label: "Yo‘q" },
  { id: "warm", label: "Issiq kinematik" },
  { id: "cool", label: "Sovuq kinematik" },
  { id: "noir", label: "Noir" },
  { id: "vintage", label: "Vintage" },
];

export type JustEditColorGrade = {
  brightness: number;
  contrast: number;
  saturation: number;
  filter: JustEditColorFilter;
};

export const DEFAULT_COLOR_GRADE: JustEditColorGrade = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  filter: "none",
};

export type JustEditBlendMode =
  | "source-over"
  | "screen"
  | "multiply"
  | "overlay"
  | "lighten"
  | "difference";

export const JUSTEDIT_BLEND_MODES: readonly { id: JustEditBlendMode; label: string }[] = [
  { id: "source-over", label: "Oddiy" },
  { id: "screen", label: "Screen" },
  { id: "multiply", label: "Multiply" },
  { id: "overlay", label: "Overlay" },
  { id: "lighten", label: "Lighten" },
  { id: "difference", label: "Difference" },
];

export type JustEditTransform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  anchorX: number;
  anchorY: number;
};

export const DEFAULT_TRANSFORM: JustEditTransform = {
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
  anchorX: 0.5,
  anchorY: 0.5,
};

export type JustEditMask = {
  shape: "none" | "rect" | "ellipse";
  x: number;
  y: number;
  width: number;
  height: number;
};

export const DEFAULT_MASK: JustEditMask = {
  shape: "none",
  x: 0.1,
  y: 0.1,
  width: 0.8,
  height: 0.8,
};

export type JustEditTransitionKind = "fade" | "slide" | "wipe" | "zoom" | "glitch";

export const JUSTEDIT_TRANSITIONS: readonly { id: JustEditTransitionKind; label: string }[] = [
  { id: "fade", label: "Fade" },
  { id: "slide", label: "Slide" },
  { id: "wipe", label: "Wipe" },
  { id: "zoom", label: "Zoom" },
  { id: "glitch", label: "Glitch" },
];

export type JustEditTransition = { kind: JustEditTransitionKind; duration: number };

export type JustEditTextAnimation = "none" | "fade" | "slide-up" | "pop" | "typewriter" | "glitch";

export const JUSTEDIT_TEXT_ANIMATIONS: readonly { id: JustEditTextAnimation; label: string }[] = [
  { id: "none", label: "Yo‘q" },
  { id: "fade", label: "Fade" },
  { id: "slide-up", label: "Slide up" },
  { id: "pop", label: "Pop" },
  { id: "typewriter", label: "Typewriter" },
  { id: "glitch", label: "Glitch" },
];

export type JustEditTextLoop = "none" | "pulse" | "float" | "shake";

export const JUSTEDIT_TEXT_LOOPS: readonly { id: JustEditTextLoop; label: string }[] = [
  { id: "none", label: "Yo‘q" },
  { id: "pulse", label: "Pulse" },
  { id: "float", label: "Float" },
  { id: "shake", label: "Shake" },
];

export type JustEditTextStyle = {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  uppercase: boolean;
  color: string;
  gradient: { from: string; to: string; angle: number } | null;
  stroke: { color: string; width: number } | null;
  shadow: { color: string; blur: number; offsetX: number; offsetY: number } | null;
  background: { color: string; padding: number; radius: number; opacity: number } | null;
  align: "left" | "center" | "right";
  letterSpacing: number;
  lineHeight: number;
};

export const JUSTEDIT_FONT_FAMILIES: readonly { id: string; label: string; family: string }[] = [
  { id: "bebas", label: "Bebas Neue", family: '"Bebas Neue", Impact, sans-serif' },
  { id: "sora", label: "Sora", family: '"Sora", ui-sans-serif, system-ui, sans-serif' },
  { id: "mono", label: "JetBrains Mono", family: '"JetBrains Mono", ui-monospace, monospace' },
  { id: "serif", label: "Georgia", family: 'Georgia, "Times New Roman", serif' },
];

export const DEFAULT_TEXT_STYLE: JustEditTextStyle = {
  fontFamily: '"Bebas Neue", Impact, sans-serif',
  fontSize: 9,
  fontWeight: 700,
  italic: false,
  uppercase: true,
  color: "#EEE8D8",
  gradient: null,
  stroke: null,
  shadow: { color: "rgba(0,0,0,0.75)", blur: 12, offsetX: 0, offsetY: 6 },
  background: null,
  align: "center",
  letterSpacing: 0,
  lineHeight: 1.1,
};

export type JustEditCaptionWord = { text: string; start: number; end: number };

export type JustEditCaption = {
  id: string;
  text: string;
  start: number;
  end: number;
  words: JustEditCaptionWord[];
};

export type JustEditCaptionStyle = {
  templateId: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  accentColor: string;
  background: string | null;
  outlineColor: string | null;
  outlineWidth: number;
  bold: boolean;
  uppercase: boolean;
  positionY: number;
  karaoke: boolean;
  animation: "none" | "pop" | "fade" | "slide";
  wordsPerCaption: number;
};

export const JUSTEDIT_CAPTION_TEMPLATES: readonly {
  id: string;
  label: string;
  style: JustEditCaptionStyle;
}[] = [
  {
    id: "clean",
    label: "Clean",
    style: {
      templateId: "clean",
      fontFamily: '"Sora", ui-sans-serif, system-ui, sans-serif',
      fontSize: 5.6,
      color: "#ffffff",
      accentColor: "#2FB8B0",
      background: null,
      outlineColor: "rgba(0,0,0,0.85)",
      outlineWidth: 3,
      bold: true,
      uppercase: false,
      positionY: 0.82,
      karaoke: false,
      animation: "fade",
      wordsPerCaption: 4,
    },
  },
  {
    id: "bold-box",
    label: "Bold box",
    style: {
      templateId: "bold-box",
      fontFamily: '"Bebas Neue", Impact, sans-serif',
      fontSize: 8,
      color: "#EEE8D8",
      accentColor: "#2FB8B0",
      background: "rgba(3,4,10,0.72)",
      outlineColor: null,
      outlineWidth: 0,
      bold: true,
      uppercase: true,
      positionY: 0.8,
      karaoke: false,
      animation: "pop",
      wordsPerCaption: 3,
    },
  },
  {
    id: "karaoke-pop",
    label: "Karaoke pop",
    style: {
      templateId: "karaoke-pop",
      fontFamily: '"Bebas Neue", Impact, sans-serif',
      fontSize: 8.6,
      color: "#EEE8D8",
      accentColor: "#FF3B30",
      background: null,
      outlineColor: "#03040a",
      outlineWidth: 5,
      bold: true,
      uppercase: true,
      positionY: 0.78,
      karaoke: true,
      animation: "pop",
      wordsPerCaption: 4,
    },
  },
  {
    id: "neon",
    label: "Neon",
    style: {
      templateId: "neon",
      fontFamily: '"Sora", ui-sans-serif, system-ui, sans-serif',
      fontSize: 6,
      color: "#ffffff",
      accentColor: "#2FB8B0",
      background: null,
      outlineColor: "#2FB8B0",
      outlineWidth: 4,
      bold: true,
      uppercase: false,
      positionY: 0.84,
      karaoke: true,
      animation: "slide",
      wordsPerCaption: 4,
    },
  },
];

export function getCaptionTemplate(id: string): JustEditCaptionStyle {
  return (
    JUSTEDIT_CAPTION_TEMPLATES.find((template) => template.id === id)?.style ??
    JUSTEDIT_CAPTION_TEMPLATES[0]!.style
  );
}

export type JustEditBaseLayer = {
  id: string;
  name: string;
  trackId: string;
  start: number;
  duration: number;
  locked?: boolean;
  hidden?: boolean;
  parentId?: string | null;
  blendMode?: JustEditBlendMode;
  transform: JustEditTransform;
  keyframes: JustEditKeyframeTrack;
  effects: JustEditEffect[];
  color: JustEditColorGrade;
  mask: JustEditMask;
  motionBlur?: boolean;
};

export type JustEditVideoLayer = JustEditBaseLayer & {
  kind: "video" | "image";
  mediaId: string;
  sourceStart: number;
  sourceDuration: number;
  speed: number;
  reversed: boolean;
  freeze: boolean;
  crop: { x: number; y: number; width: number; height: number };
  volume: number;
  transitionIn: JustEditTransition | null;
};

export type JustEditAudioLayer = JustEditBaseLayer & {
  kind: "audio";
  mediaId: string;
  sourceStart: number;
  sourceDuration: number;
  speed: number;
  reversed: boolean;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  automation: { time: number; value: number }[];
};

export type JustEditTextLayer = JustEditBaseLayer & {
  kind: "text";
  text: string;
  style: JustEditTextStyle;
  animationIn: JustEditTextAnimation;
  animationOut: JustEditTextAnimation;
  animationLoop: JustEditTextLoop;
};

export type JustEditCaptionLayer = JustEditBaseLayer & {
  kind: "captions";
  captions: JustEditCaption[];
  style: JustEditCaptionStyle;
};

export type JustEditShapeLayer = JustEditBaseLayer & {
  kind: "shape";
  shape: "rect" | "ellipse" | "line" | "bezier";
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
  points: { x: number; y: number }[];
};

export type JustEditParticleLayer = JustEditBaseLayer & {
  kind: "particles";
  count: number;
  particleColor: string;
  size: number;
  speed: number;
  spread: number;
  seed: number;
};

export type JustEditLayer =
  | JustEditVideoLayer
  | JustEditAudioLayer
  | JustEditTextLayer
  | JustEditCaptionLayer
  | JustEditShapeLayer
  | JustEditParticleLayer;

export type JustEditTrackKind = "video" | "audio" | "text" | "captions";

export type JustEditTrack = {
  id: string;
  kind: JustEditTrackKind;
  name: string;
  locked?: boolean;
  muted?: boolean;
  hidden?: boolean;
};

export type JustEditProject = {
  version: typeof JUSTEDIT_PROJECT_VERSION;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aspect: JustEditAspectId;
  fps: number;
  duration: number;
  media: JustEditMediaAsset[];
  tracks: JustEditTrack[];
  layers: JustEditLayer[];
};

export type JustEditSavedProjectSummary = {
  id: string;
  name: string;
  updatedAt: number;
  duration: number;
  aspect: JustEditAspectId;
  layerCount: number;
  version: number;
};

export type JustEditRenderSettings = {
  width: number;
  height: number;
  fps: number;
  quality: "720p" | "1080p" | "2k" | "4k";
  format: "mp4" | "webm";
};

export type JustEditEditAction =
  | {
      type: "addMediaClip";
      mediaId: string;
      trackId?: string;
      start?: number;
      duration?: number;
    }
  | {
      type: "addText";
      text: string;
      start: number;
      duration: number;
      x?: number;
      y?: number;
      fontSize?: number;
      color?: string;
      animationIn?: JustEditTextAnimation;
      animationLoop?: JustEditTextLoop;
    }
  | {
      type: "addCaption";
      text: string;
      start: number;
      duration: number;
    }
  | {
      type: "addEffect";
      layerName?: string;
      effect: JustEditEffectId;
      intensity?: number;
    }
  | {
      type: "setTransition";
      layerIndex: number;
      kind: JustEditTransitionKind;
      duration?: number;
    }
  | { type: "setAspect"; aspect: JustEditAspectId }
  | { type: "setDuration"; duration: number };

export type JustEditAiPlan = {
  title: string;
  summary: string;
  actions: JustEditEditAction[];
};

export const JUSTEDIT_MAX_MEDIA_BYTES = 500 * 1024 * 1024;
export const JUSTEDIT_MAX_PROJECT_LAYERS = 400;
export const JUSTEDIT_MAX_CAPTIONS = 2000;
