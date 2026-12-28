import { createProjectAssetDownloadUrl, removeProjectAsset } from "@/lib/media-storage.server";
import {
  deleteStudioProjectRecord,
  deleteStudioTextVideoRecord,
  getStudioProjectRecord,
  getStudioProjectRenderRecord,
  getStudioProjectVideoRecord,
  getStudioTextVideoRecord,
  listStudioProjectRecords,
  listStudioTextVideoRecords,
  saveStudioProjectRecord,
  saveStudioProjectRenderRecord,
  saveStudioTextVideoRecord,
} from "@/lib/database.server";
import {
  cleanupSavedProjectAssetsInputSchema,
  createProjectAssetInputSchema,
  saveRenderedProjectInputSchema,
  saveStudioProjectSchema,
  savedCodeLineSchema,
  isSavedSourceVideo,
  MAX_SAVED_RENDER_VIDEO_BYTES,
  savedProjectIdInputSchema,
  savedProjectSettingsSchema,
  saveTextVideoInputSchema,
  type SavedProjectSummary,
} from "./saved-projects";

const MAX_SAVED_SOURCE_BYTES = 300 * 1024 * 1024;
const MAX_SAVED_BACKGROUND_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_SAVED_BACKGROUND_VIDEO_BYTES = 49 * 1024 * 1024;

async function ownerKeyFor(ownerToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ownerToken));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isProjectAssetPath(
  path: string,
  ownerKey: string,
  id: string,
  asset: "audio" | "background" | "render",
): boolean {
  const prefix = `projects/${ownerKey}/${id}/${asset}-`;
  const suffix = path.startsWith(prefix) ? path.slice(prefix.length) : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(suffix);
}

async function cleanupProjectAssets(paths: Array<string | null | undefined>): Promise<void> {
  await Promise.all(
    [...new Set(paths.filter((path): path is string => Boolean(path)))].map(async (path) => {
      try {
        await removeProjectAsset(path);
      } catch (error) {
        console.warn("[storage] saved project cleanup failed", error);
      }
    }),
  );
}

function summaryOf(project: {
  id: string;
  title: string;
  source_file_name: string;
  background_file_name: string | null;
  render_file_name: string | null;
  render_size: number | null;
  updated_at: string;
}): SavedProjectSummary {
  return {
    kind: "song",
    id: project.id,
    title: project.title,
    sourceFileName: project.source_file_name,
    backgroundFileName: project.background_file_name,
    renderFileName: project.render_file_name,
    renderSize: project.render_size,
    updatedAt: project.updated_at,
  };
}

function validateSavedProjectAssetInput(input: unknown) {
  const data = createProjectAssetInputSchema.parse(input);
  const isSource = data.asset === "audio";
  const isRender = data.asset === "render";
  const validType = isSource
    ? data.contentType.startsWith("audio/") || data.contentType.startsWith("video/")
    : isRender
      ? data.kind === "video" && data.contentType === "video/mp4"
      : data.kind === "image"
        ? data.contentType.startsWith("image/")
        : data.contentType.startsWith("video/");
  if (!validType) throw new Error("Saqlanayotgan fayl turi noto‘g‘ri.");

  const sizeLimit = isSource
    ? MAX_SAVED_SOURCE_BYTES
    : isRender
      ? MAX_SAVED_RENDER_VIDEO_BYTES
      : data.kind === "image"
        ? MAX_SAVED_BACKGROUND_IMAGE_BYTES
        : MAX_SAVED_BACKGROUND_VIDEO_BYTES;
  if (data.size > sizeLimit) {
    throw new Error(
      isSource
        ? "Asl audio yoki video fayl 300 MB dan kichik bo‘lishi kerak."
        : isRender
          ? "Yaratilgan MP4 300 MB dan kichik bo‘lishi kerak."
          : data.kind === "image"
            ? "Fon rasmi 20 MB dan oshmasin."
            : "Fon videosi 49 MB dan kichik bo‘lishi kerak.",
    );
  }
  return data;
}

export async function createSavedProjectAssetPath(input: unknown): Promise<{ path: string }> {
  const data = validateSavedProjectAssetInput(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  return { path: `projects/${ownerKey}/${data.id}/${data.asset}-${crypto.randomUUID()}` };
}

export async function authorizeSavedProjectAssetUpload(
  path: string,
  input: unknown,
): Promise<{ contentType: string; size: number }> {
  const data = validateSavedProjectAssetInput(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!isProjectAssetPath(path, ownerKey, data.id, data.asset)) {
    throw new Error("Loyiha fayli kutubxonaga tegishli emas.");
  }
  return { contentType: data.contentType, size: data.size };
}

export async function listSavedProjects(ownerToken: string): Promise<SavedProjectSummary[]> {
  const ownerKey = await ownerKeyFor(ownerToken);
  const [projects, textVideos] = await Promise.all([
    listStudioProjectRecords(ownerKey),
    listStudioTextVideoRecords(ownerKey),
  ]);
  return [
    ...projects.map(summaryOf),
    ...textVideos.map(
      (video): SavedProjectSummary => ({
        kind: "text",
        id: video.id,
        title: video.title,
        sourceFileName: null,
        backgroundFileName: null,
        renderFileName: video.render_file_name,
        renderSize: video.render_size,
        updatedAt: video.updated_at,
      }),
    ),
  ]
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .slice(0, 100);
}

export async function loadSavedProject(input: unknown) {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const project = await getStudioProjectRecord(ownerKey, id);
  if (!project) throw new Error("Loyiha kutubxonada topilmadi.");

  const lines = savedCodeLineSchema.array().min(1).max(6000).parse(project.lines);
  const settings = savedProjectSettingsSchema.parse(project.settings);
  if (!isProjectAssetPath(project.audio_path, ownerKey, id, "audio")) {
    throw new Error("Loyiha audio manzili noto‘g‘ri.");
  }
  if (project.background_path && !isProjectAssetPath(project.background_path, ownerKey, id, "background")) {
    throw new Error("Loyiha fon manzili noto‘g‘ri.");
  }

  const [audioUrl, backgroundUrl] = await Promise.all([
    createProjectAssetDownloadUrl(project.audio_path),
    project.background_path
      ? createProjectAssetDownloadUrl(project.background_path)
      : Promise.resolve(null),
  ]);
  const background = project.background_path && project.background_kind && project.background_file_name && backgroundUrl
    ? {
        kind: project.background_kind,
        path: project.background_path,
        fileName: project.background_file_name,
        url: backgroundUrl,
      }
    : null;

  return {
    ...summaryOf(project),
    audioPath: project.audio_path,
    audioUrl,
    lines,
    settings,
    background,
  };
}

export async function getSavedProjectVideoPreview(input: unknown): Promise<{
  title: string;
  fileName: string;
  url: string;
}> {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const project = await getStudioProjectVideoRecord(ownerKey, id);
  if (!project) throw new Error("Loyiha kutubxonada topilmadi.");
  if (project.render_path && project.render_file_name) {
    if (!isProjectAssetPath(project.render_path, ownerKey, id, "render")) {
      throw new Error("Saqlangan MP4 manzili noto‘g‘ri.");
    }
    return {
      title: project.title,
      fileName: project.render_file_name,
      url: await createProjectAssetDownloadUrl(project.render_path),
    };
  }

  if (!isSavedSourceVideo(project.source_file_name)) {
    throw new Error("Bu loyihada ko‘rish uchun video saqlanmagan.");
  }
  if (!isProjectAssetPath(project.audio_path, ownerKey, id, "audio")) {
    throw new Error("Loyiha video manzili noto‘g‘ri.");
  }

  return {
    title: project.title,
    fileName: project.source_file_name,
    url: await createProjectAssetDownloadUrl(project.audio_path),
  };
}

export async function saveRenderedProject(input: unknown): Promise<{ ok: true }> {
  const data = saveRenderedProjectInputSchema.parse(input);
  if (data.size > MAX_SAVED_RENDER_VIDEO_BYTES) {
    throw new Error("Yaratilgan MP4 300 MB dan kichik bo‘lishi kerak.");
  }
  if (!/\.mp4$/i.test(data.fileName)) {
    throw new Error("Saqlanayotgan loyiha videosi MP4 bo‘lishi kerak.");
  }

  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!isProjectAssetPath(data.path, ownerKey, data.id, "render")) {
    throw new Error("MP4 ushbu loyihaga tegishli emas.");
  }
  const { previousPath } = await saveStudioProjectRenderRecord(
    ownerKey,
    data.id,
    data.path,
    data.fileName,
    data.size,
  );
  if (previousPath && previousPath !== data.path) await cleanupProjectAssets([previousPath]);
  return { ok: true };
}

export async function getSavedRenderedVideoForTelegram(input: unknown): Promise<{
  title: string;
  fileName: string;
  size: number;
  url: string;
}> {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const project = await getStudioProjectRenderRecord(ownerKey, id);
  if (!project) throw new Error("Loyiha kutubxonada topilmadi.");
  if (!project.render_path || !project.render_file_name || !project.render_size) {
    throw new Error("Bu loyihada yuborishga tayyor MP4 saqlanmagan.");
  }
  if (!isProjectAssetPath(project.render_path, ownerKey, id, "render")) {
    throw new Error("Saqlangan MP4 manzili noto‘g‘ri.");
  }

  return {
    title: project.title,
    fileName: project.render_file_name,
    size: project.render_size,
    url: await createProjectAssetDownloadUrl(project.render_path),
  };
}

export async function saveProject(input: unknown): Promise<SavedProjectSummary> {
  const data = saveStudioProjectSchema.parse(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!isProjectAssetPath(data.audioPath, ownerKey, data.id, "audio")) {
    throw new Error("Loyiha audio fayli kutubxonaga tegishli emas.");
  }
  if (data.background && !isProjectAssetPath(data.background.path, ownerKey, data.id, "background")) {
    throw new Error("Loyiha fon fayli kutubxonaga tegishli emas.");
  }

  const existing = await getStudioProjectRecord(ownerKey, data.id);
  const newPaths = [data.audioPath, data.background?.path ?? null];
  let saved;
  try {
    saved = await saveStudioProjectRecord({
      id: data.id,
      owner_key: ownerKey,
      title: data.title,
      source_file_name: data.sourceFileName,
      audio_path: data.audioPath,
      background_path: data.background?.path ?? null,
      background_kind: data.background?.kind ?? null,
      background_file_name: data.background?.fileName ?? null,
      lines: data.lines,
      settings: data.settings,
    });
  } catch (error) {
    const previousPaths = new Set(
      existing ? [existing.audio_path, existing.background_path].filter((path): path is string => Boolean(path)) : [],
    );
    await cleanupProjectAssets(
      newPaths.filter((path): path is string => typeof path === "string" && !previousPaths.has(path)),
    );
    throw error;
  }

  await cleanupProjectAssets(saved.previousPaths.filter((path) => !newPaths.includes(path)));
  return summaryOf(saved.project);
}

export async function deleteSavedProject(input: unknown): Promise<{ ok: boolean }> {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const deleted = await deleteStudioProjectRecord(ownerKey, id);
  if (!deleted) return { ok: false };
  await cleanupProjectAssets([deleted.audio_path, deleted.background_path, deleted.render_path]);
  return { ok: true };
}

export async function cleanupUncommittedProjectAssets(input: unknown): Promise<{ ok: true }> {
  const { ownerToken, id, paths } = cleanupSavedProjectAssetsInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const safePaths = paths.filter(
    (path) =>
      isProjectAssetPath(path, ownerKey, id, "audio") ||
      isProjectAssetPath(path, ownerKey, id, "background") ||
      isProjectAssetPath(path, ownerKey, id, "render"),
  );
  await cleanupProjectAssets(safePaths);
  return { ok: true };
}

export async function saveTextVideo(input: unknown): Promise<SavedProjectSummary> {
  const data = saveTextVideoInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!isProjectAssetPath(data.path, ownerKey, data.id, "render")) {
    throw new Error("MP4 ushbu matnli videoga tegishli emas.");
  }

  const { video, previousPath } = await saveStudioTextVideoRecord({
    id: data.id,
    owner_key: ownerKey,
    title: data.title,
    render_path: data.path,
    render_file_name: data.fileName,
    render_size: data.size,
  });
  if (previousPath && previousPath !== data.path) await cleanupProjectAssets([previousPath]);
  return {
    kind: "text",
    id: video.id,
    title: video.title,
    sourceFileName: null,
    backgroundFileName: null,
    renderFileName: video.render_file_name,
    renderSize: video.render_size,
    updatedAt: video.updated_at,
  };
}

export async function getSavedTextVideoPreview(input: unknown): Promise<{
  title: string;
  fileName: string;
  url: string;
}> {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const video = await getStudioTextVideoRecord(ownerKey, id);
  if (!video) throw new Error("Matnli video kutubxonada topilmadi.");
  if (!isProjectAssetPath(video.render_path, ownerKey, id, "render")) {
    throw new Error("Saqlangan matnli video manzili noto‘g‘ri.");
  }
  return {
    title: video.title,
    fileName: video.render_file_name,
    url: await createProjectAssetDownloadUrl(video.render_path),
  };
}

export async function deleteSavedTextVideo(input: unknown): Promise<{ ok: boolean }> {
  const { ownerToken, id } = savedProjectIdInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const deleted = await deleteStudioTextVideoRecord(ownerKey, id);
  if (!deleted) return { ok: false };
  await cleanupProjectAssets([deleted.render_path]);
  return { ok: true };
}
