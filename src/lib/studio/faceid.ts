// Shared rules for Face ID / Touch ID (WebAuthn passkey) admin sign-in.
import { z } from "zod";

export const FACE_ID_DEVICE_NAME_MAX = 60;
export const FACE_ID_CHALLENGE_MAX_AGE_MS = 5 * 60 * 1000;

export const FACE_ID_TRANSPORTS = [
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
] as const;

const transportSchema = z.enum(FACE_ID_TRANSPORTS);

export const faceIdRegistrationResponseSchema = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal("public-key"),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).nullish(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  response: z.object({
    clientDataJSON: z.string().min(1).max(16384),
    attestationObject: z.string().min(1).max(262144),
    authenticatorData: z.string().max(32768).nullish(),
    transports: z.array(transportSchema).max(10).nullish(),
    publicKeyAlgorithm: z.number().int().nullish(),
    publicKey: z.string().max(16384).nullish(),
  }),
});

export type FaceIdRegistrationResponse = z.infer<typeof faceIdRegistrationResponseSchema>;

export const faceIdAssertionResponseSchema = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal("public-key"),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).nullish(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  response: z.object({
    clientDataJSON: z.string().min(1).max(16384),
    authenticatorData: z.string().min(1).max(32768),
    signature: z.string().min(1).max(16384),
    userHandle: z.string().max(2048).nullish(),
  }),
});

export type FaceIdAssertionResponse = z.infer<typeof faceIdAssertionResponseSchema>;

export function normalizeFaceIdDeviceName(raw: unknown): string {
  if (typeof raw !== "string") return "Bu qurilma";
  const cleaned = raw
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FACE_ID_DEVICE_NAME_MAX);
  return cleaned || "Bu qurilma";
}

/** Picks a short human label for the device that is registering Face ID. */
export function defaultFaceIdDeviceName(userAgent: string): string {
  if (/iPad/i.test(userAgent)) return "iPad Face ID";
  if (/iPhone|iPod/i.test(userAgent)) return "iPhone Face ID";
  if (/Macintosh/i.test(userAgent)) return "Mac Touch ID";
  if (/Android/i.test(userAgent)) return "Android barmoq izi";
  return "Bu qurilma";
}

/** Turns WebAuthn failures and cancellations into a short message for the admin page. */
export function faceIdErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "AbortError") {
    return "Face ID bekor qilindi yoki ruxsat berilmadi.";
  }
  if (name === "InvalidStateError") {
    return "Bu qurilmada Face ID allaqachon yoqilgan.";
  }
  if (name === "NotSupportedError" || name === "SecurityError") {
    return "Bu brauzerda Face ID ishlamadi. Sahifani Safari yoki Chrome’da oching.";
  }
  return "Face ID bilan tasdiqlab bo‘lmadi. Qayta urinib ko‘ring.";
}
