import { randomUUID } from "node:crypto";
import { isEmail } from "class-validator";
import { hashPassword } from "./credentials";
import type { Database } from "./database";

const action = "identity.initial_administrator_created";

export async function initializeAdministrator(
  db: Database,
  address: string,
  password: string,
) {
  const email = address.trim().toLowerCase();
  if (email.length > 254 || !isEmail(email))
    throw new RangeError("Enter a valid email address.");
  const passwordHash = await hashPassword(password);
  return db.$transaction(
    async (tx) => {
      if (
        (await tx.user.findFirst({ select: { id: true } })) ||
        (await tx.auditEvent.findFirst({
          where: { action },
          select: { id: true },
        }))
      )
        return false;
      const { id } = await tx.user.create({
        data: {
          email,
          passwordHash,
          platformAdmin: true,
          verifiedAt: new Date(),
        },
        select: { id: true },
      });
      await tx.auditEvent.create({
        data: {
          action,
          actorId: id,
          objectType: "user",
          objectId: id,
          correlationId: randomUUID(),
        },
      });
      return true;
    },
    { isolationLevel: "Serializable" },
  );
}
