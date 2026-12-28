// What the Telegram bot answers to a chat message. Pure, so it is shared by the webhook and its tests.
import { z } from "zod";

/** Telegram lets a bot download files of up to 20 MB. */
export const BOT_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024;

export const BOT_COMMANDS = [
  { command: "start", description: "Botni ishga tushirish" },
  { command: "video", description: "Qo‘shiqdan video yasash" },
  { command: "library", description: "Saqlangan videolar" },
  { command: "yordam", description: "Qanday ishlaydi" },
];

export const ADMIN_BOT_COMMANDS = [
  { command: "stats", description: "7 kunlik foydalanish statistikasi" },
  { command: "setup", description: "Bot menyusi va webhookni yangilash" },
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
      from: z.object({ id: z.number(), is_bot: z.boolean().optional() }).optional(),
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

type InlineButton = { text: string; web_app: { url: string } } | { text: string; url: string };
type KeyboardButton = { text: string; web_app?: { url: string } };
type ReplyMarkup =
  | { inline_keyboard: InlineButton[][] }
  | {
      keyboard: KeyboardButton[][];
      resize_keyboard: true;
      is_persistent: true;
      input_field_placeholder: string;
    };
export type BotReply = {
  method: "sendMessage";
  chat_id: number;
  text: string;
  reply_markup?: ReplyMarkup;
};

const CHANNEL: InlineButton = { text: "📣 Kanal", url: "https://t.me/strywm" };
const INSTAGRAM: InlineButton = { text: "📸 Instagram", url: "https://instagram.com/justlsarvar" };
const AUTHOR: InlineButton = { text: "✉️ Muallifga yozish", url: "https://t.me/abduvosilovs" };

const HELP = [
  "1. Menga qo‘shiq (MP3), ovozli xabar yoki video yuboring.",
  "2. Chiqqan «🎬 Videoni yasash» tugmasini bosing.",
  "3. So‘zlar kod kabi yoziladigan video tayyor bo‘lgach, uni shu chatga o‘zim tashlab beraman.",
  "",
  "Kuniga 3 ta video bepul. Fayl 20 MB dan katta bo‘lsa, studiyani ochib o‘sha yerda yuklang.",
].join("\n");

export function botActionForText(text: string | undefined): string {
  const value = (text ?? "").trim();
  const first = value.split(/[\s@]/)[0]?.toLowerCase() ?? "";
  if (first.startsWith("/")) return first.split("@")[0] ?? "";
  if (value === "📚 Kutubxona") return "/library";
  if (value === "🎬 Studiya") return "/video";
  if (value === "📊 7 kunlik statistika") return "/stats";
  if (value === "⚙️ Botni sozlash") return "/setup";
  return first;
}

/** The bot's answer to one update, or null when it should stay silent (groups, unknown content). */
export function replyForUpdate(update: BotUpdate, appUrl: string, isAdmin = false): BotReply | null {
  const message = update.message;
  if (!message || message.chat.type !== "private") return null;
  const open = (text: string, url = appUrl): InlineButton => ({ text, web_app: { url } });
  const keyboardButton = (text: string, url = appUrl): KeyboardButton => ({ text, web_app: { url } });
  const libraryUrl = new URL(appUrl);
  libraryUrl.searchParams.set("library", "send");
  const homeKeyboard: KeyboardButton[][] = [
    [keyboardButton("🎬 Studiya"), keyboardButton("📚 Kutubxona", libraryUrl.toString())],
  ];
  if (isAdmin) homeKeyboard.push([{ text: "📊 7 kunlik statistika" }, { text: "⚙️ Botni sozlash" }]);
  const say = (text: string, replyMarkup: ReplyMarkup = {
    keyboard: homeKeyboard,
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: "Qo‘shiq, video yoki buyruq yuboring…",
  }): BotReply => ({
    method: "sendMessage",
    chat_id: message.chat.id,
    text,
    reply_markup: replyMarkup,
  });

  const document = message.document;
  const documentName = document?.file_name ?? "";
  const supportedDocumentExtension = /\.(mp3|m4a|wav|ogg|oga|opus|mp4|mov|webm)$/i.test(documentName);
  const documentIsMedia = document && (/^(audio|video)\//.test(document.mime_type ?? "") || supportedDocumentExtension);
  const file = message.audio ?? message.voice ?? message.video ?? message.video_note ?? (documentIsMedia ? document : undefined);
  if (file) {
    if ((file.file_size ?? 0) > BOT_DOWNLOAD_MAX_BYTES) {
      return say("Bu fayl 20 MB dan katta — bot uni ola olmaydi. Studiyani ochib, faylni o‘sha yerda yuklang.", {
        inline_keyboard: [[open("🚀 Studiyani ochish")]],
      });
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
    // eslint-disable-next-line no-control-regex
    const safeBase = rawName.replace(/[\\/\u0000-\u001f<>:"|?*]/g, "-").trim().slice(0, 48) || "qoshiq";
    const hasExtension = /\.[a-z0-9]{2,5}$/i.test(safeBase);
    const extension = extensionByMime[file.mime_type ?? ""] ?? (message.voice ? ".ogg" : message.video || message.video_note ? ".mp4" : ".mp3");
    const name = (hasExtension ? safeBase : `${safeBase}${extension}`).slice(0, 60);
    const url = new URL(appUrl);
    url.searchParams.set("tgfile", file.file_id);
    url.searchParams.set("tgname", name);
    url.search = url.search.replace(/\+/g, "%20");
    return say("🎵 Qabul qildim! Tugmani bosing — video o‘zi yasaladi va tayyor bo‘lgach shu chatga keladi.", {
      inline_keyboard: [[open("🎬 Videoni yasash", url.toString())]],
    });
  }

  const command = botActionForText(message.text);
  switch (command) {
    case "/start":
      return say(`Salom! Men JustCup — qo‘shiq so‘zlarini kod kabi yozadigan video yasayman.\n\n${HELP}`);
    case "/library":
      return say("Saqlangan loyihalaringizni oching va tayyor MP4 ni shu chatga yuboring.");
    case "/video":
    case "/app":
      return say("Qo‘shiqni shu chatga yuboring yoki studiyani ochib yuklang.");
    case "/yordam":
    case "/help":
      return say(HELP);
    case "/kanal":
      return say("Yangiliklar va namunalar kanalimizda:", { inline_keyboard: [[CHANNEL, INSTAGRAM]] });
    case "/aloqa":
      return say("Savol yoki taklif bo‘lsa, muallifga yozing:", { inline_keyboard: [[AUTHOR]] });
    default:
      return say("Menga qo‘shiq, ovozli xabar yoki video yuboring — undan video yasab beraman. Yordam: /yordam");
  }
}
