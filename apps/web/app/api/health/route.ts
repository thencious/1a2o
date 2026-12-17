import { NextResponse } from "next/server";
import prisma from "@/utils/prisma";
import { withError } from "@/utils/middleware";
import { env } from "@/env";

export const GET = withError("health", async (request) => {
  const logger = request.logger;
  const healthApiKey = request.headers.get("x-health-api-key");
  const expectedKey = env.HEALTH_API_KEY;

  // Startup and load balancer checks need no credentials or database access.
  // Identify the workspace so a different service on port 3000 can't pass.
  if (!healthApiKey) {
    return NextResponse.json(
      { status: "ok" },
      {
        headers: { "cache-control": "no-store", "x-workspace-app": "1a2o" },
      },
    );
  }
  if (!expectedKey || healthApiKey !== expectedKey) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Deep health check with valid API key
  try {
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
        database: {
          status: "healthy",
        },
      },
      { status: 200 },
    );
  } catch (error) {
    logger.error("Health check failed", { error });

    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: "Database connection failed",
      },
      { status: 503 },
    );
  }
});
