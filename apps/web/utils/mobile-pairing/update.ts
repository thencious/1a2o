export type PhoneVersions = {
  web: string | null;
  android: { version: string; code: number; sha256: string } | null;
};

// 1.2.2 and earlier only report a human-readable version and support
// WebView downloads. New shells report the Android version code as well.
export function phoneUpdate(
  ua: string,
  release: string | null,
  versions: PhoneVersions,
) {
  const installed = /1a2o-Android\/(\d+\.\d+\.\d+)\b/.exec(ua)?.[1];
  if (!installed) return null;
  const code = /1a2o-Updates\/(\d+)\b/.exec(ua)?.[1];
  const { android, web } = versions;
  if (
    android &&
    /^[0-9a-f]{64}$/.test(android.sha256) &&
    (code
      ? android.code > Number(code)
      : newerVersion(installed, android.version))
  ) {
    return {
      type: code ? ("install" as const) : ("download" as const),
      id: android.sha256,
      url: code
        ? `onea2o://update/${android.sha256}`
        : `/api/mobile/update?download=${android.sha256}`,
    };
  }
  if (release && web && web !== release)
    return { type: "reload" as const, id: web };
  return null;
}

function newerVersion(installed: string, version: string) {
  const next = version.split(".").map(Number);
  const now = installed.split(".").map(Number);
  for (const [index, value] of now.entries()) {
    if (next[index] !== value) return next[index] > value;
  }
  return false;
}
