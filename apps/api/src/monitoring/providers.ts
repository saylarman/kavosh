import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
} from "@nestjs/common";
import { InstagramOAuthTransport } from "./instagram-oauth";

export function deliveryOrigin() {
  try {
    const candidate = new URL(process.env.KAVOSH_TELEGRAM_WEBHOOK_ORIGIN ?? "");
    return candidate.protocol === "https:" &&
      candidate.origin === process.env.KAVOSH_TELEGRAM_WEBHOOK_ORIGIN &&
      candidate.hostname.includes(".") &&
      !/^[0-9.]+$/u.test(candidate.hostname)
      ? candidate.origin
      : null;
  } catch {
    return null;
  }
}

export type ProviderName = "TELEGRAM" | "INSTAGRAM";
export type ProviderIdentity = { externalId: string; label: string };
export interface ProviderAdapter {
  verifyCredential(credential: string): Promise<ProviderIdentity>;
  verifySource(
    credential: string,
    identifier: string,
    accountId: string,
  ): Promise<string | null>;
}

type TelegramResult = {
  id?: number;
  is_bot?: boolean;
  username?: string;
  type?: string;
  status?: string;
  title?: string;
  description?: string;
  file_path?: unknown;
  file_size?: unknown;
  photo?: unknown;
};

@Injectable()
export class TelegramBotAdapter implements ProviderAdapter {
  private async invoke<Result extends TelegramResult | number = TelegramResult>(
    credential: string,
    method:
      | "getMe"
      | "getChat"
      | "getChatMember"
      | "getChatMemberCount"
      | "getFile"
      | "setWebhook",
    input?: object,
  ): Promise<Result | null> {
    if (!/^[0-9]{5,16}:[A-Za-z0-9_-]{20,100}$/u.test(credential))
      throw new BadRequestException("Invalid Telegram bot token format");
    let response: Response;
    try {
      response = await fetch(
        "https://api.telegram.org/bot" + credential + "/" + method,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(6000),
          ...(input
            ? {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(input),
              }
            : {}),
        },
      );
    } catch {
      throw new BadGatewayException("Telegram is temporarily unavailable");
    }
    if (response.status === 429)
      throw new HttpException("Telegram rate limit reached", 429);
    if ([400, 401, 403, 404].includes(response.status)) return null;
    if (!response.ok)
      throw new BadGatewayException("Telegram is temporarily unavailable");
    const payload = await response.json().catch(() => undefined);
    if (
      payload?.ok !== true ||
      (method === "setWebhook"
        ? payload.result !== true
        : method === "getChatMemberCount"
          ? !Number.isSafeInteger(payload.result) || payload.result < 0
          : !payload.result ||
            typeof payload.result !== "object" ||
            Array.isArray(payload.result))
    )
      throw new BadGatewayException("Telegram returned an invalid response");
    return (payload.result === true ? {} : payload.result) as Result;
  }

  async resolveMedia(credential: string, fileId: string) {
    return this.invoke(credential, "getFile", { file_id: fileId });
  }

  async configureDelivery(credential: string, url: string, secret: string) {
    const result = await this.invoke(credential, "setWebhook", {
      url,
      secret_token: secret,
      allowed_updates: ["channel_post", "edited_channel_post"],
      max_connections: 2,
    });
    if (!result)
      throw new BadGatewayException("Telegram rejected webhook configuration");
  }

  async verifyCredential(credential: string): Promise<ProviderIdentity> {
    const bot = await this.invoke(credential, "getMe");
    if (!bot) throw new BadRequestException("Telegram rejected the credential");
    if (
      !bot.is_bot ||
      !Number.isSafeInteger(bot.id) ||
      typeof bot.username !== "string" ||
      !/^[a-zA-Z0-9_]{5,32}$/u.test(bot.username)
    )
      throw new BadGatewayException(
        "Telegram returned an invalid bot identity",
      );
    return { externalId: String(bot.id), label: bot.username };
  }

  async refreshMetadata(
    credential: string,
    identifier: string,
    accountId: string,
    expectedRemoteId?: string | null,
  ): Promise<{
    remoteId: string;
    title: string | null;
    description: string | null;
    memberCount?: number | null;
    profilePhoto?: unknown;
  } | null> {
    const remoteId = await this.verifySource(credential, identifier, accountId);
    if (!remoteId || (expectedRemoteId && remoteId !== expectedRemoteId))
      return null;
    const chat = await this.invoke(credential, "getChat", {
      chat_id: remoteId,
    });
    if (
      !chat ||
      String(chat.id) !== remoteId ||
      !["channel", "supergroup"].includes(chat.type ?? "")
    )
      return null;
    const memberCount = await this.invoke<number>(
      credential,
      "getChatMemberCount",
      {
        chat_id: remoteId,
      },
    );
    return {
      remoteId,
      memberCount,
      profilePhoto: chat.photo ?? null,
      title: typeof chat.title === "string" ? chat.title.slice(0, 256) : null,
      description:
        typeof chat.description === "string"
          ? chat.description.slice(0, 4096)
          : null,
    };
  }

  async verifySource(
    credential: string,
    identifier: string,
    accountId: string,
  ) {
    const botId = Number(accountId);
    if (
      !/^[a-z][a-z0-9_]{4,31}$/u.test(identifier) ||
      !Number.isSafeInteger(botId) ||
      botId <= 0
    )
      return null;
    const chat = await this.invoke(credential, "getChat", {
      chat_id: "@" + identifier,
    });
    if (
      !chat ||
      !Number.isSafeInteger(chat.id) ||
      (chat.type !== "channel" && chat.type !== "supergroup")
    )
      return null;
    const membership = await this.invoke(credential, "getChatMember", {
      chat_id: chat.id,
      user_id: botId,
    });
    if (
      membership?.status !== "administrator" &&
      membership?.status !== "creator"
    )
      return null;
    return String(chat.id);
  }
}

@Injectable()
export class ProviderRegistry {
  constructor(
    private readonly telegram: TelegramBotAdapter,
    private readonly instagram: InstagramOAuthTransport,
  ) {}

  adapter(name: ProviderName): ProviderAdapter {
    if (name === "TELEGRAM") return this.telegram;
    return {
      verifyCredential: () => {
        throw new BadRequestException("Use Instagram OAuth");
      },
      verifySource: async (credential, identifier, accountId) => {
        const account = await this.instagram.profile(credential);
        return account.externalId === accountId &&
          account.label.toLowerCase() === identifier
          ? account.externalId
          : null;
      },
    };
  }
}
