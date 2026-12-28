import "server-only";
import { createHash } from "node:crypto";
import { env } from "@/env";

// The ID belongs to the running server. A candidate still building on disk
// cannot prompt a phone to reload early.
const release = env.LOCAL_NEXT_BUILD_DIR || process.env.NEXT_DEPLOYMENT_ID;
export const workspaceRelease = release
  ? createHash("sha256").update(release).digest("hex").slice(0, 20)
  : null;
