import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  confirmJustEditAdminTool,
  generateJustEditPlan,
  listJustEditAiProviders,
  readJustEditAuditLog,
  runJustEditAssistant,
} from "./justedit/ai.server";
import {
  cleanupJustEditMedia,
  createJustEditExportPath,
  createJustEditUploadPath,
  deleteJustEditExport,
  deleteJustEditProject,
  listJustEditExports,
  listJustEditProjects,
  loadJustEditProject,
  loadJustEditProjectVersion,
  recordJustEditExport,
  saveJustEditProject,
} from "./justedit/storage.server";
import {
  listJustEditVideoProviders,
  pollJustEditVideoGeneration,
  startJustEditVideoGeneration,
} from "./justedit/video-providers.server";

const ownerTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const createJustEditUploadPathFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ownerToken: ownerTokenSchema,
        fileName: z.string().min(1).max(160),
        contentType: z.string().min(1).max(120),
        size: z.number().int().positive(),
        initData: z.string().max(4000).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => createJustEditUploadPath(data));

export const saveJustEditProjectFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ ownerToken: ownerTokenSchema, project: z.unknown() }).parse(data),
  )
  .handler(async ({ data }) => saveJustEditProject(data));

export const listJustEditProjectsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ ownerToken: ownerTokenSchema }).parse(data))
  .handler(async ({ data }) => listJustEditProjects(data));

export const loadJustEditProjectFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ ownerToken: ownerTokenSchema, id: z.string().min(1).max(80) }).parse(data),
  )
  .handler(async ({ data }) => loadJustEditProject(data));

export const loadJustEditProjectVersionFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ownerToken: ownerTokenSchema,
        id: z.string().min(1).max(80),
        path: z.string().min(1).max(300),
      })
      .parse(data),
  )
  .handler(async ({ data }) => loadJustEditProjectVersion(data));

export const deleteJustEditProjectFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ ownerToken: ownerTokenSchema, id: z.string().min(1).max(80) }).parse(data),
  )
  .handler(async ({ data }) => deleteJustEditProject(data));

export const cleanupJustEditMediaFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ownerToken: ownerTokenSchema,
        paths: z.array(z.string().min(1).max(400)).max(100),
      })
      .parse(data),
  )
  .handler(async ({ data }) => cleanupJustEditMedia(data));

export const createJustEditExportPathFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({ ownerToken: ownerTokenSchema, format: z.enum(["mp4", "webm"]).optional() })
      .parse(data),
  )
  .handler(async ({ data }) => createJustEditExportPath(data));

export const recordJustEditExportFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ownerToken: ownerTokenSchema,
        path: z.string().min(1).max(400),
        fileName: z.string().min(1).max(160),
        size: z.number().int().positive(),
        projectId: z.string().max(80).nullable(),
        projectName: z.string().max(120),
      })
      .parse(data),
  )
  .handler(async ({ data }) => recordJustEditExport(data));

export const listJustEditExportsFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ ownerToken: ownerTokenSchema }).parse(data))
  .handler(async ({ data }) => listJustEditExports(data));

export const deleteJustEditExportFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ ownerToken: ownerTokenSchema, id: z.string().min(1).max(80) }).parse(data),
  )
  .handler(async ({ data }) => deleteJustEditExport(data));

export const getJustEditAiStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  return { providers: listJustEditAiProviders() };
});

export const justEditAiAssistantFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        message: z.string().min(1).max(4000),
        history: z
          .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
          .max(20)
          .optional(),
        ownerToken: z.string().regex(/^[0-9a-f]{64}$/).optional(),
        confirmed: z.boolean().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => runJustEditAssistant(data));

export const justEditAiConfirmToolFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        name: z.string().min(1).max(80),
        args: z.record(z.string(), z.unknown()).default({}),
        ownerToken: z.string().regex(/^[0-9a-f]{64}$/).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => confirmJustEditAdminTool(data));

export const justEditAiPlanFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        prompt: z.string().min(1).max(4000),
        duration: z.number().min(1).max(3600),
        aspect: z.enum(["9:16", "16:9", "1:1", "4:5"]),
        fps: z.number().int().min(1).max(120),
        media: z
          .array(
            z.object({
              id: z.string().min(1).max(120),
              name: z.string().max(160),
              kind: z.enum(["video", "image", "audio"]),
              duration: z.number().min(0).max(3600),
              width: z.number().min(0).max(10000),
              height: z.number().min(0).max(10000),
              thumbnailDataUrl: z.string().max(200000).optional(),
            }),
          )
          .max(30),
        beats: z.array(z.number().min(0).max(3600)).max(400).optional(),
        captionsText: z.string().max(4000).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => generateJustEditPlan(data));

export const getJustEditAuditLogFn = createServerFn({ method: "GET" }).handler(async () => {
  return readJustEditAuditLog();
});

export const getJustEditVideoProvidersFn = createServerFn({ method: "GET" }).handler(async () => {
  return { providers: listJustEditVideoProviders() };
});

export const startJustEditVideoGenerationFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        provider: z.enum(["fal", "replicate"]),
        prompt: z.string().min(3).max(2000),
        ownerToken: ownerTokenSchema,
        referenceImagePath: z.string().max(400).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => startJustEditVideoGeneration(data));

export const pollJustEditVideoGenerationFn = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        job: z.unknown(),
        ownerToken: ownerTokenSchema,
      })
      .parse(data),
  )
  .handler(async ({ data }) => pollJustEditVideoGeneration(data));
