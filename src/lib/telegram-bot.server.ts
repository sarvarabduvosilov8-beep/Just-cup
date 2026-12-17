// Server-only: the bot's webhook secret and fetching a file a user sent to the bot.
import { z } from "zod";
import { BOT_DOWNLOAD_MAX_BYTES } from "./studio/bot-replies";
import { verifyInitData } from "./studio/telegram-init-data";

const TELEGRAM_API = "https://api.telegram.org";

/** Secret Telegram echoes on every webhook call; derived so the setup command and the route agree. */
export async function webhookSecret(telegramToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`telegram-webhook:${telegramToken}`));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function fail(status: number, error: string, detail: string): Response {
  return Response.json({ error, detail }, { status });
}

/** Enforces the Telegram media limit even when the upstream omits Content-Length. */
export async function boundedTelegramDownload(download: Response, maxBytes = BOT_DOWNLOAD_MAX_BYTES): Promise<Response> {
  if (!download.ok || !download.body) {
    return fail(502, "Faylni yuklab bo‘lmadi.", `file ${download.status}`);
  }

  const contentLengthHeader = download.headers.get("content-length");
  const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
  if (contentLength !== null && Number.isFinite(contentLength) && contentLength > maxBytes) {
    await download.body.cancel().catch(() => undefined);
    return fail(413, "Fayl 20 MB dan katta.", "content-length");
  }

  const reader = download.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return fail(413, "Fayl 20 MB dan katta.", "stream-size");
      }
      chunks.push(new Uint8Array(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    console.error("[telegram] bounded download failed", error);
    return fail(502, "Faylni yuklab bo‘lmadi.", "download stream failed");
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new Response(body, {
    headers: {
      "Content-Type": download.headers.get("Content-Type") ?? "application/octet-stream",
      "Content-Length": String(totalBytes),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Streams a file sent to the bot back to the Mini App, only for launch data Telegram signed. */
export async function telegramFileResponse(initData: string, fileId: string): Promise<Response> {
  const telegramToken = process.env["TELEGRAM_BOT_TOKEN"];
  if (!telegramToken) return fail(500, "Telegram bot hali ulanmagan.", "TELEGRAM_BOT_TOKEN topilmadi");
  const apiBase = `${TELEGRAM_API}/bot${telegramToken}`;
  const headers = {
    "User-Agent": "JustCup/1.0",
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const call = (method: string, body: unknown) =>
    fetch(`${apiBase}/${method}`, { method: "POST", headers, body: JSON.stringify(body) });

  const meResponse = await call("getMe", {});
  if (!meResponse.ok) {
    console.error("[telegram] getMe failed", meResponse.status, (await meResponse.text()).slice(0, 300));
    return fail(502, "Telegram botga ulanib bo‘lmadi.", `getMe ${meResponse.status}`);
  }
  const me = z.object({ result: z.object({ id: z.number() }) }).safeParse(await meResponse.json());
  if (!me.success) return fail(502, "Telegram botga ulanib bo‘lmadi.", "getMe javobi noto‘g‘ri");
  if ((await verifyInitData(initData, me.data.result.id)) === null) {
    return fail(401, "Telegram hisobingiz tasdiqlanmadi. Botdan qayta oching.", "initData imzosi yaroqsiz yoki eskirgan");
  }

  const fileResponse = await call("getFile", { file_id: fileId });
  if (!fileResponse.ok) {
    const text = (await fileResponse.text()).slice(0, 200);
    console.error("[telegram] getFile failed", fileResponse.status, text);
    return fail(502, "Bot faylni ola olmadi. Qo‘shiqni botga qayta yuboring.", `getFile ${fileResponse.status}: ${text}`);
  }
  const file = z
    .object({ result: z.object({ file_path: z.string(), file_size: z.number().optional() }) })
    .safeParse(await fileResponse.json());
  if (!file.success) return fail(502, "Bot faylni ola olmadi.", "getFile javobi noto‘g‘ri");
  if ((file.data.result.file_size ?? 0) > BOT_DOWNLOAD_MAX_BYTES) return fail(413, "Fayl 20 MB dan katta.", "file_size");

  const download = await fetch(`${TELEGRAM_API}/file/bot${telegramToken}/${file.data.result.file_path}`, {
    headers: { "User-Agent": "JustCup/1.0" },
  });
  if (!download.ok) console.error("[telegram] file download failed", download.status);
  return boundedTelegramDownload(download);
}
