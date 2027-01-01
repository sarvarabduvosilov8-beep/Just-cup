import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createMediaUploadTicket, deleteTemporaryMedia, loginAdmin, logoutAdmin, readAdminOverview, readStatus, sendSavedProjectVideoToTelegram, sendUploadedVideoToTelegram, setupTelegramBot, transcribeUploadedAudio } from "./studio.server";
import {
  beginAdminFaceIdEnrollment as beginFaceIdEnrollment,
  beginAdminFaceIdLogin as beginFaceIdLogin,
  completeAdminFaceIdEnrollment,
  completeAdminFaceIdLogin,
  listAdminFaceIdDevices as listFaceIdDevices,
  readAdminFaceIdStatus,
  removeAdminFaceIdDevice,
} from "./admin-faceid.server";
import {
  cleanupUncommittedProjectAssets,
  createSavedProjectAssetPath,
  deleteSavedProject,
  deleteSavedTextVideo,
  getSavedProjectVideoPreview,
  getSavedTextVideoPreview,
  listSavedProjects,
  loadSavedProject,
  saveProject,
  saveRenderedProject,
  saveTextVideo,
} from "./studio/projects.server";
import {
  cleanupSavedProjectAssetsInputSchema,
  createProjectAssetInputSchema,
  saveRenderedProjectInputSchema,
  saveStudioProjectSchema,
  saveTextVideoInputSchema,
  savedProjectIdInputSchema,
} from "./studio/saved-projects";
import { DAILY_LIMIT, type StudioStatus } from "./studio/limits";


export const getStudioStatus = createServerFn({ method: "GET" }).handler(async (): Promise<StudioStatus> => {
  try {
    return await readStatus();
  } catch (error) {
    console.error("[studio] status failed", error);
    return { isAdmin: false, usedToday: 0, limit: DAILY_LIMIT, backendReady: false };
  }
});

export const createMediaUpload = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({
    kind: z.enum(["audio", "video"]),
    fileName: z.string().min(1).max(160),
    contentType: z.string().min(1).max(120),
    size: z.number().int().positive(),
    initData: z.string().max(8000).optional(),
  }).parse(data))
  .handler(async ({ data }) => createMediaUploadTicket(data));

export const deleteTempMedia = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ path: z.string().min(1).max(240) }).parse(data))
  .handler(async ({ data }) => {
    await deleteTemporaryMedia(data.path);
    return { ok: true as const };
  });

export const transcribeAudio = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({
      path: z.string().min(1).max(240),
      language: z.enum(["auto", "uz"]).optional(),
    }).parse(data),
  )
  .handler(async ({ data }) => {
    try {
      return await transcribeUploadedAudio(data.path, data.language ?? "auto");
    } catch (error) {
      console.error("[studio] transcribe failed", error);
      return {
        ok: false as const,
        error: "Serverda audio faylni qayta ishlashda xatolik yuz berdi.",
        detail: null,
        limitReached: false,
      };
    }
  });

export const adminLogin = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ password: z.string().min(1).max(200) }).parse(data))
  .handler(async ({ data }) => {
    try {
      return await loginAdmin(data.password);
    } catch (error) {
      console.error("[studio] login failed", error);
      return { ok: false as const, error: "Kirishda xatolik yuz berdi. Qayta urinib ko‘ring." };
    }
  });

export const adminLogout = createServerFn({ method: "POST" }).handler(async () => {
  await logoutAdmin();
  return { ok: true as const };
});

export const getAdminFaceIdStatus = createServerFn({ method: "GET" }).handler(async () =>
  readAdminFaceIdStatus(),
);

export const getAdminFaceIdDevices = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return await listFaceIdDevices();
  } catch (error) {
    console.error("[faceid] devices failed", error);
    return { ok: false as const, error: "Face ID qurilmalarini yuklab bo‘lmadi." };
  }
});

export const beginAdminFaceIdEnrollment = createServerFn({ method: "POST" }).handler(async () => {
  try {
    return await beginFaceIdEnrollment();
  } catch (error) {
    console.error("[faceid] enrollment start failed", error);
    return { ok: false as const, error: "Face ID sozlamasini boshlab bo‘lmadi." };
  }
});

export const finishAdminFaceIdEnrollment = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        response: z.unknown(),
        deviceName: z.string().max(80).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    try {
      return await completeAdminFaceIdEnrollment(data);
    } catch (error) {
      console.error("[faceid] enrollment finish failed", error);
      return { ok: false as const, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
    }
  });

export const beginAdminFaceIdLogin = createServerFn({ method: "POST" }).handler(async () => {
  try {
    return await beginFaceIdLogin();
  } catch (error) {
    console.error("[faceid] login start failed", error);
    return { ok: false as const, error: "Face ID bilan kirishni boshlab bo‘lmadi." };
  }
});

export const finishAdminFaceIdLogin = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ response: z.unknown() }).parse(data))
  .handler(async ({ data }) => {
    try {
      return await completeAdminFaceIdLogin(data);
    } catch (error) {
      console.error("[faceid] login finish failed", error);
      return { ok: false as const, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
    }
  });

export const deleteAdminFaceIdDevice = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    try {
      return await removeAdminFaceIdDevice(data.id);
    } catch (error) {
      console.error("[faceid] device delete failed", error);
      return { ok: false as const, error: "Face ID qurilmasini o‘chirib bo‘lmadi." };
    }
  });

export const sendToTelegram = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({
    path: z.string().min(1).max(240),
    initData: z.string().min(1).max(8000),
    title: z.string().max(60),
    width: z.coerce.number().int().min(1).max(4000),
    height: z.coerce.number().int().min(1).max(4000),
  }).parse(data))
  .handler(async ({ data }) => {
    try {
      return await sendUploadedVideoToTelegram(data);
    } catch (error) {
      console.error("[studio] telegram send failed", error);
      return { ok: false as const, error: "Botga yuborishda xatolik yuz berdi.", detail: null };
    }
  });

export const sendSavedStudioProjectVideo = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({
    ownerToken: z.string().regex(/^[0-9a-f]{64}$/),
    id: z.string().uuid(),
    initData: z.string().min(1).max(8000),
  }).parse(data))
  .handler(async ({ data }) => {
    try {
      return await sendSavedProjectVideoToTelegram(data);
    } catch (error) {
      console.error("[studio] saved Telegram video send failed", error);
      return { ok: false as const, error: "Saqlangan MP4 ni botga yuborib bo‘lmadi.", detail: null };
    }
  });

export const configureTelegramBot = createServerFn({ method: "POST" }).handler(async () => {
  try {
    return await setupTelegramBot();
  } catch (error) {
    console.error("[studio] Telegram setup failed", error);
    return {
      ok: false as const,
      error: "Telegram botni sozlashda kutilmagan xatolik yuz berdi.",
      detail: error instanceof Error ? error.message : null,
      commandsConfigured: false,
    };
  }
});


export const getAdminOverview = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return { ok: true as const, data: await readAdminOverview() };
  } catch (error) {
    console.error("[studio] admin overview failed", error);
    return { ok: false as const, error: "Statistikani yuklab bo‘lmadi." };
  }
});



export const createSavedProjectAssetUploadPath = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createProjectAssetInputSchema.parse(data))
  .handler(async ({ data }) => createSavedProjectAssetPath(data));

export const getSavedStudioProjects = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ ownerToken: z.string().regex(/^[0-9a-f]{64}$/) }).parse(data))
  .handler(async ({ data }) => listSavedProjects(data.ownerToken));

export const loadSavedStudioProject = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => savedProjectIdInputSchema.parse(data))
  .handler(async ({ data }) => loadSavedProject(data));

export const getSavedStudioProjectVideoPreview = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => savedProjectIdInputSchema.parse(data))
  .handler(async ({ data }) => getSavedProjectVideoPreview(data));

export const saveRenderedStudioProject = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => saveRenderedProjectInputSchema.parse(data))
  .handler(async ({ data }) => saveRenderedProject(data));

export const saveStudioProject = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => saveStudioProjectSchema.parse(data))
  .handler(async ({ data }) => saveProject(data));

export const deleteSavedStudioProject = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => savedProjectIdInputSchema.parse(data))
  .handler(async ({ data }) => deleteSavedProject(data));

export const cleanupSavedStudioProjectAssets = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => cleanupSavedProjectAssetsInputSchema.parse(data))
  .handler(async ({ data }) => cleanupUncommittedProjectAssets(data));

export const saveSavedStudioTextVideo = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => saveTextVideoInputSchema.parse(data))
  .handler(async ({ data }) => saveTextVideo(data));

export const getSavedStudioTextVideoPreview = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => savedProjectIdInputSchema.parse(data))
  .handler(async ({ data }) => getSavedTextVideoPreview(data));

export const deleteSavedStudioTextVideo = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => savedProjectIdInputSchema.parse(data))
  .handler(async ({ data }) => deleteSavedTextVideo(data));
