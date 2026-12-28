import * as THREE from "three";
import {
  COSMIC_COLORS,
  COSMIC_FPS,
  COSMIC_LAST_FRAME,
  COSMIC_PREVIEW_DURATION,
  easeInOutCubic,
  easeOutCubic,
  getActiveKineticWordIndex,
  getCosmicFrameState,
  getCosmicWordFitScale,
  scheduleCosmicEffects,
  seededUnit,
  type CosmicBackgroundId,
  type CosmicBackgroundSetting,
  type CosmicEffectId,
  type CosmicEffectSetting,
  type KineticWord,
} from "./cosmic-kinetic";

export const COSMIC_CAMERA_FOV = 46;
export const COSMIC_CAMERA_Z = 10;
const WORD_Z = 1.4;
const MEDIA_Z = -12;
const GLYPH_FONT = '700 220px "Bebas Neue", Impact, sans-serif';
const APOSTROPHES = new Set(["'", "’", "‘", "ʻ", "ʼ", "`"]);

export type CosmicMediaInput =
  | { kind: "image"; image: HTMLImageElement }
  | { kind: "video"; video: HTMLVideoElement };

export type CosmicStageSettings = {
  background: CosmicBackgroundSetting;
  effect: CosmicEffectSetting;
  watermark: boolean;
};

export type CosmicStage = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  setWords: (words: KineticWord[]) => void;
  setMedia: (media: CosmicMediaInput | null) => void;
  setSettings: (settings: CosmicStageSettings) => void;
  update: (frame: number) => void;
  dispose: () => void;
};

type LetterSprite = {
  sprite: THREE.Sprite;
  baseX: number;
  baseScaleX: number;
  baseScaleY: number;
  index: number;
};

type WordRig = {
  text: string;
  main: THREE.Group;
  ghost: THREE.Group;
  farGhost: THREE.Group;
  letters: LetterSprite[];
  baseWidth: number;
  fitScale: number;
};

function seeded(value: number): number {
  return seededUnit(value);
}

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

function createRadialTexture(inner: string, middle: string, outer: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(256, 256, 10, 256, 256, 250);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(0.55, middle);
    gradient.addColorStop(1, outer);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 512);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createInkSplashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, 512, 512);
    for (let index = 0; index < 14; index++) {
      const angle = seeded(index * 7 + 3) * Math.PI * 2;
      const distance = 70 + seeded(index * 11 + 5) * 150;
      const radius = 36 + seeded(index * 13 + 9) * 64;
      const x = 256 + Math.cos(angle) * distance;
      const y = 256 + Math.sin(angle) * distance;
      const blob = context.createRadialGradient(x, y, 4, x, y, radius);
      blob.addColorStop(0, "rgba(255,255,255,0.85)");
      blob.addColorStop(0.6, "rgba(255,255,255,0.35)");
      blob.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = blob;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    const core = context.createRadialGradient(256, 256, 12, 256, 256, 190);
    core.addColorStop(0, "rgba(255,255,255,0.95)");
    core.addColorStop(0.7, "rgba(255,255,255,0.3)");
    core.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = core;
    context.fillRect(0, 0, 512, 512);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createVignetteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 910;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(256, 420, 90, 256, 455, 620);
    gradient.addColorStop(0, "rgba(3,4,10,0.05)");
    gradient.addColorStop(0.62, "rgba(3,4,10,0.35)");
    gradient.addColorStop(1, "rgba(3,4,10,0.88)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 910);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGlyphTexture(character: string, color: string): { texture: THREE.CanvasTexture; width: number } {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 384;
  const context = canvas.getContext("2d");
  if (!context) {
    const texture = new THREE.CanvasTexture(canvas);
    texture.userData["width"] = 180;
    return { texture, width: 180 };
  }

  const glyph = APOSTROPHES.has(character) ? "’" : character;
  context.font = GLYPH_FONT;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.strokeStyle = "rgba(47,184,176,0.46)";
  context.lineWidth = 9;
  context.shadowColor = "rgba(47,184,176,0.52)";
  context.shadowBlur = 25;
  context.strokeText(glyph, canvas.width / 2, canvas.height / 2 + 8);
  context.shadowBlur = 0;
  context.fillStyle = color;
  context.fillText(glyph, canvas.width / 2, canvas.height / 2 + 8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const measured = Math.max(100, context.measureText(glyph).width);
  texture.userData["width"] = measured;
  return { texture, width: measured };
}

function createTextTexture(
  text: string,
  color: string,
  font: string,
  fontPixels: number,
  width: number,
  height: number,
): { texture: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, width, height);
    context.font = font.replace("{size}", String(fontPixels));
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineJoin = "round";
    context.shadowColor = "rgba(47,184,176,0.55)";
    context.shadowBlur = Math.max(8, fontPixels * 0.16);
    context.fillStyle = color;
    context.fillText(text, width / 2, height / 2 + fontPixels * 0.04);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: width / height };
}

function createWordGroup(
  text: string,
  color: string,
  textures: Map<string, THREE.CanvasTexture>,
): { group: THREE.Group; letters: LetterSprite[]; baseWidth: number } {
  const group = new THREE.Group();
  const glyphs = [...text.toLocaleUpperCase()];
  const measured: { character: string; width: number; texture: THREE.CanvasTexture | null }[] = [];
  let totalWidth = 0;

  for (const character of glyphs) {
    if (/\s/u.test(character)) {
      measured.push({ character, width: 0, texture: null });
      totalWidth += 0.34;
      continue;
    }
    const key = `${color}:${character}`;
    let texture = textures.get(key);
    let glyphWidth = 300;
    if (!texture) {
      const glyph = createGlyphTexture(character, color);
      texture = glyph.texture;
      glyphWidth = glyph.width;
      textures.set(key, texture);
    } else {
      glyphWidth = Number(texture.userData["width"] ?? 300);
    }
    measured.push({ character, width: glyphWidth, texture });
    totalWidth += (glyphWidth / 220) * 0.86 + 0.045;
  }

  const letters: LetterSprite[] = [];
  let cursor = -totalWidth / 2;
  let letterIndex = 0;
  for (const glyph of measured) {
    const isSpace = /\s/u.test(glyph.character);
    const width = isSpace ? 0.34 : Math.max(0.42, (glyph.width / 220) * 0.86);
    if (!isSpace && glyph.texture) {
      const material = new THREE.SpriteMaterial({
        map: glyph.texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(material);
      const x = cursor + width / 2;
      sprite.position.x = x;
      sprite.scale.set(width, 1.48, 1);
      sprite.userData["baseX"] = x;
      sprite.userData["baseScaleX"] = width;
      sprite.userData["baseScaleY"] = 1.48;
      group.add(sprite);
      letters.push({
        sprite,
        baseX: x,
        baseScaleX: width,
        baseScaleY: 1.48,
        index: letterIndex,
      });
      letterIndex += 1;
    }
    cursor += width + (isSpace ? 0 : 0.045);
  }

  return { group, letters, baseWidth: Math.max(totalWidth, 1) };
}

function disposeGroup(group: THREE.Group): void {
  group.traverse((object) => {
    if (object instanceof THREE.Sprite) object.material.dispose();
  });
}

function setGroupOpacity(group: THREE.Group, opacity: number): void {
  group.traverse((object) => {
    if (object instanceof THREE.Sprite) object.material.opacity = opacity;
  });
}

function resetLetter(sprite: THREE.Sprite): void {
  const baseX = Number(sprite.userData["baseX"] ?? 0);
  const baseScaleX = Number(sprite.userData["baseScaleX"] ?? 1);
  const baseScaleY = Number(sprite.userData["baseScaleY"] ?? 1);
  sprite.position.set(baseX, 0, 0);
  sprite.scale.set(baseScaleX, baseScaleY, 1);
  sprite.material.rotation = 0;
  sprite.material.opacity = 1;
  sprite.visible = true;
}

function resetRig(rig: WordRig): void {
  for (const layer of [rig.main, rig.ghost, rig.farGhost]) {
    layer.visible = false;
    layer.position.set(0, 0, 0);
    layer.rotation.set(0, 0, 0);
    layer.scale.setScalar(1);
  }
  for (const letter of rig.letters) resetLetter(letter.sprite);
}

function hideRig(rig: WordRig): void {
  rig.main.visible = false;
  rig.ghost.visible = false;
  rig.farGhost.visible = false;
}

const BACKGROUND_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uMode;
uniform vec3 uBlack;
uniform vec3 uCream;
uniform vec3 uTurquoise;
uniform vec3 uRed;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p = p * 2.02 + vec2(13.7, 7.1);
    amplitude *= 0.5;
  }
  return value;
}
void main() {
  vec2 p = (vUv - 0.5) * vec2(0.5625, 1.0);
  float t = uTime;
  if (uMode < 0.5) {
    vec2 q = p * 3.2;
    vec2 warp = vec2(fbm(q + vec2(0.0, t * 0.18)), fbm(q + vec2(5.2, 1.3 - t * 0.14)));
    float smoke = fbm(q * 1.7 + warp * 2.4 + vec2(0.0, t * 0.08));
    float ink = smoothstep(0.32, 0.78, smoke);
    vec3 color = mix(uBlack, uRed * 0.85, smoothstep(0.2, 0.85, fbm(q * 1.1 + warp)));
    color = mix(color, uCream, ink * 0.42);
    color = mix(color, uTurquoise * 0.55, smoothstep(0.55, 0.95, fbm(q * 2.3 - warp)) * 0.35);
    gl_FragColor = vec4(color, 1.0);
  } else if (uMode < 1.5) {
    float band = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float y = p.y + 0.35 - fi * 0.22 + sin(p.x * (5.0 + fi * 2.0) + t * (0.5 + fi * 0.2)) * 0.08;
      band += exp(-abs(y) * 14.0) * (0.45 - fi * 0.09);
    }
    vec3 color = uBlack;
    color += uTurquoise * band * 0.75;
    color += uCream * band * 0.18;
    color += uRed * smoothstep(0.55, 1.0, vUv.y) * 0.25;
    gl_FragColor = vec4(color, 1.0);
  } else {
    vec2 q = p * 2.4;
    float w1 = fbm(q + vec2(t * 0.12, 0.0));
    float w2 = fbm(q * 1.3 + vec2(0.0, t * 0.15) + w1 * 1.8);
    float chrome = sin((p.y + w2 * 0.8 + w1 * 0.35) * 26.0);
    float sheen = smoothstep(-0.2, 1.0, chrome);
    vec3 color = mix(uBlack, uCream * 0.8, sheen * 0.75);
    color = mix(color, uTurquoise, smoothstep(0.6, 1.0, sheen) * 0.35);
    color = mix(color, uRed * 0.9, smoothstep(0.75, 1.0, w2) * 0.28);
    gl_FragColor = vec4(color, 1.0);
  }
}
`;

const BACKGROUND_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

type LightLoop = {
  mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  radius: number;
  speed: number;
  phase: number;
  tilt: number;
};

type BrandFlashSprite = {
  text: string;
  color: string;
  sprite: THREE.Sprite;
};

export function createCosmicStage(): CosmicStage {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COSMIC_COLORS.black);
  const camera = new THREE.PerspectiveCamera(COSMIC_CAMERA_FOV, 9 / 16, 0.1, 140);
  camera.position.set(0, 0, COSMIC_CAMERA_Z);
  camera.lookAt(0, 0, -3);
  scene.add(camera);

  const glyphTextures = new Map<string, THREE.CanvasTexture>();
  const disposableTextures: THREE.Texture[] = [];

  const nebulaTexture = createNebulaTexture();
  const inkTexture = createInkSplashTexture();
  const glowTexture = createRadialTexture(
    "rgba(238,232,216,0.95)",
    "rgba(47,184,176,0.42)",
    "rgba(3,4,10,0)",
  );
  const vignetteTexture = createVignetteTexture();
  disposableTextures.push(nebulaTexture, inkTexture, glowTexture, vignetteTexture);

  const nebulaMaterial = new THREE.MeshBasicMaterial({
    map: nebulaTexture,
    depthWrite: false,
    toneMapped: false,
  });
  const nebula = new THREE.Mesh(new THREE.PlaneGeometry(25, 44), nebulaMaterial);
  nebula.position.set(0, 0, -22);
  nebula.renderOrder = 0;
  scene.add(nebula);

  const shaderMaterial = new THREE.ShaderMaterial({
    vertexShader: BACKGROUND_VERTEX,
    fragmentShader: BACKGROUND_FRAGMENT,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: { value: 0 },
      uMode: { value: 0 },
      uBlack: { value: new THREE.Color(COSMIC_COLORS.black) },
      uCream: { value: new THREE.Color(COSMIC_COLORS.white) },
      uTurquoise: { value: new THREE.Color(COSMIC_COLORS.turquoise) },
      uRed: { value: new THREE.Color(COSMIC_COLORS.red) },
    },
  });
  const shaderMesh = new THREE.Mesh(new THREE.PlaneGeometry(36, 64), shaderMaterial);
  shaderMesh.position.set(0, 0, -24);
  shaderMesh.renderOrder = 1;
  scene.add(shaderMesh);

  const starCount = 620;
  const starPositions = new Float32Array(starCount * 3);
  const starSeed = { value: 0x4a31c2 };
  const nextStar = () => {
    starSeed.value = (starSeed.value * 1664525 + 1013904223) >>> 0;
    return starSeed.value / 0x1_0000_0000;
  };
  for (let index = 0; index < starCount; index++) {
    starPositions[index * 3] = (nextStar() - 0.5) * 24;
    starPositions[index * 3 + 1] = (nextStar() - 0.5) * 40;
    starPositions[index * 3 + 2] = -nextStar() * 36;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: COSMIC_COLORS.white,
    size: 0.05,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.renderOrder = 2;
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
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.35 + (index % 5) * 0.09, 0.025, 8, 96),
      ringMaterial,
    );
    ring.position.z = -index * 1.16;
    tunnel.add(ring);
    rings.push(ring);
  }
  tunnel.renderOrder = 3;
  scene.add(tunnel);

  const lightLoops = new THREE.Group();
  const lightLoopItems: LightLoop[] = [];
  for (let index = 0; index < 12; index++) {
    const material = new THREE.MeshBasicMaterial({
      color: index % 3 === 0 ? COSMIC_COLORS.white : "#fff7ea",
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const loop = new THREE.Mesh(
      new THREE.TorusGeometry(1.1 + (index % 4) * 0.3, 0.028 + (index % 3) * 0.012, 8, 120),
      material,
    );
    lightLoops.add(loop);
    lightLoopItems.push({
      mesh: loop,
      radius: 1.5 + (index % 4) * 0.72,
      speed: 0.22 + (index % 5) * 0.06,
      phase: index * 1.37,
      tilt: 0.5 + (index % 3) * 0.45,
    });
  }
  lightLoops.renderOrder = 3;
  scene.add(lightLoops);

  const mediaMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mediaPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mediaMaterial);
  mediaPlane.position.set(0, 0, MEDIA_Z);
  mediaPlane.renderOrder = 2;
  mediaPlane.visible = false;
  scene.add(mediaPlane);

  const vignetteMaterial = new THREE.MeshBasicMaterial({
    map: vignetteTexture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const vignette = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), vignetteMaterial);
  vignette.position.set(0, 0, MEDIA_Z + 0.4);
  vignette.renderOrder = 3;
  vignette.visible = false;
  scene.add(vignette);

  const inkSplashMaterial = new THREE.MeshBasicMaterial({
    map: inkTexture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    color: COSMIC_COLORS.turquoise,
  });
  const inkSplash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), inkSplashMaterial);
  inkSplash.position.set(0, 0, WORD_Z - 0.35);
  inkSplash.renderOrder = 6;
  inkSplash.visible = false;
  scene.add(inkSplash);

  const glowHaloMaterial = new THREE.MeshBasicMaterial({
    map: glowTexture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const glowHalo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glowHaloMaterial);
  glowHalo.position.set(0, 0, WORD_Z - 0.3);
  glowHalo.renderOrder = 5;
  glowHalo.visible = false;
  scene.add(glowHalo);

  // Overlay objects live in camera space so they always cover the 9:16 frame.
  const flashMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const flashPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flashMaterial);
  flashPlane.scale.set(0.52, 0.94, 1);
  flashPlane.position.set(0, 0, -1);
  flashPlane.renderOrder = 50;
  flashPlane.visible = false;
  camera.add(flashPlane);

  const brandTextures: THREE.CanvasTexture[] = [];
  const brandSprites: BrandFlashSprite[] = [];
  const brandDefinitions: { text: string; color: string }[] = [
    { text: "JUSTCUP", color: COSMIC_COLORS.white },
    { text: "COSMIC", color: COSMIC_COLORS.turquoise },
    { text: "JUSTCUP", color: COSMIC_COLORS.turquoise },
    { text: "COSMIC", color: COSMIC_COLORS.white },
  ];
  brandDefinitions.forEach((definition) => {
    const { texture, aspect } = createTextTexture(
      definition.text,
      definition.color,
      '700 {size}px "Bebas Neue", Impact, sans-serif',
      190,
      1024,
      256,
    );
    brandTextures.push(texture);
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(0, 0, -1.4);
    sprite.scale.set(0.56, 0.56 / aspect, 1);
    sprite.renderOrder = 60;
    sprite.visible = false;
    camera.add(sprite);
    brandSprites.push({ text: definition.text, color: definition.color, sprite });
  });

  const watermark = createTextTexture(
    "JustCup",
    COSMIC_COLORS.turquoise,
    '400 {size}px "Yellowtail", cursive',
    150,
    512,
    256,
  );
  disposableTextures.push(watermark.texture);
  const watermarkMaterial = new THREE.SpriteMaterial({
    map: watermark.texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    opacity: 0,
  });
  const watermarkSprite = new THREE.Sprite(watermarkMaterial);
  const watermarkWidth = 0.3;
  watermarkSprite.scale.set(watermarkWidth, watermarkWidth / watermark.aspect, 1);
  watermarkSprite.position.set(0.13, -0.4, -1.2);
  watermarkSprite.renderOrder = 55;
  watermarkSprite.visible = false;
  camera.add(watermarkSprite);

  const blackoutMaterial = new THREE.MeshBasicMaterial({
    color: "#000000",
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const blackoutPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blackoutMaterial);
  blackoutPlane.scale.set(0.52, 0.94, 1);
  blackoutPlane.position.set(0, 0, -0.95);
  blackoutPlane.renderOrder = 70;
  blackoutPlane.visible = false;
  camera.add(blackoutPlane);

  let words: KineticWord[] = [];
  let schedule = scheduleCosmicEffects([]);
  let rigs: WordRig[] = [];
  let settings: CosmicStageSettings = { background: "auto", effect: "auto", watermark: false };
  let mediaTexture: THREE.Texture | null = null;
  let mediaVideo: HTMLVideoElement | null = null;
  let mediaAspect = 9 / 16;

  function mediaCoverSize(aspect: number): { width: number; height: number } {
    const distance = COSMIC_CAMERA_Z - MEDIA_Z;
    const viewHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(COSMIC_CAMERA_FOV / 2));
    const viewWidth = viewHeight * (9 / 16);
    if (aspect >= 9 / 16) return { width: viewHeight * aspect, height: viewHeight };
    return { width: viewWidth, height: viewWidth / aspect };
  }

  function refreshWordRigs(nextWords: KineticWord[]): void {
    words = nextWords;
    schedule = scheduleCosmicEffects(words);
    for (const rig of rigs) {
      disposeGroup(rig.main);
      disposeGroup(rig.ghost);
      disposeGroup(rig.farGhost);
      scene.remove(rig.main, rig.ghost, rig.farGhost);
    }
    rigs = words.map((word) => {
      const main = createWordGroup(word.text, COSMIC_COLORS.white, glyphTextures);
      const ghost = createWordGroup(word.text, COSMIC_COLORS.turquoise, glyphTextures);
      const farGhost = createWordGroup(word.text, COSMIC_COLORS.red, glyphTextures);
      ghost.group.traverse((object) => {
        if (object instanceof THREE.Sprite) object.material.blending = THREE.AdditiveBlending;
      });
      farGhost.group.traverse((object) => {
        if (object instanceof THREE.Sprite) object.material.blending = THREE.AdditiveBlending;
      });
      scene.add(farGhost.group, ghost.group, main.group);
      const fitScale = Math.min(
        getCosmicWordFitScale(word.text),
        5.9 / Math.max(1, main.baseWidth),
      );
      return {
        text: word.text,
        main: main.group,
        ghost: ghost.group,
        farGhost: farGhost.group,
        letters: main.letters,
        baseWidth: main.baseWidth,
        fitScale,
      };
    });
  }

  function placeLetterFx(
    rig: WordRig,
    effect: CosmicEffectId,
    intro: number,
    whole: number,
    time: number,
    wordIndex: number,
  ): void {
    const fit = rig.fitScale;
    const letters = rig.letters;
    const count = letters.length;
    if (effect === "drop-in") {
      rig.main.visible = true;
      rig.main.position.set(0, (1 - intro) * 3.4, WORD_Z);
      rig.main.scale.setScalar(fit * (0.78 + intro * 0.22));
      rig.main.rotation.z = (1 - intro) * -0.1;
      setGroupOpacity(rig.main, intro);
      return;
    }
    if (effect === "ghost-zoom") {
      const zoom = 2.15 - intro * 1.15;
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit * zoom);
      setGroupOpacity(rig.main, 0.48 + intro * 0.52);
      rig.ghost.visible = true;
      rig.ghost.position.set(0.13, 0, WORD_Z - 0.58);
      rig.ghost.scale.setScalar(fit * zoom * 1.18);
      setGroupOpacity(rig.ghost, 0.28 * (1 - intro) + 0.08);
      rig.farGhost.visible = true;
      rig.farGhost.position.set(-0.18, 0, WORD_Z - 1.12);
      rig.farGhost.scale.setScalar(fit * zoom * 1.42);
      setGroupOpacity(rig.farGhost, 0.18 * (1 - intro));
      return;
    }
    if (effect === "giant-pass") {
      const pass = easeInOutCubic(whole);
      const x = -8.4 + pass * 16.8;
      rig.main.visible = true;
      rig.main.position.set(x, Math.sin(whole * Math.PI) * 0.4, WORD_Z - 0.2);
      rig.main.scale.setScalar(fit * (3.2 - whole * 0.8));
      rig.main.rotation.z = -0.1 + whole * 0.2;
      const edgeFade = Math.min(1, whole * 9, (1 - whole) * 9);
      setGroupOpacity(rig.main, Math.max(0, edgeFade));
      rig.ghost.visible = true;
      rig.ghost.position.set(x - 1.1, Math.sin(whole * Math.PI) * 0.4, WORD_Z - 0.9);
      rig.ghost.scale.setScalar(fit * (3.1 - whole * 0.8));
      setGroupOpacity(rig.ghost, Math.max(0, edgeFade) * 0.22);
      return;
    }
    if (effect === "ink-reveal") {
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit);
      for (const letter of letters) {
        const span = Math.max(1, count - 1);
        const local = Math.max(0, Math.min(1, (intro * (span + 0.6) - letter.index) / 0.6));
        const eased = easeOutCubic(local);
        letter.sprite.visible = local > 0.001;
        letter.sprite.position.set(letter.baseX, (1 - eased) * -0.18, 0);
        letter.sprite.scale.set(
          letter.baseScaleX * (0.55 + eased * 0.45),
          letter.baseScaleY * (0.2 + eased * 0.8),
          1,
        );
        letter.sprite.material.opacity = Math.min(1, local * 1.4);
      }
      if (intro < 0.95) {
        inkSplash.visible = true;
        inkSplash.position.set(0, 0, WORD_Z - 0.45);
        inkSplash.rotation.z = wordIndex * 1.7 + whole * 0.6;
        inkSplash.scale.setScalar(fit * (0.6 + intro * 2.8));
        inkSplashMaterial.color.set(wordIndex % 2 === 0 ? COSMIC_COLORS.turquoise : COSMIC_COLORS.red);
        inkSplashMaterial.opacity = 0.7 * (1 - intro);
      }
      return;
    }
    if (effect === "through-letter") {
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      if (intro < 0.5) {
        const zoom = intro / 0.5;
        const middle = Math.floor(count / 2);
        rig.main.scale.setScalar(fit);
        for (const letter of letters) {
          if (letter.index === middle) {
            const scale = 1 + zoom * 4.6;
            letter.sprite.position.set(letter.baseX * (1 - zoom * 0.6), 0, zoom * 3.2);
            letter.sprite.scale.set(
              letter.baseScaleX * scale,
              letter.baseScaleY * scale,
              1,
            );
            letter.sprite.material.opacity = 1 - zoom * 0.85;
          } else {
            letter.sprite.material.opacity = Math.max(0, 0.5 * (1 - zoom));
          }
        }
      } else {
        const assemble = easeOutCubic((intro - 0.5) / 0.5);
        rig.main.scale.setScalar(fit * (1.35 - assemble * 0.35));
        rig.main.rotation.z = (1 - assemble) * 0.08;
        setGroupOpacity(rig.main, assemble);
      }
      return;
    }
    if (effect === "letter-by-letter") {
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit);
      for (const letter of letters) {
        const local = Math.max(0, Math.min(1, intro * (count + 1.2) - letter.index));
        const eased = easeOutCubic(local);
        letter.sprite.visible = local > 0.001;
        letter.sprite.position.set(letter.baseX, (1 - eased) * 0.28, 0);
        const pop = 0.35 + eased * 0.75 - Math.sin(local * Math.PI) * 0.14;
        letter.sprite.scale.set(letter.baseScaleX * (0.7 + eased * 0.3), letter.baseScaleY * pop, 1);
        letter.sprite.material.opacity = Math.min(1, local * 1.6);
      }
      return;
    }
    if (effect === "scatter") {
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit);
      for (const letter of letters) {
        const seed = (wordIndex + 1) * 131 + letter.index * 17;
        const dx = (seeded(seed) - 0.5) * 7.4;
        const dy = (seeded(seed + 1) - 0.5) * 9.6;
        const spin = (seeded(seed + 2) - 0.5) * 4.4;
        const eased = easeOutCubic(intro);
        letter.sprite.position.set(
          letter.baseX + dx * (1 - eased),
          dy * (1 - eased),
          0.25 * (1 - eased),
        );
        letter.sprite.material.rotation = spin * (1 - eased);
        letter.sprite.material.opacity = Math.min(1, intro * 2.4);
      }
      return;
    }
    if (effect === "echo-tunnel") {
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit * (0.92 + intro * 0.08));
      setGroupOpacity(rig.main, 1);
      const pulse = 0.6 + 0.4 * Math.sin(time * 6);
      const echoZ = WORD_Z - 2.2 - whole * 2.6;
      rig.ghost.visible = true;
      rig.ghost.position.set(0, 0, echoZ);
      rig.ghost.scale.setScalar(fit * (1 + (WORD_Z - echoZ) * 0.22));
      setGroupOpacity(rig.ghost, 0.5 * (1 - whole * 0.35) * pulse);
      const farZ = WORD_Z - 5.5 - whole * 3;
      rig.farGhost.visible = true;
      rig.farGhost.position.set(0, 0, farZ);
      rig.farGhost.scale.setScalar(fit * (1 + (WORD_Z - farZ) * 0.2));
      setGroupOpacity(rig.farGhost, 0.3 * (1 - whole * 0.4));
      return;
    }
    if (effect === "glow-pulse") {
      const pulse = 1 + Math.sin(time * 11) * 0.055 + intro * 0.05;
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z);
      rig.main.scale.setScalar(fit * pulse);
      setGroupOpacity(rig.main, 1);
      rig.ghost.visible = true;
      rig.ghost.position.set(0, 0, WORD_Z - 0.5);
      rig.ghost.scale.setScalar(fit * pulse * 1.14);
      setGroupOpacity(rig.ghost, 0.35 + 0.25 * Math.sin(time * 11 + 1.2));
      rig.farGhost.visible = true;
      rig.farGhost.position.set(0, 0, WORD_Z - 1);
      rig.farGhost.scale.setScalar(fit * pulse * 1.3);
      setGroupOpacity(rig.farGhost, 0.18);
      glowHalo.visible = true;
      glowHalo.position.set(0, 0, WORD_Z - 0.32);
      glowHalo.scale.set(
        Math.max(1.2, rig.baseWidth * fit * 1.2),
        Math.max(1.5, 2.6 * fit),
        1,
      );
      glowHaloMaterial.opacity = 0.34 + 0.2 * Math.sin(time * 11);
      return;
    }
    if (effect === "outro") {
      const drift = easeOutCubic(whole);
      rig.main.visible = true;
      rig.main.position.set(0, 0, WORD_Z + drift * 3.2);
      rig.main.scale.setScalar(fit * (1 - drift * 0.18));
      rig.main.rotation.z = drift * 0.14;
      setGroupOpacity(rig.main, 1 - drift * 0.78);
      rig.ghost.visible = true;
      rig.ghost.position.set(0, 0, WORD_Z + drift * 2);
      rig.ghost.scale.setScalar(fit * (1 - drift * 0.1));
      setGroupOpacity(rig.ghost, 0.25 * (1 - drift));
      return;
    }
    // stack (the current word, with earlier words drawn by the caller)
    rig.main.visible = true;
    rig.main.position.set(0, 0, WORD_Z);
    rig.main.scale.setScalar(fit * (0.94 + intro * 0.06));
    setGroupOpacity(rig.main, 0.55 + 0.45 * intro);
  }

  function updateWords(time: number, state: ReturnType<typeof getCosmicFrameState>): void {
    const activeIndex = state.activeWordIndex;
    const effect = state.effect;
    const intro = easeOutCubic(state.introProgress);
    const whole = state.wordProgress;
    const runStart = state.runStartIndex;
    const runEnd = state.runEndIndex;
    const runCount = Math.max(1, runEnd - runStart + 1);
    const runCenter = (runStart + runEnd) / 2;
    const columnWidth = 4.15 / runCount;

    rigs.forEach((rig, index) => {
      resetRig(rig);
      if (activeIndex < 0) return;
      const age = activeIndex - index;
      const isCurrent = age === 0;
      const isStacked = effect === "stack" && age > 0 && age < 3;
      const isSide = effect === "side-by-side" && index >= runStart && index <= runEnd;
      if (!isCurrent && !isStacked && !isSide) return;

      if (isCurrent) {
        placeLetterFx(rig, effect, intro, whole, time, index);
        return;
      }

      if (isStacked) {
        rig.main.visible = true;
        rig.main.position.set(0, -age * 1.45, WORD_Z - age * 0.35);
        rig.main.scale.setScalar(rig.fitScale * (1 - age * 0.14));
        setGroupOpacity(rig.main, 0.44 / age);
        return;
      }

      if (isSide) {
        const offset = index - runCenter;
        const columnScale = Math.min(rig.fitScale, (columnWidth * 0.9) / Math.max(1, rig.baseWidth));
        rig.main.visible = true;
        rig.main.position.set(offset * columnWidth, 0, WORD_Z);
        rig.main.scale.setScalar(columnScale);
        setGroupOpacity(rig.main, isCurrent ? 1 : 0.72);
      }
    });
  }

  function updateBackgrounds(background: CosmicBackgroundId, time: number): void {
    nebula.visible = background === "nebula";
    shaderMesh.visible =
      background === "ink-smoke" ||
      background === "star-aurora" ||
      background === "liquid-chrome";
    tunnel.visible = background === "turquoise-tunnel";
    lightLoops.visible = background === "light-loops";
    const mediaVisible = background === "user-media" && mediaTexture !== null;
    mediaPlane.visible = mediaVisible;
    vignette.visible = mediaVisible;
    stars.visible =
      background === "nebula" ||
      background === "star-aurora" ||
      background === "turquoise-tunnel" ||
      background === "light-loops";

    nebula.scale.setScalar(1 + Math.sin(time * 0.18) * 0.02);
    nebula.rotation.z = Math.sin(time * 0.1) * 0.01;

    const uniforms = shaderMaterial.uniforms;
    if (uniforms["uTime"]) uniforms["uTime"].value = time;
    if (uniforms["uMode"]) {
      uniforms["uMode"].value = background === "ink-smoke" ? 0 : background === "star-aurora" ? 1 : 2;
    }

    starMaterial.opacity = background === "star-aurora" ? 1 : 0.68;
    starMaterial.size = background === "star-aurora" ? 0.07 : 0.05;
    stars.rotation.z = time * 0.006;
    stars.position.y = Math.sin(time * 0.12) * 0.22;

    if (tunnel.visible) {
      rings.forEach((ring, index) => {
        const depth = (index * 1.16 + time * 2.8) % 22;
        ring.position.z = -depth;
        ring.rotation.z = time * 0.035 + index * 0.025;
        ring.scale.setScalar(0.82 + depth * 0.012);
      });
    }

    if (lightLoops.visible) {
      for (const loop of lightLoopItems) {
        const angle = time * loop.speed + loop.phase;
        loop.mesh.position.set(
          Math.cos(angle) * loop.radius * 0.72,
          Math.sin(angle * 1.3) * loop.radius * 0.9,
          -1.4 - ((loop.phase * 7) % 5) * 0.55,
        );
        loop.mesh.rotation.set(angle * loop.tilt, angle * 0.8, loop.phase);
        const breathe = 0.5 + 0.5 * Math.sin(time * 1.7 + loop.phase);
        loop.mesh.material.opacity = 0.2 + 0.45 * breathe;
        const scale = 0.85 + ((loop.phase * 3) % 3) * 0.22;
        loop.mesh.scale.setScalar(scale);
      }
    }

    if (mediaTexture instanceof THREE.VideoTexture) {
      const video = mediaVideo;
      if (video && video.readyState >= 2) {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const nextAspect = video.videoWidth / video.videoHeight;
          if (Math.abs(nextAspect - mediaAspect) > 0.001) {
            mediaAspect = nextAspect;
            const size = mediaCoverSize(mediaAspect);
            mediaPlane.scale.set(size.width, size.height, 1);
            vignette.scale.set(size.width, size.height, 1);
          }
        }
        mediaTexture.needsUpdate = true;
      }
    }
  }

  function updateOverlays(state: ReturnType<typeof getCosmicFrameState>): void {
    flashPlane.visible = state.flash > 0.01;
    flashMaterial.opacity = state.flash * 0.55;

    for (const brand of brandSprites) {
      const active =
        state.brandFlash !== null &&
        state.brandFlash.text === brand.text &&
        state.brandFlash.color === brand.color;
      brand.sprite.visible = active && state.blackoutOpacity < 1;
      if (active && state.brandFlash) {
        brand.sprite.material.opacity = state.brandFlash.opacity;
      }
    }

    watermarkSprite.visible = state.watermarkOpacity > 0.01 && state.blackoutOpacity < 1;
    watermarkMaterial.opacity = state.watermarkOpacity;

    blackoutPlane.visible = state.blackoutOpacity > 0.01;
    blackoutMaterial.opacity = state.blackoutOpacity;
  }

  return {
    scene,
    camera,
    setWords(nextWords: KineticWord[]) {
      refreshWordRigs(nextWords);
    },
    setMedia(input: CosmicMediaInput | null) {
      if (mediaTexture) {
        mediaMaterial.map = null;
        mediaMaterial.needsUpdate = true;
        mediaTexture.dispose();
        mediaTexture = null;
        mediaVideo = null;
      }
      if (!input) {
        mediaPlane.visible = false;
        vignette.visible = false;
        return;
      }
      if (input.kind === "image") {
        const texture = new THREE.Texture(input.image);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        mediaTexture = texture;
        mediaAspect =
          input.image.naturalWidth > 0 && input.image.naturalHeight > 0
            ? input.image.naturalWidth / input.image.naturalHeight
            : 9 / 16;
      } else {
        const video = input.video;
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        const texture = new THREE.VideoTexture(video);
        texture.colorSpace = THREE.SRGBColorSpace;
        mediaTexture = texture;
        mediaVideo = video;
        mediaAspect =
          video.videoWidth > 0 && video.videoHeight > 0
            ? video.videoWidth / video.videoHeight
            : 9 / 16;
      }
      mediaMaterial.map = mediaTexture;
      mediaMaterial.needsUpdate = true;
      const size = mediaCoverSize(mediaAspect);
      mediaPlane.scale.set(size.width, size.height, 1);
      vignette.scale.set(size.width, size.height, 1);
    },
    setSettings(nextSettings: CosmicStageSettings) {
      settings = nextSettings;
    },
    update(frame: number) {
      const safeFrame = Math.max(0, Math.min(COSMIC_LAST_FRAME, Math.round(frame)));
      const time = safeFrame / COSMIC_FPS;
      const state = getCosmicFrameState(safeFrame, {
        words,
        effectSchedule: schedule,
        background: settings.background,
        effect: settings.effect,
        watermark: settings.watermark,
        hasMedia: mediaTexture !== null,
      });

      camera.position.x = Math.sin(time * 0.28) * 0.12;
      camera.position.y = Math.cos(time * 0.21) * 0.08;
      camera.lookAt(0, 0, -3);

      inkSplash.visible = false;
      glowHalo.visible = false;

      updateBackgrounds(state.background, time);
      updateWords(time, state);
      updateOverlays(state);
    },
    dispose() {
      for (const rig of rigs) {
        disposeGroup(rig.main);
        disposeGroup(rig.ghost);
        disposeGroup(rig.farGhost);
      }
      rigs = [];
      if (mediaTexture) {
        mediaTexture.dispose();
        mediaTexture = null;
      }
      mediaVideo?.pause();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
        const material = "material" in object ? object.material : null;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else if (material instanceof THREE.Material) material.dispose();
      });
      disposableTextures.forEach((texture) => texture.dispose());
      brandTextures.forEach((texture) => texture.dispose());
      glyphTextures.forEach((texture) => texture.dispose());
      glyphTextures.clear();
    },
  };
}

export function getCosmicPreviewTime(frame: number): number {
  return Math.max(0, Math.min(COSMIC_LAST_FRAME, frame)) / COSMIC_FPS;
}

export function getCosmicStageDuration(): number {
  return COSMIC_PREVIEW_DURATION;
}

export function getCosmicPlaybackFrame(words: KineticWord[], time: number): number {
  const index = getActiveKineticWordIndex(words, time);
  return index >= 0 ? index : -1;
}
