import { describe, expect, it } from "vitest";
import {
  defaultFaceIdDeviceName,
  faceIdAssertionResponseSchema,
  faceIdErrorMessage,
  faceIdRegistrationResponseSchema,
  normalizeFaceIdDeviceName,
} from "@/lib/studio/faceid";

describe("Face ID device labels", () => {
  it("names the device from the user agent", () => {
    expect(
      defaultFaceIdDeviceName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toBe("iPhone Face ID");
    expect(defaultFaceIdDeviceName("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBe(
      "iPad Face ID",
    );
    expect(defaultFaceIdDeviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(
      "Mac Touch ID",
    );
    expect(defaultFaceIdDeviceName("Mozilla/5.0 (Linux; Android 15)")).toBe("Android barmoq izi");
    expect(defaultFaceIdDeviceName("Unknown")).toBe("Bu qurilma");
  });

  it("cleans a custom label and falls back when it is empty", () => {
    expect(normalizeFaceIdDeviceName("  Mening\u0000telefonim  ")).toBe("Mening telefonim");
    expect(normalizeFaceIdDeviceName("   ")).toBe("Bu qurilma");
    expect(normalizeFaceIdDeviceName(42)).toBe("Bu qurilma");
    expect(normalizeFaceIdDeviceName("a".repeat(200))).toHaveLength(60);
  });
});

describe("Face ID error messages", () => {
  it("explains cancellation, duplicates and unsupported browsers", () => {
    const named = (name: string) => Object.assign(new Error("x"), { name });
    expect(faceIdErrorMessage(named("NotAllowedError"))).toContain("bekor qilindi");
    expect(faceIdErrorMessage(named("AbortError"))).toContain("bekor qilindi");
    expect(faceIdErrorMessage(named("InvalidStateError"))).toContain("allaqachon yoqilgan");
    expect(faceIdErrorMessage(named("NotSupportedError"))).toContain("Safari yoki Chrome");
    expect(faceIdErrorMessage(named("SecurityError"))).toContain("Safari yoki Chrome");
    expect(faceIdErrorMessage(new Error("boom"))).toContain("Qayta urinib ko‘ring");
    expect(faceIdErrorMessage("noma’lum")).toContain("Qayta urinib ko‘ring");
  });
});

describe("Face ID response schemas", () => {
  it("accepts a registration response and rejects an incomplete one", () => {
    const valid = {
      id: "credential-id",
      rawId: "credential-id",
      type: "public-key",
      response: {
        clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0",
        attestationObject: "o2NmbXRkbm9uZQ",
        transports: ["internal"],
      },
    };
    const parsed = faceIdRegistrationResponseSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.response.transports).toEqual(["internal"]);
    expect(
      faceIdRegistrationResponseSchema.safeParse({ id: "x", rawId: "x", type: "public-key" })
        .success,
    ).toBe(false);
    expect(
      faceIdRegistrationResponseSchema.safeParse({
        ...valid,
        response: { ...valid.response, transports: ["teleport"] },
      }).success,
    ).toBe(false);
  });

  it("accepts an assertion response and requires a signature", () => {
    const valid = {
      id: "credential-id",
      rawId: "credential-id",
      type: "public-key",
      response: {
        clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0",
        authenticatorData: "SZYN5YgOjGh0NBcPZHZgW4",
        signature: "MEUCIQ",
      },
    };
    expect(faceIdAssertionResponseSchema.safeParse(valid).success).toBe(true);
    expect(
      faceIdAssertionResponseSchema.safeParse({
        ...valid,
        response: { ...valid.response, signature: "" },
      }).success,
    ).toBe(false);
    expect(faceIdAssertionResponseSchema.safeParse({ ...valid, type: "other" }).success).toBe(false);
  });
});
