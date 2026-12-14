import { PrismaClient } from "@prisma/client";
import { validatedEnv } from "./env";

const globalForPrisma = globalThis;

// Shared singleton in every environment (including serverless production) so
// repeated invocations reuse one client instead of opening new connections.
// Runtime queries use DATABASE_URL (Neon pooled); DIRECT_URL in the schema is
// used only for migrations.
export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

globalForPrisma.prisma = prisma;
