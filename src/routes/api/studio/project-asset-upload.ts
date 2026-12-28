import { createFileRoute } from "@tanstack/react-router";
import { type HandleUploadPresignedBody, handleUploadPresigned } from "@vercel/blob/client";
import { z } from "zod";
import { createProjectAssetUploadAuthorization } from "@/lib/media-storage.server";
import { authorizeSavedProjectAssetUpload } from "@/lib/studio/projects.server";

const uploadPresignEventSchema = z.object({
  type: z.literal("blob.generate-presigned-url"),
  payload: z.object({
    pathname: z.string().min(1).max(400),
    clientPayload: z.string().max(2000).nullable(),
    multipart: z.boolean(),
  }),
});

export const Route = createFileRoute("/api/studio/project-asset-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let input: unknown;
        try {
          input = await request.json();
        } catch {
          return Response.json({ error: "So‘rov noto‘g‘ri." }, { status: 400 });
        }

        const event = uploadPresignEventSchema.safeParse(input);
        if (!event.success) {
          return Response.json({ error: "Yuklash so‘rovi noto‘g‘ri." }, { status: 400 });
        }

        try {
          const result = await handleUploadPresigned({
            body: event.data as HandleUploadPresignedBody,
            request,
            getSignedToken: async (pathname, clientPayload) => {
              let assetInput: unknown;
              try {
                assetInput = JSON.parse(clientPayload ?? "");
              } catch {
                throw new Error("Loyiha fayli ma’lumoti noto‘g‘ri.");
              }
              const asset = await authorizeSavedProjectAssetUpload(pathname, assetInput);
              return createProjectAssetUploadAuthorization({ path: pathname, ...asset });
            },
          });
          return Response.json(result, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          console.error("[storage] saved project upload authorization failed", error);
          return Response.json(
            { error: "Loyiha fayli uchun Blob yuklash manzili yaratilmadi." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
