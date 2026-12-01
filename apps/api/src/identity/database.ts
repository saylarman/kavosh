import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is required");
    const configuredSize = process.env.KAVOSH_DATABASE_POOL_MAX;
    const max =
      configuredSize === undefined ? undefined : Number(configuredSize);
    if (max !== undefined && (!Number.isInteger(max) || max < 1 || max > 50)) {
      throw new Error("KAVOSH_DATABASE_POOL_MAX must be between 1 and 50");
    }
    super({ adapter: new PrismaPg({ connectionString, max }) });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
