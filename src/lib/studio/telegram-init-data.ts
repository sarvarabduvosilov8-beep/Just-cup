// Checks that Mini App launch data really comes from Telegram, using Telegram's public key
// (the "third-party" Ed25519 scheme), so no bot token is needed.
export const TELEGRAM_PUBLIC_KEY = "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d";
const MAX_AGE_SECONDS = 60 * 60 * 24;

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function dataCheckString(initData: string, botId: number): string {
  const pairs = [...new URLSearchParams(initData).entries()]
    .filter(([key]) => key !== "hash" && key !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  return `${botId}:WebAppData\n${pairs.join("\n")}`;
}

/** Returns the Telegram user id the launch data was issued for, or null when it is not genuine or too old. */
export async function verifyInitData(
  initData: string,
  botId: number,
  publicKeyHex: string = TELEGRAM_PUBLIC_KEY,
  now: number = Date.now(),
): Promise<number | null> {
  try {
    const params = new URLSearchParams(initData);
    const signature = params.get("signature");
    const authDate = Number(params.get("auth_date"));
    if (!signature || !Number.isFinite(authDate) || authDate <= 0) return null;
    const ageSeconds = now / 1000 - authDate;
    if (ageSeconds > MAX_AGE_SECONDS || ageSeconds < -60) return null;
    const key = await crypto.subtle.importKey("raw", hexToBytes(publicKeyHex), { name: "Ed25519" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "Ed25519",
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(dataCheckString(initData, botId)),
    );
    if (!valid) return null;
    const user: unknown = JSON.parse(params.get("user") ?? "null");
    if (user && typeof user === "object" && "id" in user && typeof user.id === "number") return user.id;
    return null;
  } catch {
    return null;
  }
}
