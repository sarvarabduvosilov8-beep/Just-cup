import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  createTemporaryDownloadUrl,
  removeTemporaryMedia,
  storeTemporaryMedia,
} from "@/lib/media-storage.server";

// Gives the Mini App the song its user sent to the bot. The caller proves who they are with Telegram launch data.
export const Route = createFileRoute("/api/tg-file")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = request.headers.get("Authorization") ?? "";
        const input = z
          .object({
            initData: z.string().min(1).max(8000),
            id: z
              .string()
              .min(1)
              .max(300)
              .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value), "Invalid Telegram file id"),
          })
          .safeParse({
            initData: auth.startsWith("tma ") ? auth.slice(4) : "",
            id: new URL(request.url).searchParams.get("id"),
          });
        if (!input.success) return Response.json({ error: "So‘rov noto‘g‘ri.", detail: "id yoki initData" }, { status: 400 });
        try {
          const { telegramFileResponse } = await import("@/lib/telegram-bot.server");
          const telegramResponse = await telegramFileResponse(input.data.initData, input.data.id);
          if (!telegramResponse.ok) return telegramResponse;

          const media = await telegramResponse.blob();
          const responseType =
            telegramResponse.headers.get("content-type") ?? "application/octet-stream";
          const extension = responseType.includes("ogg")
            ? "ogg"
            : responseType.includes("mp4")
              ? "mp4"
              : responseType.includes("wav")
                ? "wav"
                : "mp3";
          const inferredContentTypes: Record<string, string> = {
            ogg: "audio/ogg",
            mp4: "video/mp4",
            wav: "audio/wav",
          };
          const contentType =
            responseType === "application/octet-stream"
              ? inferredContentTypes[extension] ?? "audio/mpeg"
              : responseType;
          const path = `temp/audio/${crypto.randomUUID()}-telegram.${extension}`;
          await storeTemporaryMedia(path, media, contentType);
          try {
            const downloadUrl = await createTemporaryDownloadUrl(path);
            return Response.json({ path, downloadUrl, contentType });
          } catch (error) {
            await removeTemporaryMedia(path).catch(() => undefined);
            throw error;
          }
        } catch (error) {
          console.error("[telegram] file proxy failed", error);
          return Response.json(
            { error: "Botdagi faylni yuklab bo‘lmadi. Qayta urinib ko‘ring.", detail: "Telegram serveriga ulanishda xatolik" },
            { status: 502 },
          );
        }
      },
    },
  },
});
