// Server-only: per-IP and per-owner sliding-window rate limiting for JustEDIT routes.
import { getRequestIP } from "@tanstack/react-start/server";
import { decideRateLimit } from "./rate-limit";

const buckets = new Map<string, number[]>();
const MAX_BUCKETS = 4000;

export type JustEditRateLimitAction =
  | "upload-path"
  | "export-path"
  | "export-record"
  | "ai-plan"
  | "ai-assistant"
  | "video-generation";

const LIMITS: Record<JustEditRateLimitAction, { limit: number; windowMs: number }> = {
  "upload-path": { limit: 80, windowMs: 10 * 60 * 1000 },
  "export-path": { limit: 30, windowMs: 10 * 60 * 1000 },
  "export-record": { limit: 60, windowMs: 10 * 60 * 1000 },
  "ai-plan": { limit: 12, windowMs: 5 * 60 * 1000 },
  "ai-assistant": { limit: 30, windowMs: 5 * 60 * 1000 },
  "video-generation": { limit: 8, windowMs: 60 * 60 * 1000 },
};

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Throws a localized error when the caller exceeds the action's budget. */
export async function enforceJustEditRateLimit(
  action: JustEditRateLimitAction,
  ownerToken?: string | null,
): Promise<void> {
  const { limit, windowMs } = LIMITS[action];
  const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
  const identity = await digest(`${action}|${ip}|${ownerToken ?? ""}|${process.env["SESSION_SECRET"] ?? ""}`);
  const now = Date.now();
  const decision = decideRateLimit(buckets.get(identity) ?? [], now, limit, windowMs);
  if (decision.kept.length > 0) {
    if (buckets.size >= MAX_BUCKETS) {
      const firstKey = buckets.keys().next().value;
      if (firstKey) buckets.delete(firstKey);
    }
    buckets.set(identity, decision.kept);
  } else {
    buckets.delete(identity);
  }
  if (!decision.allowed) {
    const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    throw new Error(`Juda ko‘p so‘rov. ${seconds} soniyadan keyin qayta urinib ko‘ring.`);
  }
}
