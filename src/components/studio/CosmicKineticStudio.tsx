import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Film, ImagePlus, Music2, Pause, Play, UploadCloud } from "lucide-react";
import * as THREE from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import { createMediaUpload, deleteTempMedia, transcribeAudio } from "@/lib/studio.functions";
import { studioStatusQuery } from "@/lib/studio/status-query";
import {
  buildKineticWords,
  COSMIC_FPS,
  COSMIC_LAST_FRAME,
  COSMIC_PREVIEW_DURATION,
  easeOutCubic,
  getActiveKineticWordIndex,
  getCosmicReferenceCue,
  type CosmicBackgroundId,
  type CosmicEffectId,
} from "@/lib/studio/cosmic-kinetic";
import type { TimedWord } from "@/lib/studio/timed-captions";
import { cn } from "@/lib/utils";

type CosmicMedia = { url: string; kind: "image" | "video"; fileName: string };
type WordLayers = { main: THREE.Group; ghost: THREE.Group; farGhost: THREE.Group };
type SceneController = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  nebula: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  tunnel: THREE.Group;
  rings: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[];
  stars: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  mediaPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null;
  mediaVideo: HTMLVideoElement | null;
  wordLayers: WordLayers[];
  wordKey: string;
  glyphTextures: Map<string, THREE.CanvasTexture>;
};

const COSMIC_COLORS = {
  black: "#03040a",
  white: "#EEE8D8",
  turquoise: "#2FB8B0",
  red: "#6E1F1A",
} as const;

function createNebulaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1820;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = COSMIC_COLORS.black;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const upperCloud = context.createRadialGradient(510, 510, 30, 510, 510, 720);
    upperCloud.addColorStop(0, "rgba(110,31,26,0.72)");
    upperCloud.addColorStop(0.38, "rgba(63,22,39,0.4)");
    upperCloud.addColorStop(1, "rgba(3,4,10,0)");
    context.fillStyle = upperCloud;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const lowerCloud = context.createRadialGradient(680, 1020, 50, 680, 1020, 760);
    lowerCloud.addColorStop(0, "rgba(47,184,176,0.36)");
    lowerCloud.addColorStop(0.42, "rgba(20,80,92,0.2)");
    lowerCloud.addColorStop(1, "rgba(3,4,10,0)");
    context.fillStyle = lowerCloud;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const horizon = context.createLinearGradient(0, 1050, 0, 1520);
    horizon.addColorStop(0, "rgba(110,31,26,0)");
    horizon.addColorStop(0.56, "rgba(110,31,26,0.34)");
    horizon.addColorStop(0.7, "rgba(238,232,216,0.5)");
    horizon.addColorStop(0.75, "rgba(47,184,176,0.26)");
    horizon.addColorStop(1, "rgba(3,4,10,0)");
    context.fillStyle = horizon;
    context.fillRect(0, 980, canvas.width, 650);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function nextSeededValue(seed: { value: number }): number {
  seed.value = (seed.value * 1664525 + 1013904223) >>> 0;
  return seed.value / 0x1_0000_0000;
}

function createStarField(): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const seed = { value: 0x4a31c2 };
  const positions = new Float32Array(540 * 3);
  for (let index = 0; index < positions.length; index += 3) {
    positions[index] = (nextSeededValue(seed) - 0.5) * 22;
    positions[index + 1] = (nextSeededValue(seed) - 0.5) * 38;
    positions[index + 2] = -nextSeededValue(seed) * 34;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: COSMIC_COLORS.white,
    size: 0.045,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  return new THREE.Points(geometry, material);
}

function createGlyphTexture(character: string, color: string): { texture: THREE.CanvasTexture; width: number } {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 384;
  const context = canvas.getContext("2d");
  if (!context) {
    const texture = new THREE.CanvasTexture(canvas);
    return { texture, width: 180 };
  }

  context.font = '700 220px "Bebas Neue", Impact, sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.strokeStyle = "rgba(47,184,176,0.46)";
  context.lineWidth = 9;
  context.shadowColor = "rgba(47,184,176,0.52)";
  context.shadowBlur = 25;
  context.strokeText(character, canvas.width / 2, canvas.height / 2 + 8);
  context.shadowBlur = 0;
  context.fillStyle = color;
  context.fillText(character, canvas.width / 2, canvas.height / 2 + 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, width: Math.max(100, context.measureText(character).width) };
}

function createWordGroup(
  text: string,
  color: string,
  textures: Map<string, THREE.CanvasTexture>,
): THREE.Group {
  const group = new THREE.Group();
  const glyphs = [...text.toLocaleUpperCase()];
  const measured: { character: string; width: number; texture: THREE.CanvasTexture }[] = [];
  let totalWidth = 0;

  for (const character of glyphs) {
    const key = `${color}:${character}`;
    let texture = textures.get(key);
    let glyphWidth = 300;
    if (!texture) {
      const glyph = createGlyphTexture(character, color);
      texture = glyph.texture;
      glyphWidth = glyph.width;
      textures.set(key, texture);
    } else {
      const probe = document.createElement("canvas").getContext("2d");
      if (probe) {
        probe.font = '700 220px "Bebas Neue", Impact, sans-serif';
        glyphWidth = Math.max(100, probe.measureText(character).width);
      }
    }
    measured.push({ character, width: glyphWidth, texture });
    totalWidth += (glyphWidth / 220) * 0.86 + 0.045;
  }

  let cursor = -totalWidth / 2;
  for (const glyph of measured) {
    const width = Math.max(0.42, (glyph.width / 220) * 0.86);
    const material = new THREE.SpriteMaterial({
      map: glyph.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(width, 1.48, 1);
    sprite.position.x = cursor + width / 2;
    group.add(sprite);
    cursor += width + 0.045;
  }

  group.userData["baseWidth"] = totalWidth;
  return group;
}

function createWordLayers(text: string, textures: Map<string, THREE.CanvasTexture>): WordLayers {
  return {
    main: createWordGroup(text, COSMIC_COLORS.white, textures),
    ghost: createWordGroup(text, COSMIC_COLORS.turquoise, textures),
    farGhost: createWordGroup(text, COSMIC_COLORS.red, textures),
  };
}

function disposeWordGroup(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Sprite) object.material.dispose();
  });
}

function setGroupOpacity(group: THREE.Group, opacity: number): void {
  group.traverse((object) => {
    if (object instanceof THREE.Sprite) object.material.opacity = opacity;
  });
}

function animateScene(
  controller: SceneController,
  frame: number,
  words: ReturnType<typeof buildKineticWords>,
  background: CosmicBackgroundId,
  effect: CosmicEffectId,
): void {
  const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, frame));
  const time = safeFrame / COSMIC_FPS;
  const wordKey = words.map((word) => `${word.text}:${word.start}:${word.end}`).join("|");

  if (wordKey !== controller.wordKey) {
    for (const layer of controller.wordLayers) {
      disposeWordGroup(layer.main);
      disposeWordGroup(layer.ghost);
      disposeWordGroup(layer.farGhost);
      controller.scene.remove(layer.main, layer.ghost, layer.farGhost);
    }
    controller.wordLayers = words.map((word) => {
      const layer = createWordLayers(word.text, controller.glyphTextures);
      controller.scene.add(layer.farGhost, layer.ghost, layer.main);
      return layer;
    });
    controller.wordKey = wordKey;
  }

  controller.nebula.visible = background === "nebula";
  controller.tunnel.visible = background === "turquoise-tunnel";
  controller.stars.rotation.z = time * 0.006;
  controller.stars.position.y = Math.sin(time * 0.12) * 0.22;
  controller.camera.position.x = Math.sin(time * 0.28) * 0.12;
  controller.camera.position.y = Math.cos(time * 0.21) * 0.08;
  controller.camera.lookAt(0, 0, -3);

  controller.rings.forEach((ring, index) => {
    const depth = (index * 1.16 + time * 2.8) % 22;
    ring.position.z = -depth;
    ring.rotation.z = time * 0.035 + index * 0.025;
    ring.scale.setScalar(0.82 + depth * 0.012);
  });

  const mediaVideo = controller.mediaVideo;
  if (mediaVideo && mediaVideo.paused && mediaVideo.readyState >= 2 && Number.isFinite(mediaVideo.duration) && mediaVideo.duration > 0) {
    const targetTime = time % mediaVideo.duration;
    if (Math.abs(mediaVideo.currentTime - targetTime) > 1 / COSMIC_FPS) {
      try {
        mediaVideo.currentTime = targetTime;
      } catch {
        // Some video formats cannot seek until their first frame is ready.
      }
    }
  }

  const activeIndex = getActiveKineticWordIndex(words, time);
  controller.wordLayers.forEach((layer, index) => {
    const age = activeIndex - index;
    const isCurrent = age === 0;
    const isStackedWord = effect === "stack" && age > 0 && age < 3;
    const isVisible = activeIndex >= 0 && (isCurrent || isStackedWord);
    layer.main.visible = isVisible;
    layer.ghost.visible = isVisible && effect === "ghost-zoom" && isCurrent;
    layer.farGhost.visible = isVisible && effect === "ghost-zoom" && isCurrent;
    if (!isVisible) continue;

    const word = words[index];
    if (!word) continue;
    const entryDuration = Math.min(0.48, Math.max(0.16, word.end - word.start));
    const progress = easeOutCubic((time - word.start) / entryDuration);
    const fitScale = Math.min(1.25, 3.6 / Number(layer.main.userData["baseWidth"] || 1));
    const stackOffset = isStackedWord ? -age * 1.45 : 0;

    if (effect === "drop-in") {
      layer.main.position.set(0, stackOffset + (1 - progress) * 3.4, 1.4);
      layer.main.scale.setScalar(fitScale * (0.78 + progress * 0.22));
      layer.main.rotation.z = (1 - progress) * -0.1;
      setGroupOpacity(layer.main, progress);
      setGroupOpacity(layer.ghost, 0);
      setGroupOpacity(layer.farGhost, 0);
    } else if (effect === "ghost-zoom") {
      const zoom = 2.15 - progress * 1.15;
      layer.main.position.set(0, stackOffset, 1.4);
      layer.main.scale.setScalar(fitScale * zoom);
      layer.main.rotation.z = 0;
      setGroupOpacity(layer.main, 0.48 + progress * 0.52);
      layer.ghost.position.set(0.13, stackOffset, 0.82);
      layer.ghost.scale.setScalar(fitScale * (zoom * 1.18));
      layer.farGhost.position.set(-0.18, stackOffset, 0.28);
      layer.farGhost.scale.setScalar(fitScale * (zoom * 1.42));
      setGroupOpacity(layer.ghost, 0.28 * (1 - progress) + 0.08);
      setGroupOpacity(layer.farGhost, 0.18 * (1 - progress));
    } else {
      layer.main.position.set(0, stackOffset, 1.4);
      layer.main.scale.setScalar(fitScale * (isCurrent ? 1 : 0.78));
      layer.main.rotation.z = 0;
      setGroupOpacity(layer.main, isCurrent ? progress : 0.44 / age);
      setGroupOpacity(layer.ghost, 0);
      setGroupOpacity(layer.farGhost, 0);
    }
  });
}

export function CosmicKineticStudio() {
  const queryClient = useQueryClient();
  const createUploadFn = useServerFn(createMediaUpload);
  const deleteTempMediaFn = useServerFn(deleteTempMedia);
  const transcribeFn = useServerFn(transcribeAudio);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioName, setAudioName] = useState("");
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState("");
  const [timedWords, setTimedWords] = useState<TimedWord[]>([]);
  const [media, setMedia] = useState<CosmicMedia | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [background, setBackground] = useState<CosmicBackgroundId>("nebula");
  const [effect, setEffect] = useState<CosmicEffectId>("drop-in");
  const [frame, setFrame] = useState(12);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneControllerRef = useRef<SceneController | null>(null);
  const mediaUrlRef = useRef<string | null>(null);
  const frameRef = useRef(12);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackStartedAtRef = useRef(0);
  const playbackStartFrameRef = useRef(0);
  const playbackStartedPerformanceRef = useRef(0);

  const sampleWords = useMemo(
    () => buildKineticWords("SEN BILAN KOINOTDA", [], COSMIC_PREVIEW_DURATION),
    [],
  );
  const words = useMemo(
    () => (lyrics.trim() ? buildKineticWords(lyrics, timedWords, audioBuffer?.duration ?? COSMIC_PREVIEW_DURATION) : sampleWords),
    [audioBuffer?.duration, lyrics, sampleWords, timedWords],
  );
  const referenceCue = getCosmicReferenceCue(frame);

  function setPreviewFrame(nextFrame: number): void {
    const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, Math.round(nextFrame)));
    frameRef.current = safeFrame;
    setFrame(safeFrame);
  }

  function pausePreview(): void {
    const source = audioSourceRef.current;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source can finish between a frame tick and a pause action.
      }
      source.disconnect();
      audioSourceRef.current = null;
    }
    sceneControllerRef.current?.mediaVideo?.pause();
    setIsPreviewPlaying(false);
  }

  async function startPreview(): Promise<void> {
    if (isPreviewPlaying) {
      pausePreview();
      return;
    }

    const startFrame = frameRef.current >= COSMIC_LAST_FRAME ? 0 : frameRef.current;
    const startTime = startFrame / COSMIC_FPS;
    setPreviewFrame(startFrame);
    playbackStartFrameRef.current = startFrame;
    playbackStartedPerformanceRef.current = performance.now();
    const mediaVideo = sceneControllerRef.current?.mediaVideo;
    if (mediaVideo && mediaVideo.readyState >= 1 && Number.isFinite(mediaVideo.duration) && mediaVideo.duration > 0) {
      mediaVideo.currentTime = startTime % mediaVideo.duration;
      void mediaVideo.play().catch(() => undefined);
    }

    if (audioBuffer && startTime < audioBuffer.duration) {
      try {
        const audioContext = audioContextRef.current ?? new AudioContext();
        audioContextRef.current = audioContext;
        await audioContext.resume();
        const source = audioContext.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(audioContext.destination);
        source.start(0, startTime, Math.max(0.01, Math.min(audioBuffer.duration, COSMIC_PREVIEW_DURATION) - startTime));
        audioSourceRef.current = source;
        playbackStartedAtRef.current = audioContext.currentTime;
      } catch (error) {
        setAudioError(error instanceof Error ? error.message : "Ovozni oldindan tinglab bo‘lmadi.");
      }
    }

    setIsPreviewPlaying(true);
  }

  async function chooseAudio(file: File): Promise<void> {
    pausePreview();
    setAudioLoading(true);
    setAudioError(null);
    setAudioBuffer(null);
    setAudioName(file.name);
    setLyrics("");
    setTimedWords([]);
    setPreviewFrame(0);
    let temporaryPath: string | null = null;

    try {
      const { decodeAudio, toSpeechWav } = await import("@/lib/studio/audio");
      const decodedAudio = await decodeAudio(file);
      setAudioBuffer(decodedAudio);
      const speechFile = await toSpeechWav(decodedAudio);
      const ticket = await createUploadFn({
        data: {
          kind: "audio",
          fileName: speechFile.name,
          contentType: speechFile.type,
          size: speechFile.size,
        },
      });
      temporaryPath = ticket.path;
      const uploadResponse = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": speechFile.type },
        body: speechFile,
      });
      if (!uploadResponse.ok) {
        const detail = (await uploadResponse.text().catch(() => "")).slice(0, 200);
        throw new Error(`Ovozni tahlilga yuborib bo‘lmadi: ${detail || `HTTP ${uploadResponse.status}`}`);
      }

      const response = await transcribeFn({ data: { path: ticket.path, language: "auto" } });
      void queryClient.invalidateQueries({ queryKey: studioStatusQuery.queryKey });
      if (!response.ok) throw new Error(response.detail ? `${response.error} ${response.detail}` : response.error);
      const transcript = response.words
        .map((word) => word.text.trim())
        .join(" ")
        .replace(/\s+([,.;!?…])/gu, "$1")
        .trim();
      setTimedWords(response.words);
      setLyrics(transcript);
    } catch (error) {
      setAudioError(error instanceof Error ? error.message : "Ovoz yoki matnni o‘qib bo‘lmadi.");
    } finally {
      if (temporaryPath) await deleteTempMediaFn({ data: { path: temporaryPath } }).catch(() => undefined);
      setAudioLoading(false);
    }
  }

  function chooseVisualMedia(file: File): void {
    setMediaError(null);
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    const kind = file.type.toLowerCase().startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(extension ?? "")
      ? "image"
      : file.type.toLowerCase().startsWith("video/") || ["mp4", "webm", "mov", "m4v"].includes(extension ?? "")
        ? "video"
        : null;
    if (!kind) {
      setMediaError("Rasm yoki video faylini tanlang.");
      return;
    }

    if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
    const url = URL.createObjectURL(file);
    mediaUrlRef.current = url;
    setMedia({ url, kind, fileName: file.name });
  }

  function removeVisualMedia(): void {
    if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
    mediaUrlRef.current = null;
    setMedia(null);
    setMediaError(null);
  }

  function seekPreview(nextFrame: number): void {
    if (isPreviewPlaying) pausePreview();
    setPreviewFrame(nextFrame);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let mediaVideo: HTMLVideoElement | null = null;
    let mediaTexture: THREE.Texture | null = null;

    try {
      const activeRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power" });
      renderer = activeRenderer;
      activeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
      activeRenderer.outputColorSpace = THREE.SRGBColorSpace;
      activeRenderer.setClearColor(COSMIC_COLORS.black);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(COSMIC_COLORS.black);
      const camera = new THREE.PerspectiveCamera(46, 9 / 16, 0.1, 120);
      camera.position.set(0, 0, 10);
      camera.lookAt(0, 0, -3);

      const nebulaTexture = createNebulaTexture();
      const nebulaMaterial = new THREE.MeshBasicMaterial({
        map: nebulaTexture,
        transparent: false,
        depthWrite: false,
        toneMapped: false,
      });
      const nebula = new THREE.Mesh(new THREE.PlaneGeometry(25, 44), nebulaMaterial);
      nebula.position.set(0, 0, -22);
      scene.add(nebula);

      const stars = createStarField();
      scene.add(stars);

      const tunnel = new THREE.Group();
      const rings: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[] = [];
      for (let index = 0; index < 18; index++) {
        const ringMaterial = new THREE.MeshBasicMaterial({
          color: index % 4 === 0 ? COSMIC_COLORS.white : COSMIC_COLORS.turquoise,
          transparent: true,
          opacity: index % 4 === 0 ? 0.28 : 0.54,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.35 + (index % 5) * 0.09, 0.025, 8, 96), ringMaterial);
        ring.position.z = -index * 1.16;
        tunnel.add(ring);
        rings.push(ring);
      }
      scene.add(tunnel);

      let mediaPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
      if (media?.kind === "image") {
        mediaTexture = new THREE.TextureLoader().load(media.url, undefined, undefined, () => {
          setRenderError("Tanlangan rasmni sahnaga qo‘sha olmadik.");
        });
        mediaTexture.colorSpace = THREE.SRGBColorSpace;
      } else if (media?.kind === "video") {
        mediaVideo = document.createElement("video");
        mediaVideo.src = media.url;
        mediaVideo.muted = true;
        mediaVideo.loop = true;
        mediaVideo.playsInline = true;
        mediaVideo.preload = "auto";
        mediaTexture = new THREE.VideoTexture(mediaVideo);
        mediaTexture.colorSpace = THREE.SRGBColorSpace;
      }
      if (mediaTexture) {
        const mediaMaterial = new THREE.MeshBasicMaterial({
          map: mediaTexture,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          toneMapped: false,
        });
        mediaPlane = new THREE.Mesh(new THREE.PlaneGeometry(9, 16), mediaMaterial);
        mediaPlane.position.set(0, 0, -8.5);
        mediaPlane.visible = true;
        scene.add(mediaPlane);
      }

      const controller: SceneController = {
        renderer: activeRenderer,
        scene,
        camera,
        nebula,
        tunnel,
        rings,
        stars,
        mediaPlane,
        mediaVideo,
        wordLayers: [],
        wordKey: "",
        glyphTextures: new Map(),
      };
      sceneControllerRef.current = controller;
      setRenderError(null);

      let isRenderLoopActive = false;
      const resize = () => {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height) {
          if (isRenderLoopActive) {
            activeRenderer.setAnimationLoop(null);
            isRenderLoopActive = false;
          }
          return;
        }
        activeRenderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (!isRenderLoopActive) {
          activeRenderer.setAnimationLoop(() => activeRenderer.render(scene, camera));
          isRenderLoopActive = true;
        }
      };
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
      window.addEventListener("resize", resize);
      resize();

      return () => {
        window.removeEventListener("resize", resize);
        resizeObserver?.disconnect();
        activeRenderer.setAnimationLoop(null);
        mediaVideo?.pause();
        if (mediaVideo) {
          mediaVideo.removeAttribute("src");
          mediaVideo.load();
        }
        scene.traverse((object) => {
          if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
          const material = "material" in object ? object.material : null;
          if (Array.isArray(material)) material.forEach((item) => item.dispose());
          else if (material instanceof THREE.Material) material.dispose();
        });
        nebulaTexture.dispose();
        controller.glyphTextures.forEach((texture) => texture.dispose());
        mediaTexture?.dispose();
        activeRenderer.dispose();
        sceneControllerRef.current = null;
      };
    } catch (error) {
      renderer?.dispose();
      setRenderError(error instanceof Error ? error.message : "WebGL sahnasini ishga tushirib bo‘lmadi.");
      return undefined;
    }
  }, [media?.kind, media?.url]);

  useEffect(() => {
    const controller = sceneControllerRef.current;
    if (!controller) return;
    animateScene(controller, frame, words, background, effect);
  }, [background, effect, frame, media?.url, words]);

  useEffect(() => {
    if (!isPreviewPlaying) return;
    const timer = window.setInterval(() => {
      const audioContext = audioContextRef.current;
      const elapsed = audioBuffer && audioContext && audioSourceRef.current
        ? audioContext.currentTime - playbackStartedAtRef.current
        : (performance.now() - playbackStartedPerformanceRef.current) / 1000;
      const nextFrame = Math.min(
        COSMIC_LAST_FRAME,
        playbackStartFrameRef.current + Math.floor(Math.max(0, elapsed) * COSMIC_FPS),
      );
      frameRef.current = nextFrame;
      setFrame(nextFrame);
      if (nextFrame >= COSMIC_LAST_FRAME) {
        const source = audioSourceRef.current;
        if (source) {
          source.onended = null;
          try {
            source.stop();
          } catch {
            // The audio can finish on the same tick as the last preview frame.
          }
          source.disconnect();
          audioSourceRef.current = null;
        }
        setIsPreviewPlaying(false);
      }
    }, 1000 / COSMIC_FPS);
    return () => window.clearInterval(timer);
  }, [audioBuffer, isPreviewPlaying]);

  useEffect(
    () => () => {
      if (mediaUrlRef.current) URL.revokeObjectURL(mediaUrlRef.current);
      const source = audioSourceRef.current;
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // The source can finish while the screen closes.
        }
      }
      const audioContext = audioContextRef.current;
      if (audioContext && audioContext.state !== "closed") void audioContext.close().catch(() => undefined);
    },
    [],
  );

  const effectOptions: { id: CosmicEffectId; label: string }[] = [
    { id: "drop-in", label: "DropIn" },
    { id: "ghost-zoom", label: "GhostZoom" },
    { id: "stack", label: "Stack" },
  ];
  const backgroundOptions: { id: CosmicBackgroundId; label: string }[] = [
    { id: "nebula", label: "A · Nebula Horizon" },
    { id: "turquoise-tunnel", label: "C · Turquoise Tunnel" },
  ];
  const sampleFrame = Math.min(510, Math.round(frame / 6) * 6);

  return (
    <section className="panel overflow-hidden rounded-2xl p-4" aria-label="Cosmic Kinetic Lyrics">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" style={{ fontFamily: '"Bebas Neue", Impact, sans-serif' }}>
            Cosmic Kinetic Lyrics
          </h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
            24 fps · 9:16 · 21.5 soniyalik sahna. Birinchi ko‘rib chiqish: A/C fonlari va uchta matn effekti.
          </p>
        </div>
        <span className="rounded-full border border-[#2FB8B0]/35 bg-[#2FB8B0]/10 px-3 py-1 text-[10px] font-medium text-[#2FB8B0]">
          1-bosqich · Preview
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(220px,0.8fr)_minmax(0,1.2fr)] lg:items-start">
        <div className="flex flex-col items-center">
          <div className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-white/10 bg-[#03040a]" style={{ aspectRatio: "9 / 16" }}>
            <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-label="Cosmic Kinetic jonli sahna ko‘rinishi" />
            {renderError && (
              <div role="alert" className="absolute inset-0 grid place-items-center bg-[#03040a] p-4 text-center text-xs text-white/75">
                WebGL preview ochilmadi: {renderError}
              </div>
            )}
            <span className="pointer-events-none absolute left-2 top-2 rounded-md border border-white/10 bg-black/55 px-2 py-1 text-[9px] tracking-wide text-white/75">
              {background === "nebula" ? "A · NEBULA" : "C · TURQUOISE TUNNEL"}
            </span>
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/55 px-2 py-1 font-mono text-[9px] text-white/65">
              {String(frame).padStart(3, "0")} / 515
            </span>
          </div>
          <p className="mt-2 text-center text-[10px] text-muted-foreground">
            Harf va so‘zlar alohida 3D obyekt sifatida animatsiyalanadi.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Qo‘shiq</h3>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {audioLoading ? "Audio yuklanmoqda va matn aniqlanmoqda…" : audioName || "Audio yuklang; matn avtomatik aniqlanadi"}
                </p>
              </div>
              <Music2 className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" />
            </div>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,video/mp4,video/webm,video/quicktime,.mp3,.m4a,.wav,.ogg,.aac,.flac,.mp4,.mov,.webm"
              className="sr-only"
              aria-label="Cosmic Kinetic Lyrics uchun audio yuklang"
              disabled={audioLoading}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void chooseAudio(file);
              }}
            />
            <button
              type="button"
              disabled={audioLoading}
              onClick={() => audioInputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent disabled:opacity-50"
            >
              <UploadCloud className="size-3.5" aria-hidden="true" />
              {audioName ? "Audio almashtirish" : "Audio tanlash"}
            </button>
            {audioError && <p role="alert" className="mt-2 text-xs text-destructive">{audioError}</p>}
          </section>

          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">Rasm yoki video qatlam</h3>
                <p className="mt-1 truncate text-xs text-muted-foreground">{media?.fileName ?? "Ixtiyoriy · sahna ortida ko‘rsatiladi"}</p>
              </div>
              {media?.kind === "video" ? <Film className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" /> : <ImagePlus className="size-4 shrink-0 text-[#2FB8B0]" aria-hidden="true" />}
            </div>
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              aria-label="Ixtiyoriy rasm yoki video qatlamini tanlang"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) chooseVisualMedia(file);
              }}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent"
              >
                <UploadCloud className="size-3.5" aria-hidden="true" />
                {media ? "Faylni almashtirish" : "Rasm/video tanlash"}
              </button>
              {media && (
                <button
                  type="button"
                  onClick={removeVisualMedia}
                  className="rounded-lg border border-border px-3 py-2 text-xs font-medium transition hover:bg-accent"
                >
                  Olib tashlash
                </button>
              )}
            </div>
            {mediaError && <p role="alert" className="mt-2 text-xs text-destructive">{mediaError}</p>}
          </section>

          <label className="rounded-xl border border-border bg-background/35 p-3">
            <span className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>Matn</span>
              <span className="text-[10px] font-normal text-muted-foreground">tahrirlash mumkin</span>
            </span>
            <textarea
              value={lyrics}
              rows={3}
              maxLength={700}
              onChange={(event) => setLyrics(event.currentTarget.value)}
              placeholder="Audio matni shu yerda paydo bo‘ladi…"
              className="mt-2 w-full resize-y rounded-lg border border-border bg-background/70 px-3 py-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="mt-1 block text-[10px] text-muted-foreground">
              {timedWords.length ? "Tayming saqlanadi; preview’da bir vaqtda bitta so‘z ko‘rinadi." : "Matn kiriting yoki audio yuklab avtomatik aniqlating."}
            </span>
          </label>

          <fieldset className="rounded-xl border border-border bg-background/35 p-3">
            <legend className="px-1 text-xs font-semibold">Fon</legend>
            <div className="grid grid-cols-2 gap-2">
              {backgroundOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={background === option.id}
                  onClick={() => setBackground(option.id)}
                  className={cn(
                    "min-h-10 rounded-lg border px-2 py-2 text-xs font-medium transition",
                    background === option.id
                      ? "border-[#2FB8B0] bg-[#2FB8B0]/10 text-[#2FB8B0]"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-border bg-background/35 p-3">
            <legend className="px-1 text-xs font-semibold">So‘z effekti</legend>
            <div className="grid grid-cols-3 gap-2">
              {effectOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={effect === option.id}
                  onClick={() => setEffect(option.id)}
                  className={cn(
                    "rounded-lg border px-2 py-2 text-xs font-medium transition",
                    effect === option.id
                      ? "border-[#2FB8B0] bg-[#2FB8B0]/10 text-[#2FB8B0]"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <section className="rounded-xl border border-border bg-background/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold">Sahna vaqti</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {String(frame).padStart(3, "0")} / 515 · {(frame / COSMIC_FPS).toFixed(2)} s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={510}
              step={6}
              value={sampleFrame}
              aria-label="Har 6-kadrda sahnani tekshirish"
              onChange={(event) => seekPreview(Number(event.currentTarget.value))}
              className="mt-2 w-full accent-[#2FB8B0]"
            />
            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>0-kadr</span><span>Har 6 kadrda tekshiring</span><span>510</span>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => seekPreview(frame - 6)}
                aria-label="6 kadr orqaga"
                className="rounded-lg border border-border px-3 py-2 text-xs transition hover:bg-accent"
              >
                −6
              </button>
              <button
                type="button"
                onClick={() => void startPreview()}
                className="btn-primary flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold"
              >
                {isPreviewPlaying ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
                {isPreviewPlaying ? "To‘xtatish" : "Previewni ko‘rish"}
              </button>
              <button
                type="button"
                onClick={() => seekPreview(frame + 6)}
                aria-label="6 kadr oldinga"
                className="rounded-lg border border-border px-3 py-2 text-xs transition hover:bg-accent"
              >
                +6
              </button>
            </div>
            {referenceCue && (
              <div className="mt-3 rounded-lg border border-[#2FB8B0]/25 bg-[#2FB8B0]/5 px-3 py-2">
                <p className="text-xs font-medium text-[#2FB8B0]">Sahna spetsifikatsiyasi: {referenceCue.label}</p>
                {referenceCue.note && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{referenceCue.note}</p>}
              </div>
            )}
          </section>

          <p className="rounded-xl border border-[#6E1F1A]/35 bg-[#6E1F1A]/10 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
            Bu bosqichda jonli 3D preview bor. Qolgan fon va effektlar keyingi bosqichda, MP4 eksport esa undan keyin qo‘shiladi.
          </p>
        </div>
      </div>
    </section>
  );
}
