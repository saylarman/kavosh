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

export async function registerInstagramMedia(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  observationId: string,
  mediaId: string,
  mediaType: InstagramMediaType,
) {
  await tx.telegramMediaCollection.createMany({
    data: {
      organizationId,
      actorId,
      observationId,
      provider: "INSTAGRAM",
      providerUniqueId: mediaId,
      reference: mediaId,
      mime: instagramMediaMimes[mediaType],
    },
    skipDuplicates: true,
  });
}

async function boundedResponse(response: Response) {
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

/** Re-resolve the signed URL from the official API for the same owned media ID. */
export async function resolveInstagramMedia(
  credential: string,
  accountId: string,
  mediaId: string,
  expectedMime: InstagramMediaMime,
): Promise<InstagramMedia> {
  const version = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION ?? "";
  if (
    !/^v\d{1,3}\.0$/u.test(version) ||
    !/^\d{1,32}$/u.test(accountId) ||
    !/^\d{1,32}$/u.test(mediaId)
  ) {
    throw new Error("Instagram media collection unavailable");
  }
  const endpoint = new URL(
    "https://graph.instagram.com/" + version + "/" + mediaId,
  );
  endpoint.searchParams.set("fields", "id,owner,media_type,media_url");
  try {
    const response = await fetch(endpoint, {
      headers: { authorization: "Bearer " + credential },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404
    ) {
      await response.body?.cancel();
      return { state: "DENIED" };
    }
    const raw = await boundedResponse(response);
    if (!response.ok) {
      if ([10, 190, 200].includes(raw?.error?.code)) return { state: "DENIED" };
      throw new Error();
    }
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
  } catch {
    throw new Error("Instagram media lookup failed");
  }
}
