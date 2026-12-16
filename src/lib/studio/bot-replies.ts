// What the Telegram bot answers to a chat message. Pure, so it is shared by the webhook and its tests.
import { z } from "zod";

/** Telegram lets a bot download files of up to 20 MB. */
export const BOT_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024;

export const BOT_COMMANDS = [
  { command: "start", description: "Botni ishga tushirish" },
  { command: "video", description: "Qo‘shiqdan video yasash" },
  { command: "yordam", description: "Qanday ishlaydi" },
  { command: "kanal", description: "Telegram kanalimiz" },
  { command: "aloqa", description: "Muallif bilan bog‘lanish" },
];

const media = z.object({
  file_id: z.string().min(1).max(300),
  file_size: z.number().optional(),
  file_name: z.string().optional(),
  title: z.string().optional(),
  mime_type: z.string().optional(),
});

export const botUpdateSchema = z.object({
  message: z
    .object({
      chat: z.object({ id: z.number(), type: z.string() }),
      text: z.string().optional(),
      audio: media.optional(),
      voice: media.optional(),
      video: media.optional(),
      video_note: media.optional(),
      document: media.optional(),
    })
    .optional(),
});
export type BotUpdate = z.infer<typeof botUpdateSchema>;

type Button = { text: string; web_app: { url: string } } | { text: string; url: string };
export type BotReply = {
  method: "sendMessage";
  chat_id: number;
  text: string;
  reply_markup?: { inline_keyboard: Button[][] };
};

const CHANNEL: Button = { text: "📣 Kanal", url: "https://t.me/strywm" };
const INSTAGRAM: Button = { text: "📸 Instagram", url: "https://instagram.com/justlsarvar" };
const AUTHOR: Button = { text: "✉️ Muallifga yozish", url: "https://t.me/abduvosilovs" };

const HELP = [
  "1. Menga qo‘shiq (MP3), ovozli xabar yoki video yuboring.",
  "2. Chiqqan «🎬 Videoni yasash» tugmasini bosing.",
  "3. So‘zlar kod kabi yoziladigan video tayyor bo‘lgach, uni shu chatga o‘zim tashlab beraman.",
  "",
  "Kuniga 3 ta video bepul. Fayl 20 MB dan katta bo‘lsa, studiyani ochib o‘sha yerda yuklang.",
].join("\n");

/** The bot's answer to one update, or null when it should stay silent (groups, unknown content). */
export function replyForUpdate(update: BotUpdate, appUrl: string): BotReply | null {
  const message = update.message;
  if (!message || message.chat.type !== "private") return null;
  const open = (text: string, url = appUrl): Button => ({ text, web_app: { url } });
  const say = (text: string, rows: Button[][]): BotReply => ({
    method: "sendMessage",
    chat_id: message.chat.id,
    text,
    reply_markup: { inline_keyboard: rows },
  });

  const document = message.document;
  const documentName = document?.file_name ?? "";
  const supportedDocumentExtension = /\.(mp3|m4a|wav|ogg|oga|opus|mp4|mov|webm)$/i.test(documentName);
  const documentIsMedia = document && (/^(audio|video)\//.test(document.mime_type ?? "") || supportedDocumentExtension);
  const file = message.audio ?? message.voice ?? message.video ?? message.video_note ?? (documentIsMedia ? document : undefined);
  if (file) {
    if ((file.file_size ?? 0) > BOT_DOWNLOAD_MAX_BYTES) {
      return say("Bu fayl 20 MB dan katta — bot uni ola olmaydi. Studiyani ochib, faylni o‘sha yerda yuklang.", [
        [open("🚀 Studiyani ochish")],
      ]);
    }
    const extensionByMime: Record<string, string> = {
      "audio/mpeg": ".mp3",
      "audio/mp4": ".m4a",
      "audio/wav": ".wav",
      "audio/x-wav": ".wav",
      "audio/ogg": ".ogg",
      "audio/opus": ".opus",
      "video/mp4": ".mp4",
      "video/quicktime": ".mov",
      "video/webm": ".webm",
    };
    const rawName = file.file_name ?? file.title ?? "qoshiq";
    const safeBase = rawName.replace(/[\\/\u0000-\u001f<>:"|?*]/g, "-").trim().slice(0, 48) || "qoshiq";
    const hasExtension = /\.[a-z0-9]{2,5}$/i.test(safeBase);
    const extension = extensionByMime[file.mime_type ?? ""] ?? (message.voice ? ".ogg" : message.video || message.video_note ? ".mp4" : ".mp3");
    const name = (hasExtension ? safeBase : `${safeBase}${extension}`).slice(0, 60);
    const url = `${appUrl}?tgfile=${encodeURIComponent(file.file_id)}&tgname=${encodeURIComponent(name)}`;
    return say("🎵 Qabul qildim! Tugmani bosing — video o‘zi yasaladi va tayyor bo‘lgach shu chatga keladi.", [
      [open("🎬 Videoni yasash", url)],
    ]);
  }

  const command = (message.text ?? "").trim().split(/[\s@]/)[0]?.toLowerCase();
  switch (command) {
    case "/start":
      return say(`Salom! Men JustCup — qo‘shiq so‘zlarini kod kabi yozadigan video yasayman.\n\n${HELP}`, [
        [open("🚀 Studiyani ochish")],
        [CHANNEL, INSTAGRAM],
      ]);
    case "/video":
    case "/app":
      return say("Qo‘shiqni shu chatga yuboring yoki studiyani ochib yuklang.", [[open("🚀 Studiyani ochish")]]);
    case "/yordam":
    case "/help":
      return say(HELP, [[open("🚀 Studiyani ochish")]]);
    case "/kanal":
      return say("Yangiliklar va namunalar kanalimizda:", [[CHANNEL, INSTAGRAM]]);
    case "/aloqa":
      return say("Savol yoki taklif bo‘lsa, muallifga yozing:", [[AUTHOR]]);
    default:
      return say("Menga qo‘shiq, ovozli xabar yoki video yuboring — undan video yasab beraman. Yordam: /yordam", [
        [open("🚀 Studiyani ochish")],
      ]);
  }
}
