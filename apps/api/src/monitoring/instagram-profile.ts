import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { boundedInstagramResponse } from "./instagram-media";

type InstagramProfile = {
  state: "AVAILABLE";
  title: string;
  description: string | null;
  followerCount: number | null;
  photo: { url: string; fingerprint: string } | null | undefined;
};

function boundedText(value: unknown, limit: number) {
  return typeof value === "string" && !value.includes("\u0000")
    ? value.slice(0, limit)
    : null;
}

function profilePhoto(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    /[\p{Cc}\p{Z}]/u.test(value)
  )
    return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return undefined;
    return {
      url: url.href,
      fingerprint: createHash("sha256")
        .update(url.origin + url.pathname)
        .digest("hex"),
    };
  } catch {
    return undefined;
  }
}

export async function collectInstagramProfile(
  credential: string,
  accountId: string,
): Promise<InstagramProfile | { state: "DENIED" | "UNAVAILABLE" }> {
  const version = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION ?? "";
  if (!/^v\d{1,3}\.0$/u.test(version) || !/^\d{1,32}$/u.test(accountId))
    return { state: "UNAVAILABLE" };
  const endpoint = new URL("https://graph.instagram.com/" + version + "/me");
  endpoint.searchParams.set(
    "fields",
    "user_id,username,name,biography,followers_count,has_profile_pic,profile_picture_url",
  );
  try {
    const response = await fetch(endpoint, {
      headers: { authorization: "Bearer " + credential },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      return { state: "DENIED" };
    }
    const payload = await boundedInstagramResponse(response);
    if (!response.ok)
      return {
        state: [10, 190, 200].includes(payload?.error?.code)
          ? "DENIED"
          : "UNAVAILABLE",
      };
    if (payload?.user_id !== accountId)
      return { state: payload?.user_id ? "DENIED" : "UNAVAILABLE" };
    const username = boundedText(payload.username, 30);
    if (!username || !/^[A-Za-z0-9._]{1,30}$/u.test(username))
      return { state: "UNAVAILABLE" };
    const followerCount = payload.followers_count;
    return {
      state: "AVAILABLE",
      title: boundedText(payload.name, 256)?.trim() || username,
      description: boundedText(payload.biography, 4096),
      followerCount:
        Number.isSafeInteger(followerCount) && followerCount >= 0
          ? followerCount
          : null,
      photo:
        payload.has_profile_pic === false
          ? null
          : profilePhoto(payload.profile_picture_url),
    };
  } catch {
    return { state: "UNAVAILABLE" };
  }
}

export async function registerInstagramProfilePhoto(
  tx: Prisma.TransactionClient,
  scope: {
    organizationId: string;
    sourceId: string;
    actorId: string;
    accountId: string;
    runId: string;
  },
  photo: InstagramProfile["photo"],
) {
  if (!photo) return photo;
  const { organizationId, sourceId, actorId, accountId, runId } = scope;
  const job = await tx.telegramMediaCollection.create({
    data: {
      organizationId,
      sourceId,
      actorId,
      provider: "INSTAGRAM",
      kind: "PROFILE",
      reference: accountId,
      providerUniqueId: runId,
      mime: "image/jpeg",
      profileFingerprint: photo.fingerprint,
    },
    select: { id: true },
  });
  return job.id;
}
