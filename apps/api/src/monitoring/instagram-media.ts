import type { Prisma } from "@prisma/client";

const instagramMediaMimes = {
  IMAGE: "image/jpeg",
  VIDEO: "video/mp4",
} as const;
type InstagramMediaType = keyof typeof instagramMediaMimes;
export type InstagramMediaMime =
  (typeof instagramMediaMimes)[InstagramMediaType];

type InstagramMedia =
  | { state: "AVAILABLE"; mediaUrl: string }
  | { state: "DENIED" | "UNAVAILABLE" };

type Child = { id: string; mediaType: InstagramMediaType; position: number };
type Carousel =
  | { state: "DENIED" }
  | { state: "AVAILABLE"; children: Child[]; incomplete: boolean };
const mediaIdPattern = /^\d{1,32}$/u;

export async function registerInstagramMedia(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  observationId: string,
  mediaId: string,
  mediaType: InstagramMediaType | "CAROUSEL_ALBUM",
) {
  await tx.telegramMediaCollection.createMany({
    data: {
      organizationId,
      actorId,
      observationId,
      provider: "INSTAGRAM",
      providerUniqueId: mediaId,
      reference: mediaId,
      mime:
        mediaType === "CAROUSEL_ALBUM" ? null : instagramMediaMimes[mediaType],
      kind: mediaType === "CAROUSEL_ALBUM" ? "CAROUSEL" : "FILE",
    },
    skipDuplicates: true,
  });
}

export async function registerInstagramChildren(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  observationId: string,
  parentReference: string,
  children: Child[],
) {
  if (!children.length) return;
  await tx.telegramMediaCollection.createMany({
    data: children.map(({ id, mediaType, position }) => ({
      organizationId,
      actorId,
      observationId,
      provider: "INSTAGRAM",
      providerUniqueId: id,
      reference: id,
      parentReference,
      position,
      mime: instagramMediaMimes[mediaType],
    })),
    skipDuplicates: true,
  });
}

export async function boundedInstagramResponse(response: Response) {
  const maximum = 65_536;
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing Instagram media response");
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    for (
      let result = await reader.read();
      !result.done;
      result = await reader.read()
    ) {
      bytes += result.value.byteLength;
      if (bytes > maximum) {
        await reader.cancel();
        throw new Error("Instagram media response is too large");
      }
      chunks.push(Buffer.from(result.value));
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}

async function graphMedia(
  credential: string,
  mediaId: string,
  fields: string,
  children = false,
  cursor?: string,
  timeout = 8_000,
) {
  const version = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION ?? "";
  if (!/^v\d{1,3}\.0$/u.test(version) || !mediaIdPattern.test(mediaId)) {
    throw new Error("Instagram media collection unavailable");
  }
  const endpoint = new URL(
    "https://graph.instagram.com/" +
      version +
      "/" +
      mediaId +
      (children ? "/children" : ""),
  );
  endpoint.searchParams.set("fields", fields);
  if (children) endpoint.searchParams.set("limit", "10");
  if (cursor) endpoint.searchParams.set("after", cursor);
  try {
    const response = await fetch(endpoint, {
      headers: { authorization: "Bearer " + credential },
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      await response.body?.cancel();
      return null;
    }
    const raw = await boundedInstagramResponse(response);
    if (!response.ok) {
      if ([10, 190, 200].includes(raw?.error?.code)) return null;
      throw new Error();
    }
    return raw;
  } catch {
    throw new Error("Instagram media lookup failed");
  }
}

/** Re-resolve the signed URL from the official API for the same owned media ID. */
export async function resolveInstagramMedia(
  credential: string,
  accountId: string,
  mediaId: string,
  expectedMime: InstagramMediaMime,
): Promise<InstagramMedia> {
  if (!mediaIdPattern.test(accountId))
    throw new Error("Instagram media lookup failed");
  const raw = await graphMedia(
    credential,
    mediaId,
    "id,owner,media_type,media_url",
  );
  if (raw?.id !== mediaId || raw?.owner?.id !== accountId)
    return { state: "DENIED" };
  if (
    raw.media_type !== (expectedMime === "video/mp4" ? "VIDEO" : "IMAGE") ||
    typeof raw.media_url !== "string" ||
    !raw.media_url.length ||
    raw.media_url.length > 4096 ||
    /[\p{Cc}\p{Z}]/u.test(raw.media_url)
  )
    return { state: "UNAVAILABLE" };
  return { state: "AVAILABLE", mediaUrl: raw.media_url };
}

export async function listInstagramCarousel(
  credential: string,
  accountId: string,
  parentId: string,
): Promise<Carousel> {
  if (!mediaIdPattern.test(accountId))
    throw new Error("Instagram media lookup failed");
  const parent = await graphMedia(
    credential,
    parentId,
    "id,owner,media_type",
    false,
    undefined,
    4_000,
  );
  if (
    parent?.id !== parentId ||
    parent?.owner?.id !== accountId ||
    parent?.media_type !== "CAROUSEL_ALBUM"
  )
    return { state: "DENIED" };
  const result: Child[] = [];
  const seen = new Set([parentId]);
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let incomplete = false;
  let position = 0;
  for (let page = 0; page < 2; page++) {
    const raw = await graphMedia(
      credential,
      parentId,
      "id,media_type",
      true,
      cursor,
      4_000,
    );
    if (raw === null) return { state: "DENIED" };
    if (!Array.isArray(raw?.data) || raw.data.length > 10)
      throw new Error("Invalid Instagram carousel response");
    for (const child of raw.data) {
      position++;
      if (
        typeof child?.id !== "string" ||
        !mediaIdPattern.test(child.id) ||
        seen.has(child.id) ||
        (child.media_type !== "IMAGE" && child.media_type !== "VIDEO")
      ) {
        incomplete = true;
        continue;
      }
      seen.add(child.id);
      result.push({ id: child.id, mediaType: child.media_type, position });
    }
    if (!raw.paging?.next)
      return { state: "AVAILABLE", children: result, incomplete };
    const after = raw.paging?.cursors?.after;
    if (
      typeof after !== "string" ||
      !/^[A-Za-z0-9._~+/=-]{1,1024}$/u.test(after) ||
      cursors.has(after)
    )
      return { state: "AVAILABLE", children: result, incomplete: true };
    cursors.add(after);
    cursor = after;
  }
  return { state: "AVAILABLE", children: result, incomplete: true };
}
