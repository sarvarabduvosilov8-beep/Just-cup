import { createProjectAssetDownloadUrl, createProjectAssetUploadUrl, removeProjectAsset } from "@/lib/media-storage.server";
import {
  deleteStudioProjectRecord,
  getStudioProjectRecord,
  listStudioProjectRecords,
  saveStudioProjectRecord,
} from "@/lib/database.server";
import {
  cleanupSavedProjectAssetsInputSchema,
  createProjectAssetInputSchema,
  saveStudioProjectSchema,
  savedCodeLineSchema,
  savedProjectIdInputSchema,
  savedProjectSettingsSchema,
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
  asset: "audio" | "background",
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
  updated_at: string;
}): SavedProjectSummary {
  return {
    id: project.id,
    title: project.title,
    sourceFileName: project.source_file_name,
    backgroundFileName: project.background_file_name,
    updatedAt: project.updated_at,
  };
}

export async function createSavedProjectAssetTicket(input: unknown): Promise<{ path: string; uploadUrl: string }> {
  const data = createProjectAssetInputSchema.parse(input);
  const isSource = data.asset === "audio";
  const validKind = isSource
    ? data.kind === "audio" || data.kind === "video"
    : data.kind === "image" || data.kind === "video";
  if (!validKind) throw new Error("Saqlanayotgan fayl turi noto‘g‘ri.");

  const validType = isSource
    ? data.contentType.startsWith("audio/") || data.contentType.startsWith("video/")
    : data.kind === "image"
      ? data.contentType.startsWith("image/")
      : data.contentType.startsWith("video/");
  if (!validType) throw new Error("Saqlanayotgan fayl turi noto‘g‘ri.");

  const sizeLimit = isSource
    ? MAX_SAVED_SOURCE_BYTES
    : data.kind === "image"
      ? MAX_SAVED_BACKGROUND_IMAGE_BYTES
      : MAX_SAVED_BACKGROUND_VIDEO_BYTES;
  if (data.size > sizeLimit) {
    throw new Error(
      isSource
        ? "Asl audio yoki video fayl 300 MB dan kichik bo‘lishi kerak."
        : data.kind === "image"
          ? "Fon rasmi 20 MB dan oshmasin."
          : "Fon videosi 49 MB dan kichik bo‘lishi kerak.",
    );
  }

  const ownerKey = await ownerKeyFor(data.ownerToken);
  const path = `projects/${ownerKey}/${data.id}/${data.asset}-${crypto.randomUUID()}`;
  try {
    const uploadUrl = await createProjectAssetUploadUrl({
      path,
      contentType: data.contentType,
      size: data.size,
    });
    return { path, uploadUrl };
  } catch (error) {
    console.error("[storage] saved project upload URL failed", error);
    throw new Error("Loyiha fayli uchun Blob manzili yaratilmadi. Vercel private Blob ulanishini tekshiring.");
  }
}

export async function listSavedProjects(ownerToken: string): Promise<SavedProjectSummary[]> {
  const ownerKey = await ownerKeyFor(ownerToken);
  const projects = await listStudioProjectRecords(ownerKey);
  return projects.map(summaryOf);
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

  const audioUrl = await createProjectAssetDownloadUrl(project.audio_path);
  const background = project.background_path && project.background_kind && project.background_file_name
    ? {
        kind: project.background_kind,
        path: project.background_path,
        fileName: project.background_file_name,
        url: await createProjectAssetDownloadUrl(project.background_path),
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
    await cleanupProjectAssets(newPaths.filter((path): path is string => Boolean(path) && !previousPaths.has(path)));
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
  await cleanupProjectAssets([deleted.audio_path, deleted.background_path]);
  return { ok: true };
}

export async function cleanupUncommittedProjectAssets(input: unknown): Promise<{ ok: true }> {
  const { ownerToken, id, paths } = cleanupSavedProjectAssetsInputSchema.parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const safePaths = paths.filter(
    (path) => isProjectAssetPath(path, ownerKey, id, "audio") || isProjectAssetPath(path, ownerKey, id, "background"),
  );
  await cleanupProjectAssets(safePaths);
  return { ok: true };
}
