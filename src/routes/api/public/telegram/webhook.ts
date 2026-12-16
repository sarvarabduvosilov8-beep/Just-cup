import { createFileRoute } from "@tanstack/react-router";
import { botUpdateSchema, replyForUpdate } from "@/lib/studio/bot-replies";

// Telegram calls this for every message sent to the bot. The answer is returned in the response body
// ("webhook reply"), so no outbound call to Telegram is needed.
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
        const reply = update.success ? replyForUpdate(update.data, appUrl.toString()) : null;
        return Response.json(reply ?? { ok: true });
      },
    },
  },
});
