import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePairedOwner } from "@/utils/mobile-pairing/paired-session";
import { localWorkspaceRoot } from "@/utils/local-workspace";
import { withAuth } from "@/utils/middleware";
import { workspaceRelease } from "@/utils/mobile-pairing/workspace-release";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const metadata = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  code: z.number().int().positive(),
  size: z
    .number()
    .int()
    .positive()
    .max(32 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

async function offer(path: string) {
  try {
    const info = metadata.parse(
      JSON.parse(await readFile(`${path}.json`, "utf8")),
    );
    return (await stat(path)).size === info.size ? info : null;
  } catch {
    return null;
  }
}

export const GET = withAuth("mobile/update", async (request) => {
  await requirePairedOwner(request, request.auth.userId);
  const apk = resolve(
    localWorkspaceRoot(),
    ".context/artifacts/1a2o-android-personal.apk",
  );
  const android = await offer(apk);
  const digest = new URL(request.url).searchParams.get("download");
  if (digest === null)
    return NextResponse.json({ web: workspaceRelease, android }, { headers });
  const unavailable = () => new NextResponse(null, { status: 409, headers });
  if (!android || digest !== android.sha256) return unavailable();
  // Bind the download to the exact offer the phone accepted even if a new
  // APK was staged while the user was deciding.
  const data = await readFile(apk).catch(() => null);
  if (
    !data ||
    data.length !== android.size ||
    createHash("sha256").update(data).digest("hex") !== digest
  )
    return unavailable();
  return new NextResponse(new Uint8Array(data), {
    headers: {
      ...headers,
      "Content-Length": String(data.length),
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="1a2o-${android.version}.apk"`,
    },
  });
});
