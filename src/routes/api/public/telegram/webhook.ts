import { createFileRoute } from "@tanstack/react-router";
import { botActionForText, botUpdateSchema, replyForUpdate } from "@/lib/studio/bot-replies";
import {
  isTelegramAdmin,
  readAdminOverviewForTelegram,
  setupTelegramBotForTelegram,
} from "@/lib/studio.server";

// Telegram calls this for every message sent to the bot. The answer is returned in the response body
// ("webhook reply"), so no outbound call to Telegram is needed for ordinary replies.
export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const telegramToken = process.env["TELEGRAM_BOT_TOKEN"];
        if (!telegramToken) return new Response("Not configured", { status: 500 });
        const { webhookSecret, sameSecret } = await import("@/lib/telegram-bot.server");
        const given = request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
        if (!sameSecret(given, await webhookSecret(telegramToken))) return new Response("Unauthorized", { status: 401 });

        const rawBody = await request.text();
        if (new TextEncoder().encode(rawBody).byteLength > 64 * 1024) {
          return new Response("Payload too large", { status: 413 });
        }
        let payload: unknown = null;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const update = botUpdateSchema.safeParse(payload);
        const configuredUrl = process.env["PUBLIC_APP_URL"];
        if (!configuredUrl) return new Response("PUBLIC_APP_URL sozlanmagan", { status: 500 });
        let appUrl: URL;
        try {
          appUrl = new URL(configuredUrl);
        } catch {
          return new Response("PUBLIC_APP_URL noto‘g‘ri sozlangan", { status: 500 });
        }
        if (appUrl.protocol !== "https:") return new Response("HTTPS required", { status: 500 });
        if (!update.success) return Response.json({ ok: true });

        const message = update.data.message;
        if (!message || message.chat.type !== "private") return Response.json({ ok: true });
        const userId = message.from?.id;
        const action = botActionForText(message.text);
        if (action === "/stats" || action === "/setup") {
          const authorized = userId !== undefined && isTelegramAdmin(userId);
          const baseReply = replyForUpdate(update.data, appUrl.toString(), authorized);
          if (!baseReply) return Response.json({ ok: true });
          if (!authorized || userId === undefined) {
            return Response.json({ ...baseReply, text: "Bu buyruq faqat admin uchun." });
          }

          if (action === "/stats") {
            try {
              const overview = await readAdminOverviewForTelegram(userId);
              const days = overview.days.map((day) => `${day.day}: ${day.videos} ta video · ${day.visitors} foydalanuvchi`);
              return Response.json({
                ...baseReply,
                text: [
                  "📊 So‘nggi 7 kun",
                  `Jami videolar: ${overview.totalVideos}`,
                  `Faol foydalanuvchilar: ${overview.activeVisitors}`,
                  "",
                  ...days,
                ].join("\n"),
              });
            } catch (error) {
              console.error("[telegram] admin stats failed", error);
              return Response.json({ ...baseReply, text: "Statistikani yuklab bo‘lmadi. Qayta urinib ko‘ring." });
            }
          }

          try {
            const result = await setupTelegramBotForTelegram(userId);
            const text = result.ok
              ? result.commandsConfigured
                ? "✅ Bot menyusi va webhook yangilandi."
                : `⚠️ Webhook yangilandi, lekin buyruqlar menyusi sozlanmadi: ${result.detail ?? "Telegram xatosi"}`
              : `❌ ${result.error ?? "Botni sozlab bo‘lmadi."}${result.detail ? `\n${result.detail}` : ""}`;
            return Response.json({ ...baseReply, text });
          } catch (error) {
            console.error("[telegram] admin setup failed", error);
            return Response.json({ ...baseReply, text: "Bot sozlamalarini yangilab bo‘lmadi. Qayta urinib ko‘ring." });
          }
        }

        return Response.json(replyForUpdate(update.data, appUrl.toString(), userId !== undefined && isTelegramAdmin(userId)) ?? { ok: true });
      },
    },
  },
});
