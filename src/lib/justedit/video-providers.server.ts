// Server-only: modular text-to-video provider adapters for JustEDIT Studio (fal.ai queue + Replicate).
import { put } from "@vercel/blob";
import { z } from "zod";
import { createProjectAssetDownloadUrl } from "@/lib/media-storage.server";
import { isAdmin } from "@/lib/studio.server";
import type { JustEditMediaAsset } from "./schema";
import { enforceJustEditRateLimit } from "./rate-limit.server";

const MAX_GENERATED_VIDEO_BYTES = 400 * 1024 * 1024;

export type JustEditVideoProviderId = "fal" | "replicate";

export type JustEditVideoProviderStatus = {
  id: JustEditVideoProviderId;
  label: string;
  available: boolean;
  model: string;
};

const FAL_MODEL = () => process.env["JUSTEDIT_FAL_VIDEO_MODEL"] || "fal-ai/ltx-video";
const REPLICATE_MODEL = () => process.env["JUSTEDIT_REPLICATE_VIDEO_MODEL"] || "lightricks/ltx-video";

export function listJustEditVideoProviders(): JustEditVideoProviderStatus[] {
  return [
    {
      id: "fal",
      label: "fal.ai",
      available: Boolean(process.env["FAL_KEY"]),
      model: FAL_MODEL(),
    },
    {
      id: "replicate",
      label: "Replicate",
      available: Boolean(process.env["REPLICATE_API_TOKEN"]),
      model: REPLICATE_MODEL(),
    },
  ];
}

const falJobSchema = z.object({
  provider: z.literal("fal"),
  model: z.string(),
  statusUrl: z.string().url(),
  responseUrl: z.string().url(),
});

const replicateJobSchema = z.object({
  provider: z.literal("replicate"),
  model: z.string(),
  pollUrl: z.string().url(),
});

const jobSchema = z.discriminatedUnion("provider", [falJobSchema, replicateJobSchema]);

export type JustEditVideoJob = z.infer<typeof jobSchema>;

async function ownerKeyFor(ownerToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ownerToken));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function referenceImageUrl(ownerToken: string, path: string): Promise<string | null> {
  const ownerKey = await ownerKeyFor(ownerToken);
  if (!path.startsWith(`justedit/${ownerKey}/media/`) || path.includes("..")) {
    throw new Error("Malumot rasmi boshqa foydalanuvchiga tegishli.");
  }
  return createProjectAssetDownloadUrl(path);
}

export async function startJustEditVideoGeneration(input: unknown): Promise<{ job: JustEditVideoJob }> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const data = z
    .object({
      provider: z.enum(["fal", "replicate"]),
      prompt: z.string().min(3).max(2000),
      ownerToken: z.string().regex(/^[0-9a-f]{64}$/),
      referenceImagePath: z.string().max(400).optional(),
    })
    .parse(input);
  await enforceJustEditRateLimit("video-generation", data.ownerToken);

  const imageUrl = data.referenceImagePath
    ? await referenceImageUrl(data.ownerToken, data.referenceImagePath)
    : null;

  if (data.provider === "fal") {
    const key = process.env["FAL_KEY"];
    if (!key) throw new Error("FAL_KEY sozlanmagan. AI video generatsiyasi uchun fal.ai kaliti kerak.");
    const model = FAL_MODEL();
    const response = await fetch(`https://queue.fal.run/${model}`, {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: data.prompt,
        ...(imageUrl ? { image_url: imageUrl } : {}),
      }),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`fal.ai so‘rovi xatolik qaytardi: HTTP ${response.status} ${detail}`);
    }
    const parsed = z
      .object({
        request_id: z.string(),
        status_url: z.string().url().optional(),
        response_url: z.string().url().optional(),
      })
      .parse(await response.json());
    const statusUrl = parsed.status_url ?? `https://queue.fal.run/${model}/requests/${parsed.request_id}/status`;
    const responseUrl = parsed.response_url ?? `https://queue.fal.run/${model}/requests/${parsed.request_id}`;
    return { job: { provider: "fal", model, statusUrl, responseUrl } };
  }

  const token = process.env["REPLICATE_API_TOKEN"];
  if (!token) {
    throw new Error("REPLICATE_API_TOKEN sozlanmagan. AI video generatsiyasi uchun Replicate tokeni kerak.");
  }
  const model = REPLICATE_MODEL();
  const response = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "respond-async",
    },
    body: JSON.stringify({
      input: {
        prompt: data.prompt,
        ...(imageUrl ? { image: imageUrl } : {}),
      },
    }),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`Replicate so‘rovi xatolik qaytardi: HTTP ${response.status} ${detail}`);
  }
  const parsed = z
    .object({
      id: z.string(),
      urls: z.object({ get: z.string().url() }).optional(),
    })
    .parse(await response.json());
  const pollUrl = parsed.urls?.get ?? `https://api.replicate.com/v1/predictions/${parsed.id}`;
  return { job: { provider: "replicate", model, pollUrl } };
}

function extractVideoUrl(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const direct = ["video_url", "url"];
  for (const key of direct) {
    const candidate = record[key];
    if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) return candidate;
  }
  const video = record["video"];
  if (typeof video === "string" && /^https?:\/\//.test(video)) return video;
  if (video && typeof video === "object") {
    const nested = extractVideoUrl(video);
    if (nested) return nested;
  }
  const videos = record["videos"];
  if (Array.isArray(videos)) {
    for (const item of videos) {
      const nested = extractVideoUrl(item);
      if (nested) return nested;
    }
  }
  if (typeof value === "string" && /^https?:\/\//.test(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const nested = extractVideoUrl(item);
      if (nested) return nested;
    }
  }
  return null;
}

function providerAuthHeaders(provider: JustEditVideoProviderId): Record<string, string> {
  if (provider === "fal") {
    return { Authorization: `Key ${process.env["FAL_KEY"] ?? ""}` };
  }
  return { Authorization: `Bearer ${process.env["REPLICATE_API_TOKEN"] ?? ""}` };
}

const pollSchema = z.object({
  job: jobSchema,
  ownerToken: z.string().regex(/^[0-9a-f]{64}$/),
});

export async function pollJustEditVideoGeneration(input: unknown): Promise<
  | { status: "processing"; detail?: string }
  | { status: "completed"; asset: JustEditMediaAsset }
> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const data = pollSchema.parse(input);
  const job = data.job;

  let videoUrl: string | null = null;
  if (job.provider === "fal") {
    const statusResponse = await fetch(job.statusUrl, { headers: providerAuthHeaders("fal") });
    if (!statusResponse.ok) {
      throw new Error(`fal.ai holat so‘rovi xatolik qaytardi: HTTP ${statusResponse.status}`);
    }
    const status = z.object({ status: z.string() }).parse(await statusResponse.json());
    if (status.status === "IN_QUEUE" || status.status === "IN_PROGRESS") {
      return { status: "processing", detail: status.status };
    }
    if (status.status !== "COMPLETED") {
      throw new Error(`fal.ai generatsiyasi yakunlanmadi: ${status.status}`);
    }
    const resultResponse = await fetch(job.responseUrl, { headers: providerAuthHeaders("fal") });
    if (!resultResponse.ok) {
      const detail = (await resultResponse.text().catch(() => "")).slice(0, 200);
      throw new Error(`fal.ai natijasini olib bo‘lmadi: HTTP ${resultResponse.status} ${detail}`);
    }
    videoUrl = extractVideoUrl(await resultResponse.json());
  } else {
    const pollResponse = await fetch(job.pollUrl, { headers: providerAuthHeaders("replicate") });
    if (!pollResponse.ok) {
      throw new Error(`Replicate holat so‘rovi xatolik qaytardi: HTTP ${pollResponse.status}`);
    }
    const parsed = z
      .object({
        status: z.string(),
        output: z.unknown().optional(),
        error: z.string().nullable().optional(),
      })
      .parse(await pollResponse.json());
    if (parsed.status === "starting" || parsed.status === "processing") {
      return { status: "processing", detail: parsed.status };
    }
    if (parsed.status !== "succeeded") {
      throw new Error(`Replicate generatsiyasi xatolik bilan tugadi: ${parsed.error ?? parsed.status}`);
    }
    videoUrl = extractVideoUrl(parsed.output);
  }

  if (!videoUrl) throw new Error("Video provayderi tayyor videoning manzilini qaytarmadi.");
  const videoResponse = await fetch(videoUrl);
  if (!videoResponse.ok) {
    throw new Error(`Yaratilgan videoni yuklab bo‘lmadi: HTTP ${videoResponse.status}`);
  }
  const buffer = await videoResponse.arrayBuffer();
  if (buffer.byteLength === 0) throw new Error("Yaratilgan video bo‘sh chiqdi.");
  if (buffer.byteLength > MAX_GENERATED_VIDEO_BYTES) {
    throw new Error("Yaratilgan video 400 MB dan katta.");
  }
  const ownerKey = await ownerKeyFor(data.ownerToken);
  const blobPath = `justedit/${ownerKey}/media/${crypto.randomUUID()}-${crypto.randomUUID()}`;
  await put(blobPath, new Blob([buffer], { type: "video/mp4" }), {
    access: "private",
    contentType: "video/mp4",
    addRandomSuffix: false,
    allowOverwrite: false,
  });
  const downloadUrl = await createProjectAssetDownloadUrl(blobPath);
  const asset: JustEditMediaAsset = {
    id: crypto.randomUUID(),
    name: `${job.provider}-video-${Date.now()}.mp4`,
    kind: "video",
    mimeType: "video/mp4",
    size: buffer.byteLength,
    duration: 0,
    width: 0,
    height: 0,
    createdAt: Date.now(),
    blobPath,
    remoteUrl: downloadUrl,
    source: "generated",
  };
  return { status: "completed", asset };
}

export type JustEditVideoGenerationJob = JustEditVideoJob;
