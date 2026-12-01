import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer from "nodemailer";

@Injectable()
export class AccountMail {
  async deliver(
    email: string,
    page: "invitation" | "account-action",
    token: string,
  ) {
    const capture = process.env.KAVOSH_TEST_MAIL_CAPTURE;
    if (process.env.NODE_ENV === "test" && capture) {
      if (!email.endsWith(".invalid"))
        throw new ServiceUnavailableException(
          "Test mail requires a synthetic recipient",
        );
      await writeFile(
        join(capture, randomUUID() + ".json"),
        JSON.stringify({ email, page, token }),
        { flag: "wx", mode: 0o600 },
      );
      return;
    }
    const smtp = process.env.KAVOSH_SMTP_URL;
    const sender = process.env.KAVOSH_SMTP_FROM;
    const origin = process.env.PUBLIC_ORIGIN;
    try {
      if (!smtp || !sender || !origin) throw new Error();
      const host = new URL(smtp);
      if (
        !["smtp:", "smtps:"].includes(host.protocol) ||
        host.search ||
        host.hash ||
        (host.pathname && host.pathname !== "/")
      )
        throw new Error();
      const recipientUrl = new URL("/" + page, origin);
      if (
        recipientUrl.protocol !== "https:" &&
        !["localhost", "127.0.0.1"].includes(recipientUrl.hostname)
      )
        throw new Error();
      recipientUrl.hash = token;
      const transport = nodemailer.createTransport({
        host: host.hostname,
        port: Number(host.port || (host.protocol === "smtps:" ? 465 : 587)),
        secure: host.protocol === "smtps:",
        requireTLS: true,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
        disableFileAccess: true,
        disableUrlAccess: true,
        auth: host.username
          ? {
              user: decodeURIComponent(host.username),
              pass: decodeURIComponent(host.password),
            }
          : undefined,
      });
      const result = await transport.sendMail({
        from: sender,
        to: email,
        subject: "کاوش | Kavosh account action",
        text:
          "برای ادامه از پیوند زیر استفاده کنید.\nUse this one-time link to continue.\n\n" +
          recipientUrl.href,
      });
      if (result.accepted.length !== 1) throw new Error();
    } catch {
      throw new ServiceUnavailableException(
        "Account mail delivery is unavailable",
      );
    }
  }
}
