// Face ID / Touch ID (WebAuthn platform passkey) sign-in for the admin panel.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { getRequestUrl, useSession as readSession } from "@tanstack/react-start/server";
import {
  createAdminPasskeyRecord,
  deleteAdminPasskeyRecord,
  findAdminPasskeyRecord,
  listAdminPasskeyRecords,
  updateAdminPasskeyCounter,
  type AdminPasskeyRecord,
} from "@/lib/database.server";
import {
  FACE_ID_CHALLENGE_MAX_AGE_MS,
  FACE_ID_TRANSPORTS,
  faceIdAssertionResponseSchema,
  faceIdRegistrationResponseSchema,
  normalizeFaceIdDeviceName,
} from "@/lib/studio/faceid";
import {
  adminSessionConfig,
  isAdmin,
  loginAttemptsBlocked,
  recordFailedLogin,
  type AdminSessionData,
  type LoginResult,
} from "./studio.server";

const RP_NAME = "JustCup";
const ADMIN_USER_NAME = "admin";
const ADMIN_USER_DISPLAY_NAME = "JustCup admin";
const ADMIN_USER_ID = new TextEncoder().encode("justcup-admin");

export type AdminFaceIdStatus = { enabled: boolean };

export type AdminFaceIdDevice = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type FaceIdDevicesResult =
  | { ok: true; devices: AdminFaceIdDevice[] }
  | { ok: false; error: string };

export type FaceIdEnrollmentStartResult =
  | { ok: true; options: PublicKeyCredentialCreationOptionsJSON }
  | { ok: false; error: string };

export type FaceIdLoginStartResult =
  | { ok: true; options: PublicKeyCredentialRequestOptionsJSON }
  | { ok: false; error: string };

export type FaceIdActionResult = LoginResult;

function relyingParty(): { rpID: string; origin: string } {
  const url = getRequestUrl({ xForwardedHost: true, xForwardedProto: true });
  return { rpID: url.hostname, origin: url.origin };
}

function transportsFrom(value: unknown): AuthenticatorTransportFuture[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set<string>(FACE_ID_TRANSPORTS);
  return value
    .filter(
      (item): item is AuthenticatorTransportFuture =>
        typeof item === "string" && allowed.has(item),
    )
    .slice(0, 10);
}

function toDevice(record: AdminPasskeyRecord): AdminFaceIdDevice {
  return {
    id: record.id,
    name: record.device_name,
    createdAt: record.created_at,
    lastUsedAt: record.last_used_at,
  };
}

function toWebAuthnCredential(record: AdminPasskeyRecord): WebAuthnCredential {
  return {
    id: record.credential_id,
    publicKey: isoBase64URL.toBuffer(record.public_key),
    counter: Number(record.counter) || 0,
    transports: transportsFrom(record.transports),
  };
}

async function saveChallenge(
  flow: "enroll" | "login",
  challenge: string,
  admin: boolean,
): Promise<void> {
  const session = await readSession<AdminSessionData>(adminSessionConfig());
  await session.update({
    admin,
    faceIdChallenge: challenge,
    faceIdFlow: flow,
    faceIdChallengeAt: Date.now(),
  });
}

async function readChallenge(flow: "enroll" | "login"): Promise<string | null> {
  const session = await readSession<AdminSessionData>(adminSessionConfig());
  const data = session.data;
  if (!data.faceIdChallenge || data.faceIdFlow !== flow) return null;
  const at = typeof data.faceIdChallengeAt === "number" ? data.faceIdChallengeAt : 0;
  if (at <= 0 || Date.now() - at > FACE_ID_CHALLENGE_MAX_AGE_MS) return null;
  return data.faceIdChallenge;
}

async function clearChallenge(admin: boolean): Promise<void> {
  const session = await readSession<AdminSessionData>(adminSessionConfig());
  await session.update({
    admin,
    faceIdChallenge: "",
    faceIdFlow: "",
    faceIdChallengeAt: 0,
  });
}

/** Public flag so the login screen knows whether any Face ID is registered. */
export async function readAdminFaceIdStatus(): Promise<AdminFaceIdStatus> {
  try {
    const devices = await listAdminPasskeyRecords();
    return { enabled: devices.length > 0 };
  } catch (error) {
    console.error("[faceid] status failed", error);
    return { enabled: false };
  }
}

export async function listAdminFaceIdDevices(): Promise<FaceIdDevicesResult> {
  if (!(await isAdmin())) return { ok: false, error: "Admin ruxsati talab qilinadi." };
  try {
    const devices = await listAdminPasskeyRecords();
    return { ok: true, devices: devices.map(toDevice) };
  } catch (error) {
    console.error("[faceid] devices failed", error);
    return { ok: false, error: "Face ID qurilmalarini yuklab bo‘lmadi." };
  }
}

export async function removeAdminFaceIdDevice(id: string): Promise<FaceIdActionResult> {
  if (!(await isAdmin())) return { ok: false, error: "Admin ruxsati talab qilinadi." };
  const removed = await deleteAdminPasskeyRecord(id);
  if (!removed) return { ok: false, error: "Face ID qurilmasi topilmadi." };
  return { ok: true };
}

/** Admin-only: starts registering this device's Face ID / Touch ID. */
export async function beginAdminFaceIdEnrollment(): Promise<FaceIdEnrollmentStartResult> {
  if (!(await isAdmin())) {
    return { ok: false, error: "Face ID sozlash uchun admin sifatida kiring." };
  }
  const { rpID } = relyingParty();
  try {
    const devices = await listAdminPasskeyRecords();
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userName: ADMIN_USER_NAME,
      userDisplayName: ADMIN_USER_DISPLAY_NAME,
      userID: ADMIN_USER_ID,
      attestationType: "none",
      excludeCredentials: devices.map((device) => ({
        id: device.credential_id,
        transports: transportsFrom(device.transports),
      })),
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        residentKey: "preferred",
        userVerification: "required",
      },
      timeout: 60_000,
    });
    await saveChallenge("enroll", options.challenge, true);
    return { ok: true, options };
  } catch (error) {
    console.error("[faceid] enrollment options failed", error);
    return { ok: false, error: "Face ID sozlamasini boshlab bo‘lmadi. Qayta urinib ko‘ring." };
  }
}

export async function completeAdminFaceIdEnrollment(input: {
  response: unknown;
  deviceName?: unknown;
}): Promise<FaceIdActionResult> {
  if (!(await isAdmin())) {
    return { ok: false, error: "Face ID sozlash uchun admin sifatida kiring." };
  }
  const parsed = faceIdRegistrationResponseSchema.safeParse(input.response);
  if (!parsed.success) return { ok: false, error: "Face ID javobi noto‘g‘ri." };
  const challenge = await readChallenge("enroll");
  if (!challenge) {
    return { ok: false, error: "Face ID sessiyasi eskirgan. Qayta urinib ko‘ring." };
  }
  const { rpID, origin } = relyingParty();
  try {
    const verification = await verifyRegistrationResponse({
      response: parsed.data as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    const info = verification.registrationInfo;
    if (!verification.verified || !info) {
      await clearChallenge(true);
      return { ok: false, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
    }
    const credential = info.credential;
    const transports =
      credential.transports && credential.transports.length > 0
        ? credential.transports
        : transportsFrom(parsed.data.response.transports);
    await createAdminPasskeyRecord({
      id: crypto.randomUUID(),
      credentialId: credential.id,
      publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      counter: credential.counter,
      transports,
      deviceName: normalizeFaceIdDeviceName(input.deviceName),
    });
    await clearChallenge(true);
    return { ok: true };
  } catch (error) {
    console.error("[faceid] enrollment verification failed", error);
    await clearChallenge(true);
    return { ok: false, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
  }
}

/** Starts a passwordless Face ID sign-in for any registered admin device. */
export async function beginAdminFaceIdLogin(): Promise<FaceIdLoginStartResult> {
  try {
    const devices = await listAdminPasskeyRecords();
    if (devices.length === 0) {
      return {
        ok: false,
        error: "Face ID hali yoqilmagan. Avval parol bilan kirib, Face ID ni yoqing.",
      };
    }
    const { rpID } = relyingParty();
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: devices.map((device) => ({
        id: device.credential_id,
        transports: transportsFrom(device.transports),
      })),
      userVerification: "required",
      timeout: 60_000,
    });
    const session = await readSession<AdminSessionData>(adminSessionConfig());
    await session.update({
      admin: session.data.admin === true,
      faceIdChallenge: options.challenge,
      faceIdFlow: "login",
      faceIdChallengeAt: Date.now(),
    });
    return { ok: true, options };
  } catch (error) {
    console.error("[faceid] login options failed", error);
    return { ok: false, error: "Face ID bilan kirishni boshlab bo‘lmadi. Qayta urinib ko‘ring." };
  }
}

export async function completeAdminFaceIdLogin(input: {
  response: unknown;
}): Promise<LoginResult> {
  const parsed = faceIdAssertionResponseSchema.safeParse(input.response);
  if (!parsed.success) return { ok: false, error: "Face ID javobi noto‘g‘ri." };
  if (await loginAttemptsBlocked()) {
    return { ok: false, error: "Juda ko‘p noto‘g‘ri urinish. Ertaga qayta urinib ko‘ring." };
  }
  const challenge = await readChallenge("login");
  if (!challenge) {
    return { ok: false, error: "Face ID sessiyasi eskirgan. Qayta urinib ko‘ring." };
  }
  const record = await findAdminPasskeyRecord(parsed.data.id);
  if (!record) {
    await clearChallenge(false);
    await recordFailedLogin();
    return { ok: false, error: "Bu qurilma uchun Face ID topilmadi. Parol bilan kiring." };
  }
  const { rpID, origin } = relyingParty();
  try {
    const verification = await verifyAuthenticationResponse({
      response: parsed.data as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: toWebAuthnCredential(record),
      requireUserVerification: true,
    });
    if (!verification.verified) {
      await clearChallenge(false);
      await recordFailedLogin();
      return { ok: false, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
    }
    await updateAdminPasskeyCounter(record.id, verification.authenticationInfo.newCounter);
    await clearChallenge(true);
    return { ok: true };
  } catch (error) {
    console.error("[faceid] login verification failed", error);
    await clearChallenge(false);
    await recordFailedLogin();
    return { ok: false, error: "Face ID tasdiqlanmadi. Qayta urinib ko‘ring." };
  }
}
