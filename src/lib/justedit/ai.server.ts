// Server-only: JustEDIT AI assistant with pluggable text providers (Groq first) and audit logging.
import { get, put } from "@vercel/blob";
import { z } from "zod";
import { isAdmin, readAdminOverview } from "@/lib/studio.server";
import {
  JUSTEDIT_ASPECTS,
  JUSTEDIT_CAPTION_TEMPLATES,
  JUSTEDIT_EFFECTS,
  type JustEditAiPlan,
  type JustEditAspectId,
} from "./schema";
import {
  deleteJustEditProject,
  listJustEditExports,
  listJustEditProjects,
  saveJustEditProject,
} from "./storage.server";
import { createEmptyProject, parseProject, serializeProject } from "./timeline";
import { enforceJustEditRateLimit } from "./rate-limit.server";

const AUDIT_PATH = "justedit/audit.json";
const MAX_AUDIT_ENTRIES = 200;
const MAX_HISTORY_MESSAGES = 20;

type AiContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
type AiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | AiContentPart[] | null;
  tool_calls?: AiToolCall[];
  tool_call_id?: string;
};
type AiToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type AiToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

type AiProviderDefinition = {
  id: string;
  label: string;
  envKey: string;
  baseUrl: string;
  model: () => string;
  visionModel: () => string | null;
  extraHeaders?: Record<string, string>;
};

const PROVIDER_DEFINITIONS: AiProviderDefinition[] = [
  {
    id: "groq",
    label: "Groq",
    envKey: "GROQ_API_KEY",
    baseUrl: "https://api.groq.com/openai/v1",
    model: () => process.env["JUSTEDIT_AI_MODEL"] || "llama-3.3-70b-versatile",
    visionModel: () =>
      process.env["JUSTEDIT_AI_VISION_MODEL"] || "meta-llama/llama-4-scout-17b-16e-instruct",
  },
  {
    id: "openai",
    label: "OpenAI",
    envKey: "OPENAI_API_KEY",
    baseUrl: "https://api.openai.com/v1",
    model: () => process.env["JUSTEDIT_OPENAI_MODEL"] || "gpt-4o-mini",
    visionModel: () => process.env["JUSTEDIT_OPENAI_MODEL"] || "gpt-4o-mini",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    envKey: "OPENROUTER_API_KEY",
    baseUrl: "https://openrouter.ai/api/v1",
    model: () => process.env["JUSTEDIT_OPENROUTER_MODEL"] || "meta-llama/llama-3.3-70b-instruct",
    visionModel: () => process.env["JUSTEDIT_OPENROUTER_MODEL"] || null,
    extraHeaders: { "HTTP-Referer": "https://justcup-vercel-fixedd.vercel.app", "X-Title": "JustEDIT Studio" },
  },
];

export type JustEditAiProviderStatus = {
  id: string;
  label: string;
  available: boolean;
  priority: number;
};

export function listJustEditAiProviders(): JustEditAiProviderStatus[] {
  const order = (process.env["JUSTEDIT_AI_PROVIDER_ORDER"] ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const ordered = [
    ...PROVIDER_DEFINITIONS.filter((provider) => order.includes(provider.id)),
    ...PROVIDER_DEFINITIONS.filter((provider) => !order.includes(provider.id)),
  ];
  return ordered.map((provider, index) => ({
    id: provider.id,
    label: provider.label,
    available: Boolean(process.env[provider.envKey]),
    priority: index,
  }));
}

function orderedAvailableProviders(): {
  provider: AiProviderDefinition;
  apiKey: string;
}[] {
  const statuses = listJustEditAiProviders();
  return statuses
    .filter((status) => status.available)
    .map((status) => {
      const provider = PROVIDER_DEFINITIONS.find((item) => item.id === status.id)!;
      return { provider, apiKey: process.env[provider.envKey]! };
    });
}

type ChatRequest = {
  messages: AiMessage[];
  tools?: AiToolDef[];
  json?: boolean;
  forceVision?: boolean;
  temperature?: number;
};

type ChatResult = { content: string | null; toolCalls: AiToolCall[]; provider: string; model: string };

async function chatWithProviders(request: ChatRequest): Promise<ChatResult> {
  const candidates = orderedAvailableProviders();
  if (candidates.length === 0) {
    throw new Error(
      "AI provayderi sozlanmagan. Serverda GROQ_API_KEY (yoki OPENAI_API_KEY / OPENROUTER_API_KEY) kerak.",
    );
  }
  const errors: string[] = [];
  for (const { provider, apiKey } of candidates) {
    const wantsVision =
      request.forceVision ||
      request.messages.some(
        (message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image_url"),
      );
    const model = wantsVision ? provider.visionModel() : provider.model();
    if (!model) continue;
    const body: Record<string, unknown> = {
      model,
      messages: request.messages,
      temperature: request.temperature ?? 0.4,
      max_tokens: 2048,
    };
    if (request.tools && request.tools.length > 0) {
      body["tools"] = request.tools;
      body["tool_choice"] = "auto";
    }
    if (request.json) body["response_format"] = { type: "json_object" };
    try {
      const response = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(provider.extraHeaders ?? {}),
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`${provider.label} HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      const parsed = z
        .object({
          choices: z
            .array(
              z.object({
                message: z.object({
                  content: z.union([z.string(), z.null()]).optional(),
                  tool_calls: z
                    .array(
                      z.object({
                        id: z.string(),
                        type: z.literal("function"),
                        function: z.object({ name: z.string(), arguments: z.string() }),
                      }),
                    )
                    .optional(),
                }),
              }),
            )
            .min(1),
        })
        .parse(await response.json());
      const message = parsed.choices[0]!.message;
      return {
        content: message.content ?? null,
        toolCalls: message.tool_calls ?? [],
        provider: provider.id,
        model,
      };
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(`AI xizmatiga ulanib bo‘lmadi: ${errors[0] ?? "provayder topilmadi"}`);
}

// ── Audit log ───────────────────────────────────────────────────────────────

export type JustEditAuditEntry = {
  at: number;
  tool: string;
  args: string;
  result: string;
  ok: boolean;
};

async function readAuditEntries(): Promise<JustEditAuditEntry[]> {
  try {
    const result = await get(AUDIT_PATH, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return [];
    const text = await new Response(result.stream).text();
    const parsed = z.array(z.unknown()).safeParse(JSON.parse(text));
    return parsed.success ? (parsed.data as JustEditAuditEntry[]) : [];
  } catch {
    return [];
  }
}

async function appendAuditEntry(entry: JustEditAuditEntry): Promise<void> {
  try {
    const entries = await readAuditEntries();
    entries.unshift(entry);
    await put(AUDIT_PATH, JSON.stringify(entries.slice(0, MAX_AUDIT_ENTRIES)), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  } catch (error) {
    console.warn("[justedit] audit log write failed", error);
  }
}

export async function readJustEditAuditLog(): Promise<JustEditAuditEntry[]> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  return readAuditEntries();
}

// ── Admin tools ─────────────────────────────────────────────────────────────

type AdminToolContext = { ownerToken: string | null; confirmed: boolean };

const ADMIN_TOOLS: (AiToolDef & { destructive: boolean })[] = [
  {
    type: "function",
    destructive: false,
    function: {
      name: "get_website_stats",
      description: "JustCup saytining oxirgi 7 kunlik statistikasi: jami videolar va faol foydalanuvchilar.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    destructive: false,
    function: {
      name: "list_caption_templates",
      description: "JustEDIT subtitr shablonlari ro‘yxati.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    destructive: false,
    function: {
      name: "list_justedit_projects",
      description: "Adminning JustEDIT loyihalari ro‘yxati (nom, davomiylik, yangilangan vaqt).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    destructive: false,
    function: {
      name: "list_justedit_exports",
      description: "Saqlangan JustEDIT MP4 eksportlari ro‘yxati.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    destructive: false,
    function: {
      name: "get_audit_log",
      description: "Admin amallari audit jurnali (oxirgi 20 yozuv).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    destructive: false,
    function: {
      name: "create_justedit_project",
      description: "Yangi bo‘sh JustEDIT loyihasini yaratadi va saqlaydi.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Loyiha nomi" },
          aspect: { type: "string", enum: JUSTEDIT_ASPECTS.map((item) => item.id) },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    destructive: true,
    function: {
      name: "delete_justedit_project",
      description: "JustEDIT loyihasini va uning versiyalarini o‘chiradi. Bu amal uchun admin tasdiqlashi kerak.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "Loyiha IDsi" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
];

function toolDefinitions(): AiToolDef[] {
  return ADMIN_TOOLS.map(({ type, function: fn }) => ({ type, function: fn }));
}

async function executeAdminTool(
  name: string,
  rawArgs: Record<string, unknown>,
  context: AdminToolContext,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string } | { requiresConfirmation: true }> {
  const tool = ADMIN_TOOLS.find((item) => item.function.name === name);
  if (!tool) return { ok: false, error: `Noma’lum tool: ${name}` };
  if (tool.destructive && !context.confirmed) return { requiresConfirmation: true };
  try {
    let result: unknown;
    if (name === "get_website_stats") {
      result = await readAdminOverview();
    } else if (name === "list_caption_templates") {
      result = JUSTEDIT_CAPTION_TEMPLATES.map((template) => ({
        id: template.id,
        label: template.label,
        wordsPerCaption: template.style.wordsPerCaption,
        karaoke: template.style.karaoke,
      }));
    } else if (name === "list_justedit_projects") {
      if (!context.ownerToken) throw new Error("Sessiya tokeni kerak.");
      result = await listJustEditProjects({ ownerToken: context.ownerToken });
    } else if (name === "list_justedit_exports") {
      if (!context.ownerToken) throw new Error("Sessiya tokeni kerak.");
      result = (await listJustEditExports({ ownerToken: context.ownerToken })).map((item) => ({
        id: item.id,
        fileName: item.fileName,
        size: item.size,
        createdAt: item.createdAt,
        projectName: item.projectName,
      }));
    } else if (name === "get_audit_log") {
      result = (await readAuditEntries()).slice(0, 20);
    } else if (name === "create_justedit_project") {
      if (!context.ownerToken) throw new Error("Sessiya tokeni kerak.");
      const args = z.object({ name: z.string().min(1).max(100), aspect: z.enum(["9:16", "16:9", "1:1", "4:5"]).optional() }).parse(rawArgs);
      const project = createEmptyProject(args.name);
      project.aspect = (args.aspect ?? project.aspect) as JustEditAspectId;
      result = await saveJustEditProject({ ownerToken: context.ownerToken, project });
    } else if (name === "delete_justedit_project") {
      if (!context.ownerToken) throw new Error("Sessiya tokeni kerak.");
      const args = z.object({ id: z.string().min(1).max(80) }).parse(rawArgs);
      result = await deleteJustEditProject({ ownerToken: context.ownerToken, id: args.id });
    }
    await appendAuditEntry({
      at: Date.now(),
      tool: name,
      args: JSON.stringify(rawArgs).slice(0, 400),
      result: JSON.stringify(result ?? null).slice(0, 400),
      ok: true,
    });
    return { ok: true, result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await appendAuditEntry({
      at: Date.now(),
      tool: name,
      args: JSON.stringify(rawArgs).slice(0, 400),
      result: message.slice(0, 400),
      ok: false,
    });
    return { ok: false, error: message };
  }
}

export type JustEditToolArgs = Record<string, string | number | boolean | null>;

function serializeToolArgs(args: Record<string, unknown>): JustEditToolArgs {
  const result: JustEditToolArgs = {};
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
      result[key] = value;
    } else if (value !== undefined) {
      result[key] = JSON.stringify(value);
    }
  }
  return result;
}

export type JustEditAssistantResult = {
  reply: string;
  provider: string;
  model: string;
  executedTools: { name: string; args: string; result: string; ok: boolean }[];
  pendingConfirmation: { name: string; args: JustEditToolArgs } | null;
};

const ASSISTANT_SYSTEM_PROMPT = `Siz JustEDIT Studio ichidagi JustEDIT AI — JustCup saytining admin yordamchisisiz.
Siz faqat berilgan tool funksiyalar orqali sayt bilan ishlaysiz; hech qachon autentifikatsiya yoki ruxsatni chetlab o‘tmaysiz.
O‘chirish kabi xavfli amallar faqat admin tasdiqlagach bajariladi: bunday toolni chaqirsangiz, foydalanuvchidan tasdiq so‘rang.
Javoblarni foydalanuvchi yozgan tilda, qisqa va aniq bering. Hech qanday maxfiy kalit yoki token ko‘rsatmang.`;

export async function runJustEditAssistant(input: unknown): Promise<JustEditAssistantResult> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const data = z
    .object({
      message: z.string().min(1).max(4000),
      history: z
        .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
        .max(MAX_HISTORY_MESSAGES)
        .optional(),
      ownerToken: z.string().regex(/^[0-9a-f]{64}$/).optional(),
      confirmed: z.boolean().optional(),
    })
    .parse(input);
  await enforceJustEditRateLimit("ai-assistant", data.ownerToken);

  const messages: AiMessage[] = [
    { role: "system", content: ASSISTANT_SYSTEM_PROMPT },
    ...(data.history ?? []).map((item) => ({ role: item.role, content: item.content }) as AiMessage),
    { role: "user", content: data.message },
  ];
  const executed: JustEditAssistantResult["executedTools"] = [];
  let lastProvider = "";
  let lastModel = "";
  let pending: { name: string; args: JustEditToolArgs } | null = null;

  for (let step = 0; step < 5; step++) {
    const result = await chatWithProviders({ messages, tools: toolDefinitions() });
    lastProvider = result.provider;
    lastModel = result.model;
    if (result.toolCalls.length === 0) {
      return {
        reply: result.content?.trim() || "Bajarildi.",
        provider: lastProvider,
        model: lastModel,
        executedTools: executed,
        pendingConfirmation: pending,
      };
    }
    messages.push({ role: "assistant", content: result.content ?? null, tool_calls: result.toolCalls });
    let waitingForConfirmation = false;
    for (const call of result.toolCalls) {
      let args: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(call.function.arguments || "{}");
        if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>;
      } catch {
        args = {};
      }
      const executedTool = await executeAdminTool(call.function.name, args, {
        ownerToken: data.ownerToken ?? null,
        confirmed: data.confirmed === true,
      });
      if ("requiresConfirmation" in executedTool) {
        pending = { name: call.function.name, args: serializeToolArgs(args) };
        waitingForConfirmation = true;
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: "Tasdiqlash kutilmoqda: bu xavfli amal faqat admin tasdig‘idan keyin bajariladi.",
        });
        continue;
      }
      if (executedTool.ok) {
        const serialized = JSON.stringify(executedTool.result ?? null);
        executed.push({ name: call.function.name, args: JSON.stringify(args), result: serialized.slice(0, 1000), ok: true });
        messages.push({ role: "tool", tool_call_id: call.id, content: serialized.slice(0, 6000) });
      } else {
        executed.push({ name: call.function.name, args: JSON.stringify(args), result: executedTool.error, ok: false });
        messages.push({ role: "tool", tool_call_id: call.id, content: `Xatolik: ${executedTool.error}` });
      }
    }
    if (waitingForConfirmation) {
      return {
        reply:
          result.content?.trim() ||
          "Bu amal uchun tasdiq kerak. «Tasdiqlash» tugmasini bosib davom ettirasiz.",
        provider: lastProvider,
        model: lastModel,
        executedTools: executed,
        pendingConfirmation: pending,
      };
    }
  }

  return {
    reply: "Amallar bajarildi, ammo qo‘shimcha izoh olinmadi.",
    provider: lastProvider,
    model: lastModel,
    executedTools: executed,
    pendingConfirmation: pending,
  };
}

export async function confirmJustEditAdminTool(input: unknown): Promise<{
  ok: boolean;
  result: string;
  error?: string;
}> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const data = z
    .object({
      name: z.string().min(1).max(80),
      args: z.record(z.string(), z.unknown()).default({}),
      ownerToken: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    })
    .parse(input);
  await enforceJustEditRateLimit("ai-assistant", data.ownerToken);
  const outcome = await executeAdminTool(data.name, data.args, {
    ownerToken: data.ownerToken ?? null,
    confirmed: true,
  });
  if ("requiresConfirmation" in outcome) return { ok: false, error: "Tasdiqlash kerak.", result: "" };
  if (outcome.ok) return { ok: true, result: JSON.stringify(outcome.result ?? null).slice(0, 2000) };
  return { ok: false, result: "", error: outcome.error };
}

// ── AI editing plan (Mode A) ────────────────────────────────────────────────

const PLAN_SYSTEM_PROMPT = `Siz JustEDIT AI Video Editor — JustEDIT Studio uchun professional montaj rejissyorisiz.
Foydalanuvchi ijodiy topshirig‘iga mos ravishda tahrirlanadigan montaj rejasini FAQAT JSON ko‘rinishida qaytaring.

JSON formati:
{
  "title": "loyiha nomi (qisqa)",
  "summary": "nima qilindi (1-2 jumla)",
  "actions": [ ...amallar... ]
}

Mumkin bo‘lgan amallar (boshqa turdagi amallar yozilmaydi):
1. {"type":"setAspect","aspect":"9:16"|"16:9"|"1:1"|"4:5"}
2. {"type":"setDuration","duration":sekundlar}
3. {"type":"addMediaClip","mediaId":"media id","start":sekund,"duration":sekund,"trackId":"ixtiyoriy"}
4. {"type":"addText","text":"matn","start":sekund,"duration":sekund,"x":0..1,"y":0..1,"fontSize":2..20,"color":"#RRGGBB","animationIn":"none|fade|slide-up|pop|typewriter|glitch","animationLoop":"none|pulse|float|shake"}
5. {"type":"addCaption","text":"subtitr matni","start":sekund,"duration":sekund}
6. {"type":"addEffect","layerName":"media nomi (ixtiyoriy)","effect":"blur|sharpen|glow|distortion|rgb-split|glitch|shake|zoom|brightness|contrast|saturation|grayscale|sepia|chromatic","intensity":son}
7. {"type":"setTransition","layerIndex":0-based video qatlam tartibi,"kind":"fade|slide|wipe|zoom|glitch","duration":0.1..2}

Qoidalar:
- Faqat mavjud mediaId lardan foydalaning; media yo‘q bo‘lsa media qatlami qo‘shmang.
- Bloklar bir-biriga ustma-ust tushmasin; xronologik ketma-ket joylashtiring.
- Caption va matnlar qisqa, o‘qiladigan bo‘lsin; har bir caption 2-8 so‘z.
- topilgan beat vaqtlari berilgan bo‘lsa, kesim va effektlarni shu beatlarga moslang.
- "strong beats" uchun kuchli effekt/transition, sokin qismlarga yumshoq effekt tanlang.
- Faqat haqiqiy amallar; izoh yoki markdown yo‘q.`;

const planActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("setAspect"),
    aspect: z.enum(["9:16", "16:9", "1:1", "4:5"]),
  }),
  z.object({ type: z.literal("setDuration"), duration: z.number().min(1).max(3600) }),
  z.object({
    type: z.literal("addMediaClip"),
    mediaId: z.string().min(1).max(120),
    start: z.number().min(0).max(3600).optional(),
    duration: z.number().min(0.1).max(600).optional(),
    trackId: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal("addText"),
    text: z.string().min(1).max(200),
    start: z.number().min(0).max(3600),
    duration: z.number().min(0.2).max(120),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    fontSize: z.number().min(2).max(24).optional(),
    color: z.string().max(20).optional(),
    animationIn: z.enum(["none", "fade", "slide-up", "pop", "typewriter", "glitch"]).optional(),
    animationLoop: z.enum(["none", "pulse", "float", "shake"]).optional(),
  }),
  z.object({
    type: z.literal("addCaption"),
    text: z.string().min(1).max(400),
    start: z.number().min(0).max(3600),
    duration: z.number().min(0.2).max(60),
  }),
  z.object({
    type: z.literal("addEffect"),
    layerName: z.string().max(120).optional(),
    effect: z.enum(JUSTEDIT_EFFECTS.map((effect) => effect.id) as [string, ...string[]]),
    intensity: z.number().min(-100).max(100).optional(),
  }),
  z.object({
    type: z.literal("setTransition"),
    layerIndex: z.number().int().min(0).max(100),
    kind: z.enum(["fade", "slide", "wipe", "zoom", "glitch"]),
    duration: z.number().min(0.1).max(2).optional(),
  }),
]);

const planSchema = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().max(600),
  actions: z.array(planActionSchema).max(120),
});

export type JustEditPlanMedia = {
  id: string;
  name: string;
  kind: "video" | "image" | "audio";
  duration: number;
  width: number;
  height: number;
  thumbnailDataUrl?: string;
};

export async function generateJustEditPlan(input: unknown): Promise<{
  plan: JustEditAiPlan;
  provider: string;
  model: string;
}> {
  if (!(await isAdmin())) throw new Error("Admin ruxsati talab qilinadi.");
  const data = z
    .object({
      prompt: z.string().min(1).max(4000),
      duration: z.number().min(1).max(3600),
      aspect: z.enum(["9:16", "16:9", "1:1", "4:5"]),
      fps: z.number().int().min(1).max(120),
      media: z
        .array(
          z.object({
            id: z.string().min(1).max(120),
            name: z.string().max(160),
            kind: z.enum(["video", "image", "audio"]),
            duration: z.number().min(0).max(3600),
            width: z.number().min(0).max(10000),
            height: z.number().min(0).max(10000),
            thumbnailDataUrl: z.string().max(200000).optional(),
          }),
        )
        .max(30),
      beats: z.array(z.number().min(0).max(3600)).max(400).optional(),
      captionsText: z.string().max(4000).optional(),
    })
    .parse(input);
  await enforceJustEditRateLimit("ai-plan");

  const context = {
    duration: data.duration,
    aspect: data.aspect,
    fps: data.fps,
    media: data.media.map(({ thumbnailDataUrl: _thumb, ...rest }) => rest),
    beats: (data.beats ?? []).map((value) => Number(value.toFixed(2))),
    captionsText: data.captionsText,
    instruction: data.prompt,
  };

  const thumbnails = data.media
    .filter((item) => item.kind !== "audio" && item.thumbnailDataUrl)
    .slice(0, 3);
  const content: AiContentPart[] = [{ type: "text", text: JSON.stringify(context) }];
  for (const item of thumbnails) {
    content.push({ type: "image_url", image_url: { url: item.thumbnailDataUrl! } });
  }
  const messages: AiMessage[] = [
    { role: "system", content: PLAN_SYSTEM_PROMPT },
    { role: "user", content: thumbnails.length > 0 ? content : JSON.stringify(context) },
  ];

  let result: ChatResult;
  try {
    result = await chatWithProviders({ messages, json: true, forceVision: thumbnails.length > 0 });
  } catch (error) {
    if (thumbnails.length > 0) {
      result = await chatWithProviders({
        messages: [
          { role: "system", content: PLAN_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(context) },
        ],
        json: true,
      });
    } else {
      throw error;
    }
  }

  const raw = (result.content ?? "").trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("AI reja formati JSON emas. Qayta urinib ko‘ring.");
  }
  const plan = planSchema.parse(parsed) as unknown as JustEditAiPlan;
  const mediaIds = new Set(data.media.map((item) => item.id));
  plan.actions = plan.actions.filter((action) => action.type !== "addMediaClip" || mediaIds.has(action.mediaId));
  if (plan.actions.length === 0) {
    throw new Error("AI reja bo‘sh qaytdi. Topshiriqni yanada aniq yozib ko‘ring.");
  }
  await appendAuditEntry({
    at: Date.now(),
    tool: "ai_edit_plan",
    args: data.prompt.slice(0, 400),
    result: `${plan.actions.length} amal`,
    ok: true,
  });
  return { plan, provider: result.provider, model: result.model };
}

export function parseJustEditPlanForTest(raw: string): JustEditAiPlan | null {
  try {
    const parsed = JSON.parse(raw);
    return planSchema.parse(parsed) as JustEditAiPlan;
  } catch {
    return null;
  }
}

export function projectFromPlanText(raw: string, name: string): ReturnType<typeof parseProject> {
  const plan = parseJustEditPlanForTest(raw);
  if (!plan) return null;
  const base = createEmptyProject(plan.title || name);
  return parseProject(JSON.stringify(base));
}
