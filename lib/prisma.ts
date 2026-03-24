import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  const connectionString = `${process.env.DATABASE_URL}`;
  const url = new URL(connectionString);
  const isLocalDatabase =
    url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const sslMode = url.searchParams.get("sslmode");

  const adapter = new PrismaPg({
    connectionString,
    ssl:
      sslMode === "disable" || isLocalDatabase
        ? false
        : { rejectUnauthorized: false },
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
