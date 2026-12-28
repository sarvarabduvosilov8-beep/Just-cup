import { del, get, issueSignedToken, presignUrl, put } from "@vercel/blob";

const TEMP_MEDIA_TTL_DAYS = 1;
const SIGNED_URL_LIFETIME_MS = 10 * 60 * 1000;

export async function createTemporaryUploadUrl(input: {
  path: string;
  contentType: string;
  size: number;
}): Promise<string> {
  const validUntil = Date.now() + SIGNED_URL_LIFETIME_MS;
  const token = await issueSignedToken({
    pathname: input.path,
    operations: ["put"],
    allowedContentTypes: [input.contentType],
    maximumSizeInBytes: input.size,
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: "put",
    pathname: input.path,
    access: "private",
    allowedContentTypes: [input.contentType],
    maximumSizeInBytes: input.size,
    validUntil,
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 3600,
    ttlDays: TEMP_MEDIA_TTL_DAYS,
  });
  return presignedUrl;
}

export async function createTemporaryDownloadUrl(path: string): Promise<string> {
  const validUntil = Date.now() + SIGNED_URL_LIFETIME_MS;
  const token = await issueSignedToken({
    pathname: path,
    operations: ["get"],
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: "get",
    pathname: path,
    access: "private",
    validUntil,
  });
  return presignedUrl;
}

export async function createProjectAssetUploadUrl(input: {
  path: string;
  contentType: string;
  size: number;
}): Promise<string> {
  const validUntil = Date.now() + SIGNED_URL_LIFETIME_MS;
  const token = await issueSignedToken({
    pathname: input.path,
    operations: ["put"],
    allowedContentTypes: [input.contentType],
    maximumSizeInBytes: input.size,
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: "put",
    pathname: input.path,
    access: "private",
    allowedContentTypes: [input.contentType],
    maximumSizeInBytes: input.size,
    validUntil,
    addRandomSuffix: false,
    allowOverwrite: false,
    cacheControlMaxAge: 3600,
  });
  return presignedUrl;
}

export async function createProjectAssetDownloadUrl(path: string): Promise<string> {
  const validUntil = Date.now() + SIGNED_URL_LIFETIME_MS;
  const token = await issueSignedToken({
    pathname: path,
    operations: ["get"],
    validUntil,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: "get",
    pathname: path,
    access: "private",
    validUntil,
  });
  return presignedUrl;
}

export async function storeTemporaryMedia(path: string, media: Blob, contentType: string): Promise<void> {
  await put(path, media, {
    access: "private",
    contentType,
    addRandomSuffix: false,
    allowOverwrite: false,
    ttlDays: TEMP_MEDIA_TTL_DAYS,
  });
}

export async function readTemporaryMedia(path: string): Promise<{ media: Blob; contentType: string } | null> {
  const result = await get(path, { access: "private" });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return {
    media: await new Response(result.stream).blob(),
    contentType: result.blob.contentType ?? "application/octet-stream",
  };
}

export async function removeTemporaryMedia(path: string): Promise<void> {
  await del(path);
}

export async function removeProjectAsset(path: string): Promise<void> {
  await del(path);
}
