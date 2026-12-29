// Server-only: JustEDIT project, media and export storage on Vercel Blob.
import { del, get, put } from "@vercel/blob";
import { z } from "zod";
import {
  createProjectAssetDownloadUrl,
  createProjectAssetUploadAuthorization,
  removeProjectAsset,
} from "@/lib/media-storage.server";
import {
  JUSTEDIT_MAX_MEDIA_BYTES,
  JUSTEDIT_PROJECT_VERSION,
  type JustEditAspectId,
  type JustEditProject,
  type JustEditSavedProjectSummary,
} from "./schema";
import { normalizeProject, parseProject, serializeProject, summarizeProject } from "./timeline";
import { enforceJustEditRateLimit } from "./rate-limit.server";
import { validateJustEditMedia } from "./media-rules";

const ownerTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);
const projectIdSchema = z.string().regex(/^[a-zA-Z0-9-]{8,80}$/);
const MAX_SAVED_PROJECT_BYTES = 4 * 1024 * 1024;
const MAX_VERSIONS_PER_PROJECT = 10;
const MAX_EXPORTS_PER_OWNER = 30;

type JustEditIndexEntry = JustEditSavedProjectSummary & {
  versions: { at: number; path: string }[];
};

type JustEditIndex = {
  projects: JustEditIndexEntry[];
};

type JustEditExportRecord = {
  id: string;
  projectId: string | null;
  projectName: string;
  fileName: string;
  path: string;
  size: number;
  createdAt: number;
};

type JustEditExportIndex = {
  exports: JustEditExportRecord[];
};

async function ownerKeyFor(ownerToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ownerToken));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function indexPath(ownerKey: string): string {
  return `justedit/${ownerKey}/index.json`;
}

function exportsPath(ownerKey: string): string {
  return `justedit/${ownerKey}/exports.json`;
}

function projectPath(ownerKey: string, id: string): string {
  return `justedit/${ownerKey}/projects/${id}.json`;
}

function versionPath(ownerKey: string, id: string, at: number): string {
  return `justedit/${ownerKey}/versions/${id}-${at}.json`;
}

function isOwnerPath(path: string, ownerKey: string, section: string): boolean {
  return path.startsWith(`justedit/${ownerKey}/${section}/`) && !path.includes("..");
}

async function readBlobJson<T>(path: string): Promise<T | null> {
  try {
    const result = await get(path, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function writeBlobJson(path: string, value: unknown): Promise<void> {
  await put(path, JSON.stringify(value), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

async function readIndex(ownerKey: string): Promise<JustEditIndex> {
  const index = await readBlobJson<JustEditIndex>(indexPath(ownerKey));
  return index && Array.isArray(index.projects) ? index : { projects: [] };
}

async function writeIndex(ownerKey: string, index: JustEditIndex): Promise<void> {
  await writeBlobJson(indexPath(ownerKey), index);
}

/**
 * When a request comes from the Telegram Mini App, its launch data is verified with
 * the bot's public key before any upload slot is handed out. Plain browser requests
 * have no launch data and keep using the anonymous project owner token.
 */
async function verifyTelegramMiniApp(initData?: string): Promise<void> {
  if (!initData) return;
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) throw new Error("Telegram Mini App tekshiruvi uchun bot tokeni sozlanmagan.");
  const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
    headers: { "User-Agent": "JustCup/1.0" },
  });
  if (!response.ok) throw new Error("Telegram botni tasdiqlab bo‘lmadi.");
  const me = z.object({ result: z.object({ id: z.number() }) }).safeParse(await response.json());
  if (!me.success) throw new Error("Telegram bot javobi noto‘g‘ri.");
  const { verifyInitData } = await import("@/lib/studio/telegram-init-data");
  if ((await verifyInitData(initData, me.data.result.id)) === null) {
    throw new Error("Telegram Mini App sessiyasi tasdiqlanmadi.");
  }
}

export async function createJustEditUploadPath(input: unknown): Promise<{ path: string }> {
  const data = z
    .object({
      ownerToken: ownerTokenSchema,
      fileName: z.string().min(1).max(160),
      contentType: z.string().min(1).max(120),
      size: z.number().int().min(1).max(JUSTEDIT_MAX_MEDIA_BYTES),
      initData: z.string().max(4000).optional(),
    })
    .parse(input);
  const problem = validateJustEditMedia(data.contentType, data.size);
  if (problem) throw new Error(problem);
  await verifyTelegramMiniApp(data.initData);
  await enforceJustEditRateLimit("upload-path", data.ownerToken);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  const assetId = crypto.randomUUID();
  return { path: `justedit/${ownerKey}/media/${assetId}-${crypto.randomUUID()}` };
}

export async function authorizeJustEditUpload(
  pathname: string,
  input: unknown,
): Promise<{ contentType: string; size: number }> {
  const data = z
    .object({
      ownerToken: ownerTokenSchema,
      contentType: z.string().min(1).max(120),
      size: z.number().int().min(1).max(JUSTEDIT_MAX_MEDIA_BYTES),
    })
    .parse(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!/^justedit\/[0-9a-f]{64}\/media\/[0-9a-f-]{36}-[0-9a-f-]{36}$/.test(pathname)) {
    throw new Error("Fayl manzili noto‘g‘ri.");
  }
  if (!pathname.startsWith(`justedit/${ownerKey}/`)) {
    throw new Error("Fayl boshqa foydalanuvchiga tegishli.");
  }
  const problem = validateJustEditMedia(data.contentType, data.size);
  if (problem) throw new Error(problem);
  return { contentType: data.contentType, size: data.size };
}

export async function createJustEditUploadAuthorization(pathname: string, input: unknown) {
  const asset = await authorizeJustEditUpload(pathname, input);
  return createProjectAssetUploadAuthorization({ path: pathname, ...asset });
}

export async function listJustEditProjects(input: unknown): Promise<JustEditSavedProjectSummary[]> {
  const { ownerToken } = z.object({ ownerToken: ownerTokenSchema }).parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const index = await readIndex(ownerKey);
  return index.projects
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ versions: _versions, ...summary }) => summary);
}

export async function saveJustEditProject(input: unknown): Promise<JustEditSavedProjectSummary> {
  const data = z
    .object({
      ownerToken: ownerTokenSchema,
      project: z.unknown(),
    })
    .parse(input);
  const raw = data.project as JustEditProject | null;
  const parsed = raw && typeof raw === "object" ? parseProject(serializeProject(raw)) : null;
  if (!parsed) throw new Error("Loyiha formati noto‘g‘ri.");
  if (parsed.name.length === 0 || parsed.name.length > 120) throw new Error("Loyiha nomi juda uzun.");
  const serialized = serializeProject(normalizeProject(parsed));
  if (serialized.length > MAX_SAVED_PROJECT_BYTES) {
    throw new Error("Loyiha hajmi juda katta (4 MB dan oshmasligi kerak).");
  }
  const ownerKey = await ownerKeyFor(data.ownerToken);
  const id = /^[a-zA-Z0-9-]{8,80}$/.test(parsed.id) ? parsed.id : crypto.randomUUID();
  const project: JustEditProject = { ...parsed, id, version: JUSTEDIT_PROJECT_VERSION };
  const index = await readIndex(ownerKey);
  const existing = index.projects.find((entry) => entry.id === id);
  const previous = await readBlobJson<JustEditProject>(projectPath(ownerKey, id));
  const versions = [...(existing?.versions ?? [])];
  if (previous) {
    const at = Date.now();
    const snapshot = versionPath(ownerKey, id, at);
    await writeBlobJson(snapshot, previous);
    versions.unshift({ at, path: snapshot });
    const removed = versions.splice(MAX_VERSIONS_PER_PROJECT);
    await Promise.all(removed.map((version) => del(version.path).catch(() => undefined)));
  }
  await writeBlobJson(projectPath(ownerKey, id), project);
  const summary = summarizeProject(project);
  const entry: JustEditIndexEntry = { ...summary, versions };
  const projects = index.projects.filter((item) => item.id !== id);
  projects.unshift(entry);
  await writeIndex(ownerKey, { projects });
  return summary;
}

export async function loadJustEditProject(input: unknown): Promise<{
  project: JustEditProject;
  mediaUrls: Record<string, string>;
  versions: { at: number; path: string }[];
}> {
  const { ownerToken, id } = z.object({ ownerToken: ownerTokenSchema, id: projectIdSchema }).parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const stored = await readBlobJson<JustEditProject>(projectPath(ownerKey, id));
  if (!stored) throw new Error("Loyiha topilmadi.");
  const project = parseProject(JSON.stringify(stored));
  if (!project) throw new Error("Saqlangan loyiha formati buzilgan.");
  const index = await readIndex(ownerKey);
  const entry = index.projects.find((item) => item.id === id);
  const mediaUrls: Record<string, string> = {};
  await Promise.all(
    project.media.map(async (asset) => {
      if (!asset.blobPath || !asset.blobPath.startsWith(`justedit/${ownerKey}/`)) return;
      try {
        mediaUrls[asset.id] = await createProjectAssetDownloadUrl(asset.blobPath);
      } catch {
        // A missing or expired blob is ignored; media can be re-uploaded.
      }
    }),
  );
  return { project, mediaUrls, versions: entry?.versions ?? [] };
}

export async function loadJustEditProjectVersion(input: unknown): Promise<JustEditProject> {
  const { ownerToken, id, path } = z
    .object({
      ownerToken: ownerTokenSchema,
      id: projectIdSchema,
      path: z.string().min(1).max(300),
    })
    .parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  if (!path.startsWith(`justedit/${ownerKey}/versions/${id}-`) || path.includes("..")) {
    throw new Error("Versiya manzili noto‘g‘ri.");
  }
  const stored = await readBlobJson<JustEditProject>(path);
  if (!stored) throw new Error("Versiya topilmadi.");
  const project = parseProject(JSON.stringify(stored));
  if (!project) throw new Error("Versiya formati buzilgan.");
  return project;
}

export async function deleteJustEditProject(input: unknown): Promise<{ ok: true }> {
  const { ownerToken, id } = z.object({ ownerToken: ownerTokenSchema, id: projectIdSchema }).parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const index = await readIndex(ownerKey);
  const entry = index.projects.find((item) => item.id === id);
  await del(projectPath(ownerKey, id)).catch(() => undefined);
  if (entry) {
    await Promise.all(entry.versions.map((version) => del(version.path).catch(() => undefined)));
  }
  await writeIndex(ownerKey, { projects: index.projects.filter((item) => item.id !== id) });
  const exportsIndex = await readExportsIndex(ownerKey);
  const relatedExports = exportsIndex.exports.filter((item) => item.projectId === id);
  await Promise.all(relatedExports.map((item) => removeProjectAsset(item.path).catch(() => undefined)));
  await writeExportsIndex(ownerKey, {
    exports: exportsIndex.exports.filter((item) => item.projectId !== id),
  });
  return { ok: true };
}

export async function cleanupJustEditMedia(input: unknown): Promise<{ ok: true }> {
  const { ownerToken, paths } = z
    .object({
      ownerToken: ownerTokenSchema,
      paths: z.array(z.string().min(1).max(400)).max(100),
    })
    .parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const valid = paths.filter((path) => isOwnerPath(path, ownerKey, "media"));
  await Promise.all(valid.map((path) => removeProjectAsset(path).catch(() => undefined)));
  return { ok: true };
}

// ── Exports ─────────────────────────────────────────────────────────────────

async function readExportsIndex(ownerKey: string): Promise<JustEditExportIndex> {
  const index = await readBlobJson<JustEditExportIndex>(exportsPath(ownerKey));
  return index && Array.isArray(index.exports) ? index : { exports: [] };
}

async function writeExportsIndex(ownerKey: string, index: JustEditExportIndex): Promise<void> {
  await writeBlobJson(exportsPath(ownerKey), index);
}

export async function createJustEditExportPath(input: unknown): Promise<{ path: string }> {
  const { ownerToken, format } = z
    .object({
      ownerToken: ownerTokenSchema,
      format: z.enum(["mp4", "webm"]).optional(),
    })
    .parse(input);
  await enforceJustEditRateLimit("export-path", ownerToken);
  const ownerKey = await ownerKeyFor(ownerToken);
  const extension = format === "webm" ? "webm" : "mp4";
  return { path: `justedit/${ownerKey}/exports/${crypto.randomUUID()}.${extension}` };
}

export async function authorizeJustEditExportUpload(
  pathname: string,
  input: unknown,
): Promise<{ contentType: string; size: number }> {
  const data = z
    .object({
      ownerToken: ownerTokenSchema,
      contentType: z.string().max(120).optional(),
      size: z.number().int().min(1).max(1024 * 1024 * 1024),
    })
    .parse(input);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  const match = /^justedit\/[0-9a-f]{64}\/exports\/[0-9a-f-]{36}\.(mp4|webm)$/.exec(pathname);
  if (!match) {
    throw new Error("Eksport manzili noto‘g‘ri.");
  }
  if (!pathname.startsWith(`justedit/${ownerKey}/`)) {
    throw new Error("Eksport boshqa foydalanuvchiga tegishli.");
  }
  const contentType = match[1] === "webm" ? "video/webm" : "video/mp4";
  if (data.contentType && data.contentType !== contentType) {
    throw new Error("Eksport fayl turi manzilga mos emas.");
  }
  return { contentType, size: data.size };
}

export async function recordJustEditExport(input: unknown): Promise<JustEditExportRecord> {
  const data = z
    .object({
      ownerToken: ownerTokenSchema,
      path: z.string().min(1).max(400),
      fileName: z.string().min(1).max(160),
      size: z.number().int().min(1),
      projectId: z.string().max(80).nullable(),
      projectName: z.string().max(120),
    })
    .parse(input);
  await enforceJustEditRateLimit("export-record", data.ownerToken);
  const ownerKey = await ownerKeyFor(data.ownerToken);
  if (!isOwnerPath(data.path, ownerKey, "exports")) {
    throw new Error("Eksport boshqa foydalanuvchiga tegishli.");
  }
  const index = await readExportsIndex(ownerKey);
  const record: JustEditExportRecord = {
    id: crypto.randomUUID(),
    projectId: data.projectId,
    projectName: data.projectName,
    fileName: data.fileName,
    path: data.path,
    size: data.size,
    createdAt: Date.now(),
  };
  const exports = [record, ...index.exports.filter((item) => item.path !== data.path)];
  const removed = exports.splice(MAX_EXPORTS_PER_OWNER);
  await Promise.all(removed.map((item) => removeProjectAsset(item.path).catch(() => undefined)));
  await writeExportsIndex(ownerKey, { exports });
  return record;
}

export async function listJustEditExports(input: unknown): Promise<
  (JustEditExportRecord & { url: string })[]
> {
  const { ownerToken } = z.object({ ownerToken: ownerTokenSchema }).parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const index = await readExportsIndex(ownerKey);
  const results = await Promise.all(
    index.exports.map(async (item) => {
      try {
        const url = await createProjectAssetDownloadUrl(item.path);
        return { ...item, url };
      } catch {
        return { ...item, url: "" };
      }
    }),
  );
  return results.filter((item) => item.url.length > 0);
}

export async function deleteJustEditExport(input: unknown): Promise<{ ok: true }> {
  const { ownerToken, id } = z.object({ ownerToken: ownerTokenSchema, id: z.string().min(1).max(80) }).parse(input);
  const ownerKey = await ownerKeyFor(ownerToken);
  const index = await readExportsIndex(ownerKey);
  const target = index.exports.find((item) => item.id === id);
  if (target) await removeProjectAsset(target.path).catch(() => undefined);
  await writeExportsIndex(ownerKey, { exports: index.exports.filter((item) => item.id !== id) });
  return { ok: true };
}

export type JustEditAspectSummary = JustEditAspectId;
