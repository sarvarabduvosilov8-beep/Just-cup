// Server-only helpers for the studio: admin session, daily usage and the Groq Whisper call.
import { getRequestIP, useSession } from "@tanstack/react-start/server";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { DAILY_LIMIT, type StudioStatus } from "./studio/limits";
import { BOT_COMMANDS } from "./studio/bot-replies";

const MAX_FAILED_LOGINS = 10;
const TEMP_MEDIA_BUCKET = "justcup-temp";
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
const MAX_VIDEO_BYTES = 49 * 1024 * 1024;
const TELEGRAM_API = "https://api.telegram.org";

type MediaKind = "audio" | "video";

function safeMediaName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-").slice(-80) || "upload.bin";
}

function isTemporaryMediaPath(path: string): boolean {
  return /^temp\/(?:audio|video)\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[a-zA-Z0-9._-]{1,80}$/.test(path);
}

/** Creates a one-use signed upload URL so large media bypasses Vercel's function body limit. */
export async function createMediaUploadTicket(input: {
  kind: MediaKind;
  fileName: string;
  contentType: string;
  size: number;
  initData?: string;
}): Promise<{ path: string; token: string }> {
  const limit = input.kind === "audio" ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES;
  if (input.kind === "audio") {
    const admin = await isAdmin();
    if (!admin && (await readCount(await visitorKey())) >= DAILY_LIMIT) {
      throw new Error(`Bugungi ${DAILY_LIMIT} ta bepul video limiti tugadi.`);
    }
  } else {
    const telegramToken = process.env["TELEGRAM_BOT_TOKEN"];
    if (!telegramToken || !input.initData) throw new Error("Video yuborish uchun Telegram Mini App orqali kiring.");
    const meResponse = await fetch(`${TELEGRAM_API}/bot${telegramToken}/getMe`, { headers: { "User-Agent": "JustCup/1.0" } });
    if (!meResponse.ok) throw new Error("Telegram botni tasdiqlab bo‘lmadi.");
    const me = z.object({ result: z.object({ id: z.number() }) }).safeParse(await meResponse.json());
    if (!me.success) throw new Error("Telegram bot javobi noto‘g‘ri.");
    const { verifyInitData } = await import("./studio/telegram-init-data");
    if ((await verifyInitData(input.initData, me.data.result.id)) === null) {
      throw new Error("Telegram Mini App sessiyasi tasdiqlanmadi.");
    }
  }
  const correctType = input.kind === "audio" ? input.contentType.startsWith("audio/") : input.contentType === "video/mp4";
  if (!correctType) throw new Error("Yuklanayotgan fayl turi noto‘g‘ri.");
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > limit) {
    throw new Error(input.kind === "audio" ? "Audio fayl 24 MB dan kichik bo‘lishi kerak." : "Video 49 MB dan kichik bo‘lishi kerak.");
  }
  const path = `temp/${input.kind}/${crypto.randomUUID()}-${safeMediaName(input.fileName)}`;
  const { data, error } = await supabaseAdmin.storage.from(TEMP_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.token) {
    console.error("[storage] signed upload URL failed", error);
    throw new Error("Vaqtinchalik fayl yuklash manzili yaratilmadi. Supabase Storage bucket sozlamasini tekshiring.");
  }
  return { path: data.path, token: data.token };
}

async function takeTemporaryMedia(path: string, kind: MediaKind): Promise<File> {
  if (!isTemporaryMediaPath(path) || !path.startsWith(`temp/${kind}/`)) {
    throw new Error("Vaqtinchalik fayl manzili noto‘g‘ri.");
  }
  const { data, error } = await supabaseAdmin.storage.from(TEMP_MEDIA_BUCKET).download(path);
  if (error || !data) throw new Error(`Yuklangan fayl topilmadi: ${error?.message ?? "no data"}`);
  const limit = kind === "audio" ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES;
  if (data.size < 1 || data.size > limit) {
    await supabaseAdmin.storage.from(TEMP_MEDIA_BUCKET).remove([path]).catch(() => undefined);
    throw new Error("Yuklangan fayl hajmi ruxsat etilgan chegaradan tashqarida.");
  }
  const fileName = kind === "audio" ? "audio.wav" : "justcup.mp4";
  return new File([data], fileName, { type: data.type || (kind === "audio" ? "audio/wav" : "video/mp4") });
}

async function removeTemporaryMedia(path: string): Promise<void> {
  if (!isTemporaryMediaPath(path)) return;
  const { error } = await supabaseAdmin.storage.from(TEMP_MEDIA_BUCKET).remove([path]);
  if (error) console.warn("[storage] temporary media cleanup failed", error.message);
}

export async function deleteTemporaryMedia(path: string): Promise<void> {
  await removeTemporaryMedia(path);
}

export async function transcribeUploadedAudio(path: string): Promise<TranscribeResult> {
  try {
    const file = await takeTemporaryMedia(path, "audio");
    return await transcribeWithGroq(file);
  } finally {
    await removeTemporaryMedia(path);
  }
}

export async function sendUploadedVideoToTelegram(input: {
  path: string;
  initData: string;
  title: string;
  width: number;
  height: number;
}): Promise<SendResult> {
  try {
    const video = await takeTemporaryMedia(input.path, "video");
    return await sendVideoToTelegram({
      video,
      initData: input.initData,
      title: input.title,
      width: input.width,
      height: input.height,
    });
  } finally {
    await removeTemporaryMedia(input.path);
  }
}

function sessionConfig() {
  const password = process.env["SESSION_SECRET"];
  if (!password) throw new Error("SESSION_SECRET is not set");
  return {
    password,
    name: "justcup-admin",
    maxAge: 60 * 60 * 24 * 30,
    // sameSite none: the preview runs inside an iframe, which drops Lax cookies
    cookie: { sameSite: "none" as const, secure: true, httpOnly: true, path: "/" },
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function today(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
}

async function visitorKey(prefix = ""): Promise<string> {
  const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
  return prefix + (await sha256(`${ip}|${process.env["SESSION_SECRET"] ?? ""}`));
}

async function readCount(key: string): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("daily_usage")
    .select("count")
    .eq("visitor_key", key)
    .eq("day", today())
    .maybeSingle();
  if (error) throw new Error(`daily_usage read failed: ${error.message}`);
  return data?.count ?? 0;
}

async function bump(key: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc("bump_daily_usage", { p_key: key, p_day: today() });
  if (error) throw new Error(`daily_usage bump failed: ${error.message}`);
}

export async function isAdmin(): Promise<boolean> {
  const session = await useSession<{ admin?: boolean }>(sessionConfig());
  return session.data.admin === true;
}

export async function readStatus(): Promise<StudioStatus> {
  const admin = await isAdmin();
  const usedToday = admin ? 0 : await readCount(await visitorKey());
  return { isAdmin: admin, usedToday, limit: DAILY_LIMIT };
}


export type AdminOverview = {
  totalVideos: number;
  activeVisitors: number;
  days: { day: string; videos: number; visitors: number }[];
};

function lastSevenTashkentDays(): string[] {
  const now = new Date(Date.now() + 5 * 60 * 60 * 1000);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setUTCDate(now.getUTCDate() - (6 - index));
    return date.toISOString().slice(0, 10);
  });
}

/** Aggregated usage only; visitor hashes are never returned to the browser. */
export async function readAdminOverview(): Promise<AdminOverview> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const days = lastSevenTashkentDays();
  const { data, error } = await supabaseAdmin
    .from("daily_usage")
    .select("day,count,visitor_key")
    .gte("day", days[0] ?? today())
    .order("day", { ascending: true })
    .range(0, 4999);
  if (error) throw new Error(`admin overview read failed: ${error.message}`);

  const buckets = new Map(days.map((day) => [day, { day, videos: 0, visitorKeys: new Set<string>() }]));
  const allVisitorKeys = new Set<string>();
  for (const row of data ?? []) {
    const bucket = buckets.get(row.day);
    if (!bucket) continue;
    bucket.videos += row.count;
    bucket.visitorKeys.add(row.visitor_key);
    allVisitorKeys.add(row.visitor_key);
  }
  const result = [...buckets.values()].map((bucket) => ({
    day: bucket.day,
    videos: bucket.videos,
    visitors: bucket.visitorKeys.size,
  }));
  return {
    totalVideos: result.reduce((sum, day) => sum + day.videos, 0),
    activeVisitors: allVisitorKeys.size,
    days: result,
  };
}

export type LoginResult = { ok: true } | { ok: false; error: string };

export async function loginAdmin(password: string): Promise<LoginResult> {
  const expected = process.env["ADMIN_PASSWORD"];
  if (!expected) return { ok: false, error: "Admin paroli hali o‘rnatilmagan." };
  const attemptsKey = await visitorKey("login:");
  if ((await readCount(attemptsKey)) >= MAX_FAILED_LOGINS) {
    return { ok: false, error: "Juda ko‘p noto‘g‘ri urinish. Ertaga qayta urinib ko‘ring." };
  }
  if (!sameText(await sha256(password), await sha256(expected))) {
    await bump(attemptsKey);
    return { ok: false, error: "Parol noto‘g‘ri." };
  }
  const session = await useSession<{ admin?: boolean }>(sessionConfig());
  await session.update({ admin: true });
  return { ok: true };
}

export async function logoutAdmin(): Promise<void> {
  const session = await useSession<{ admin?: boolean }>(sessionConfig());
  await session.clear();
}

const groqSchema = z.object({
  text: z.string().optional(),
  words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })).optional(),
  segments: z.array(z.object({ text: z.string(), start: z.number(), end: z.number() })).optional(),
});

export type TimedWord = { text: string; start: number; end: number };
export type TranscribeResult =
  | { ok: true; words: TimedWord[]; usedToday: number }
  | { ok: false; error: string; detail: string | null; limitReached: boolean };

function fail(error: string, detail: string | null = null, limitReached = false): TranscribeResult {
  return { ok: false, error, detail, limitReached };
}

function wordsFrom(parsed: z.infer<typeof groqSchema>): TimedWord[] {
  if (parsed.words && parsed.words.length > 0) {
    return parsed.words.map((w) => ({ text: w.word.trim(), start: w.start, end: w.end }));
  }
  // no word timings: spread each segment's words evenly over the segment
  return (parsed.segments ?? []).flatMap((segment) => {
    const parts = segment.text.trim().split(/\s+/).filter(Boolean);
    const step = (segment.end - segment.start) / Math.max(1, parts.length);
    return parts.map((text, i) => ({
      text,
      start: segment.start + i * step,
      end: segment.start + (i + 1) * step,
    }));
  });
}

export async function transcribeWithGroq(file: File): Promise<TranscribeResult> {
  const apiKey = process.env["GROQ_API_KEY"];
  if (!apiKey) return fail("Groq kaliti hali kiritilmagan.", "GROQ_API_KEY topilmadi");

  const admin = await isAdmin();
  const key = await visitorKey();
  const used = admin ? 0 : await readCount(key);
  if (!admin && used >= DAILY_LIMIT) {
    return fail(`Bugungi ${DAILY_LIMIT} ta bepul video tugadi. Ertaga yana urinib ko‘ring.`, null, true);
  }

  const form = new FormData();
  form.append("file", file, "audio.wav");
  form.append("model", "whisper-large-v3");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("timestamp_granularities[]", "segment");

  let response: Response;
  try {
    response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      // An explicit User-Agent keeps Groq's firewall from rejecting the server's request with 403.
      headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": "JustCup/1.0", Accept: "application/json" },
      body: form,
    });
  } catch (error) {
    console.error("[groq] network error", error);
    return fail("Groq xizmatiga ulanib bo‘lmadi.", error instanceof Error ? error.message : String(error));
  }

  const raw = await response.text();
  if (!response.ok) {
    console.error("[groq] error", response.status, raw.slice(0, 500));
    let message = raw.slice(0, 200).replace(/<[^>]*>/g, " ").trim();
    try {
      const body = z.object({ error: z.object({ message: z.string() }) }).safeParse(JSON.parse(raw));
      if (body.success) message = body.data.error.message;
    } catch {
      // keep the raw text
    }
    const reasons: Record<number, string> = {
      401: "Groq kaliti noto‘g‘ri yoki bekor qilingan.",
      403: "Groq so‘rovni rad etdi (403).",
      413: "Fayl Groq uchun juda katta.",
      429: "Groq limiti tugadi, birozdan so‘ng urinib ko‘ring.",
    };
    return fail(
      reasons[response.status] ?? "Groq subtitr chiqarishda xatolik qaytardi.",
      `Groq ${response.status}: ${message}`,
    );
  }

  let parsed: z.infer<typeof groqSchema>;
  try {
    parsed = groqSchema.parse(JSON.parse(raw));
  } catch (error) {
    console.error("[groq] unexpected response", error);
    return fail("Groq kutilmagan javob qaytardi.", raw.slice(0, 200));
  }
  const words = wordsFrom(parsed).filter((w) => w.text.length > 0);
  if (words.length === 0) {
    return fail("Qo‘shiqda so‘z topilmadi. Vokalli qo‘shiq yuklab ko‘ring.", "Whisper bo‘sh matn qaytardi");
  }
  if (!admin) await bump(key);
  return { ok: true, words, usedToday: admin ? 0 : used + 1 };
}

// --- Telegram bot: deliver the finished video to the person who opened the mini app ---
export type SendResult = { ok: true } | { ok: false; error: string; detail: string | null };

export type TelegramSetupResult = {
  ok: boolean;
  error?: string;
  detail?: string | null;
  webhookUrl?: string;
  commandsConfigured?: boolean;
};

/** Configure the Telegram webhook and command menu from the authenticated admin panel. */
export async function setupTelegramBot(): Promise<TelegramSetupResult> {
  if (!(await isAdmin())) return { ok: false, error: "Bu amal uchun admin sifatida kiring." };

  const telegramToken = process.env["TELEGRAM_BOT_TOKEN"];
  if (!telegramToken) {
    return {
      ok: false,
      error: "Telegram bot tokeni kiritilmagan.",
      detail: "TELEGRAM_BOT_TOKEN",
    };
  }

  const { webhookSecret } = await import("@/lib/telegram-bot.server");
  const secret = await webhookSecret(telegramToken);
  const publicAppUrl = process.env["PUBLIC_APP_URL"];
  if (!publicAppUrl) {
    return { ok: false, error: "Saytning HTTPS manzili sozlanmagan.", detail: "PUBLIC_APP_URL" };
  }
  let appUrl: URL;
  try {
    appUrl = new URL(publicAppUrl);
  } catch {
    return { ok: false, error: "PUBLIC_APP_URL noto‘g‘ri formatda.", detail: null };
  }
  if (appUrl.protocol !== "https:") {
    return { ok: false, error: "Telegram Mini App uchun HTTPS manzil kerak.", detail: null };
  }
  const webhookUrl = `${appUrl.origin}/api/public/telegram/webhook`;
  const apiBase = `${TELEGRAM_API}/bot${telegramToken}`;
  const headers = {
    "User-Agent": "JustCup/1.0",
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  async function call(method: string, payload: unknown): Promise<{ ok: boolean; description?: string }> {
    const response = await fetch(`${apiBase}/${method}`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const raw = await response.text();
    if (!response.ok) return { ok: false, description: `HTTP ${response.status}: ${raw.slice(0, 180)}` };
    try {
      const parsed = z.object({ ok: z.boolean(), description: z.string().optional() }).passthrough().parse(JSON.parse(raw));
      return { ok: parsed.ok, description: parsed.description };
    } catch {
      return { ok: false, description: "Telegram javobi JSON formatida emas." };
    }
  }

  const webhook = await call("setWebhook", {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["message"],
    drop_pending_updates: false,
  });
  if (!webhook.ok) {
    return { ok: false, error: "Telegram webhook sozlanmadi.", detail: webhook.description ?? null };
  }

  const commands = await call("setMyCommands", { commands: BOT_COMMANDS });
  return {
    ok: true,
    webhookUrl,
    commandsConfigured: commands.ok,
    detail: commands.ok ? null : commands.description ?? "Buyruqlar menyusini sozlab bo‘lmadi.",
  };
}

export async function sendVideoToTelegram(input: {
  video: File;
  initData: string;
  title: string;
  width: number;
  height: number;
}): Promise<SendResult> {
  const telegramToken = process.env["TELEGRAM_BOT_TOKEN"];
  if (!telegramToken) {
    return { ok: false, error: "Telegram bot hali ulanmagan.", detail: "TELEGRAM_BOT_TOKEN yo‘q" };
  }
  const apiBase = `${TELEGRAM_API}/bot${telegramToken}`;
  const headers = { "User-Agent": "JustCup/1.0", Accept: "application/json" };

  const meResponse = await fetch(`${apiBase}/getMe`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: "{}",
  });
  const meText = await meResponse.text();
  if (!meResponse.ok) {
    console.error("[telegram] getMe failed", meResponse.status, meText.slice(0, 300));
    return { ok: false, error: "Telegram botga ulanib bo‘lmadi.", detail: `getMe ${meResponse.status}` };
  }
  let mePayload: unknown;
  try {
    mePayload = JSON.parse(meText);
  } catch {
    return { ok: false, error: "Telegram botga ulanib bo‘lmadi.", detail: "getMe JSON javobi noto‘g‘ri" };
  }
  const me = z.object({ result: z.object({ id: z.number() }) }).safeParse(mePayload);
  if (!me.success) return { ok: false, error: "Telegram botga ulanib bo‘lmadi.", detail: "getMe javobi noto‘g‘ri" };

  const { verifyInitData } = await import("./studio/telegram-init-data");
  const userId = await verifyInitData(input.initData, me.data.result.id);
  if (userId === null) {
    return {
      ok: false,
      error: "Telegram hisobingiz tasdiqlanmadi. Mini ilovani botdan qayta oching.",
      detail: "initData imzosi yaroqsiz yoki eskirgan",
    };
  }

  const form = new FormData();
  form.append("chat_id", String(userId));
  form.append("video", input.video, "justcup.mp4");
  form.append("caption", `${input.title} — JustCup`);
  form.append("width", String(input.width));
  form.append("height", String(input.height));
  form.append("supports_streaming", "true");
  const response = await fetch(`${apiBase}/sendVideo`, { method: "POST", headers, body: form });
  const text = await response.text();
  let telegramResult: unknown = null;
  try {
    telegramResult = JSON.parse(text);
  } catch {
    // The detailed response below will report a non-JSON response.
  }
  const telegramOk = z.object({ ok: z.boolean(), description: z.string().optional() }).safeParse(telegramResult);
  if (!response.ok || !telegramOk.success || !telegramOk.data.ok) {
    console.error("[telegram] sendVideo failed", response.status, text.slice(0, 500));
    let description = text.slice(0, 200);
    try {
      const body = z.object({ description: z.string() }).safeParse(telegramResult);
      if (body.success) description = body.data.description;
    } catch {
      // keep raw text
    }
    return { ok: false, error: "Bot videoni yubora olmadi.", detail: `Telegram ${response.status}: ${description}` };
  }
  return { ok: true };
}
