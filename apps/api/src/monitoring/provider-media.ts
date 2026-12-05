import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import type { InstagramMediaMime } from "./instagram-media";

const blocked = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(address, bits);
}

export const telegramMime = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  mp4: "video/mp4",
  pdf: "application/pdf",
} as const;
export type ProviderMediaMime =
  (typeof telegramMime)[keyof typeof telegramMime];

/** Fixed provider host with a single validated relative path and pinned address. */
export async function fetchTelegramMedia(
  credential: string,
  path: string,
  expectedMime: ProviderMediaMime,
  maxBytes: number,
) {
  const hostname = "api.telegram.org";
  if (
    !/^[0-9]{5,16}:[A-Za-z0-9_-]{20,100}$/u.test(credential) ||
    !["photos", "videos", "documents"].some((prefix) =>
      path.startsWith(prefix + "/"),
    ) ||
    !/^[a-z]+\/[A-Za-z0-9_-]{1,120}\.[a-z]{2,4}$/u.test(path) ||
    telegramMime[path.split(".").at(-1) as keyof typeof telegramMime] !==
      expectedMime
  )
    throw new Error("Invalid provider media reference");
  return fetchPinnedMedia(
    hostname,
    "/file/bot" + credential + "/" + path,
    expectedMime,
    maxBytes,
    true,
  );
}

export async function fetchInstagramMedia(
  mediaUrl: string,
  maxBytes: number,
  expectedMime: InstagramMediaMime,
) {
  const target = new URL(mediaUrl);
  if (
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.port ||
    target.hash ||
    !/^scontent(?:[.-][a-z0-9-]+)*\.(?:cdninstagram\.com|fbcdn\.net)$/u.test(
      target.hostname,
    ) ||
    target.pathname === "/"
  )
    throw new Error("Invalid Instagram media destination");
  return fetchPinnedMedia(
    target.hostname,
    target.pathname + target.search,
    expectedMime,
    maxBytes,
    false,
  );
}

async function fetchPinnedMedia(
  hostname: string,
  path: string,
  expectedMime: ProviderMediaMime,
  maxBytes: number,
  allowOctetStream: boolean,
) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new Error("Invalid media size limit");
  const signal = AbortSignal.timeout(10_000);
  const address = await new Promise<string>((resolve, reject) => {
    const abort = () => reject(new Error("Provider media lookup timed out"));
    signal.addEventListener("abort", abort, { once: true });
    void lookup(hostname, { all: true, family: 4 }).then(
      (records) => {
        signal.removeEventListener("abort", abort);
        if (
          !records.length ||
          records.some(
            ({ address }) => !isIPv4(address) || blocked.check(address),
          )
        ) {
          reject(new Error("Invalid provider media destination"));
          return;
        }
        resolve(records[0].address);
      },
      () => {
        signal.removeEventListener("abort", abort);
        reject(new Error("Provider media lookup failed"));
      },
    );
  });
  return new Promise<Buffer>((resolve, reject) => {
    const transfer = request(
      {
        hostname: address,
        servername: hostname,
        headers: { Host: hostname },
        path,
        agent: false,
        signal,
      },
      (response) => {
        const announced = response.headers["content-length"];
        const mime = response.headers["content-type"]
          ?.split(";")[0]
          .trim()
          .toLowerCase();
        const encoding = response.headers["content-encoding"];
        if (
          response.statusCode !== 200 ||
          (mime !== expectedMime &&
            !(allowOctetStream && mime === "application/octet-stream")) ||
          (encoding !== undefined && encoding !== "identity") ||
          (announced !== undefined &&
            (!/^\d+$/u.test(announced) || Number(announced) > maxBytes))
        ) {
          response.destroy();
          reject(new Error("Rejected provider media response"));
          return;
        }
        let total = 0;
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            reject(new Error("Provider media exceeds the byte limit"));
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.once("error", () =>
          reject(new Error("Provider media transfer failed")),
        );
        response.once("end", () => {
          if (
            !total ||
            (announced !== undefined && total !== Number(announced))
          ) {
            reject(new Error("Provider media response was incomplete"));
            return;
          }
          resolve(Buffer.concat(chunks, total));
        });
      },
    );
    transfer.once("error", () =>
      reject(new Error("Provider media transfer failed")),
    );
    transfer.end();
  });
}
