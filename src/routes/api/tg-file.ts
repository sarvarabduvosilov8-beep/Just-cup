import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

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
          const contentType = telegramResponse.headers.get("content-type") ?? "application/octet-stream";
          const extension = contentType.includes("ogg") ? "ogg" : contentType.includes("mp4") ? "mp4" : contentType.includes("wav") ? "wav" : "mp3";
          const path = `temp/audio/${crypto.randomUUID()}-telegram.${extension}`;
          const { error: uploadError } = await supabaseAdmin.storage
            .from("justcup-temp")
            .upload(path, media, { contentType, upsert: false });
          if (uploadError) {
            console.error("[telegram] temporary storage upload failed", uploadError);
            return Response.json({ error: "Telegram faylini vaqtincha saqlab bo‘lmadi.", detail: "Storage upload failed" }, { status: 502 });
          }
          const { data: signed, error: signedError } = await supabaseAdmin.storage
            .from("justcup-temp")
            .createSignedUrl(path, 300);
          if (signedError || !signed?.signedUrl) {
            await supabaseAdmin.storage.from("justcup-temp").remove([path]);
            console.error("[telegram] temporary download URL failed", signedError);
            return Response.json({ error: "Telegram faylini ochish manzili yaratilmadi.", detail: "Signed URL failed" }, { status: 502 });
          }
          return Response.json({ path, downloadUrl: signed.signedUrl, contentType });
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
