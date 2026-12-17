import type { Prisma } from "@/generated/prisma/client";

export const driveAccessSelect = {
  id: true,
  emailAccountId: true,
  provider: true,
  updatedAt: true,
  accessToken: true,
  refreshToken: true,
  expiresAt: true,
} as const satisfies Prisma.DriveConnectionSelect;

export type DriveAccess = Prisma.DriveConnectionGetPayload<{
  select: typeof driveAccessSelect;
}>;
