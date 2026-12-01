import { BadRequestException } from "@nestjs/common";
import type { ProviderName } from "./providers";

const telegramReserved = new Set([
  "joinchat",
  "addstickers",
  "addemoji",
  "proxy",
  "socks",
  "share",
  "iv",
  "login",
  "premium",
  "invoice",
  "boost",
  "confirmphone",
]);
const instagramReserved = new Set([
  "accounts",
  "directory",
  "explore",
  "reels",
  "stories",
  "direct",
  "about",
  "developer",
  "challenge",
]);
export function canonicalSource(provider: ProviderName, raw: string) {
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    )
      throw new Error();
    const host = url.hostname.toLowerCase();
    const route = /^\/([a-z0-9_.]+)\/?$/iu.exec(url.pathname);
    if (!route) throw new Error();
    const identifier = route[1].toLowerCase();
    if (
      provider === "TELEGRAM" &&
      host === "t.me" &&
      /^[a-z][a-z0-9_]{4,31}$/u.test(identifier) &&
      !telegramReserved.has(identifier)
    ) {
      return { identifier, canonicalUrl: "https://t.me/" + identifier };
    }
    if (
      provider === "INSTAGRAM" &&
      ["instagram.com", "www.instagram.com"].includes(host) &&
      /^[a-z0-9_][a-z0-9_.]{0,29}$/u.test(identifier) &&
      !instagramReserved.has(identifier)
    ) {
      return {
        identifier,
        canonicalUrl: "https://www.instagram.com/" + identifier + "/",
      };
    }
  } catch {
    /* Invalid URLs have the same response. */
  }
  throw new BadRequestException("Unsupported public source URL");
}
