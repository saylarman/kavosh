import {
  BadGatewayException,
  HttpException,
  ServiceUnavailableException,
} from "@nestjs/common";

type InstagramPost = {
  id: string;
  text: string;
  publishedAt: Date;
  originalUrl?: string;
  mediaType?: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  engagement?: bigint;
};

const limit = 20;

export function planInstagramPage(
  page: { posts: InstagramPost[]; nextCursor: string | null },
  completed: Date | null,
  pending: Date | null,
) {
  const watermark = page.posts.reduce<Date | null>(
    (latest, post) =>
      !latest || post.publishedAt > latest ? post.publishedAt : latest,
    pending ?? completed,
  );
  return {
    completed: page.nextCursor === null ? watermark : completed,
    pending: page.nextCursor === null ? null : watermark,
  };
}

export async function collectInstagramPage(
  credential: string,
  accountId: string,
  cursor: string | null,
) {
  const version = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION ?? "";
  if (!/^v\d{1,3}\.0$/u.test(version) || !/^\d{1,32}$/u.test(accountId))
    throw new ServiceUnavailableException(
      "Instagram collection is not configured",
    );
  const endpoint = new URL(
    "https://graph.instagram.com/" + version + "/me/media",
  );
  endpoint.searchParams.set("limit", String(limit));
  endpoint.searchParams.set(
    "fields",
    "id,caption,timestamp,permalink,media_type,like_count,comments_count",
  );
  if (cursor) endpoint.searchParams.set("after", cursor);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      headers: { authorization: "Bearer " + credential },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new BadGatewayException("Instagram collection unavailable");
  }
  if (response.status === 429)
    throw new HttpException("Instagram rate limited", 429);
  if (response.status >= 500)
    throw new BadGatewayException("Instagram collection unavailable");
  const raw = await response.json().catch(() => null);
  if (!response.ok) {
    const code = raw?.error?.code;
    if ([4, 17, 32, 613].includes(code))
      throw new HttpException("Instagram rate limited", 429);
    if ([10, 190, 200].includes(code) || [401, 403].includes(response.status))
      throw new HttpException("Instagram access denied", 403);
    throw new HttpException("Instagram rejected collection", 400);
  }
  if (!Array.isArray(raw?.data) || raw.data.length > limit)
    throw new BadGatewayException("Invalid Instagram media page");
  const posts: InstagramPost[] = [];
  for (const item of raw.data) {
    const publishedAt = new Date(item?.timestamp);
    if (
      typeof item?.id !== "string" ||
      !/^\d{1,32}$/u.test(item.id) ||
      typeof item.timestamp !== "string" ||
      !Number.isFinite(+publishedAt) ||
      publishedAt > new Date() ||
      (item.caption !== undefined &&
        (typeof item.caption !== "string" ||
          item.caption.length > 10000 ||
          item.caption.includes("\u0000")))
    )
      throw new BadGatewayException("Invalid Instagram media entry");
    const originalUrl =
      typeof item.permalink === "string" &&
      /^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[A-Za-z0-9_-]{1,128}\/$/u.test(
        item.permalink,
      )
        ? item.permalink
        : undefined;
    const mediaType = ["IMAGE", "VIDEO", "CAROUSEL_ALBUM"].includes(
      item.media_type,
    )
      ? item.media_type
      : undefined;
    const engagement = [item.like_count, item.comments_count].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    )
      ? BigInt(item.like_count) + BigInt(item.comments_count)
      : undefined;
    posts.push({
      id: item.id,
      text: item.caption ?? "",
      publishedAt,
      originalUrl,
      mediaType,
      engagement,
    });
  }
  const after = raw.paging?.cursors?.after;
  if (
    raw.paging?.next &&
    (typeof after !== "string" ||
      !after.length ||
      after.length > 1024 ||
      after === cursor)
  )
    throw new BadGatewayException("Invalid Instagram continuation");
  return { posts, nextCursor: raw.paging?.next ? String(after) : null };
}
