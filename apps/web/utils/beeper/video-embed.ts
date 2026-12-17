// Build player URLs from known share formats. Message HTML never becomes an iframe.
export function messageVideoEmbed(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    return null;
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/$/, "");
  if (
    [
      "youtube.com",
      "m.youtube.com",
      "music.youtube.com",
      "youtube-nocookie.com",
      "youtu.be",
    ].includes(host)
  ) {
    const id =
      host === "youtu.be"
        ? path.slice(1)
        : path === "/watch"
          ? url.searchParams.get("v")
          : path.match(/^\/(?:embed|live|shorts)\/([\w-]+)$/)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    const player = new URL("https://www.youtube-nocookie.com/embed/" + id);
    const time =
      url.searchParams.get("t") ||
      url.searchParams.get("start") ||
      new URLSearchParams(url.hash.slice(1)).get("t");
    const start = time?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (start) {
      const seconds =
        Number(start[1] || 0) * 3600 +
        Number(start[2] || 0) * 60 +
        Number(start[3] || 0);
      if (Number.isSafeInteger(seconds) && seconds > 0)
        player.searchParams.set("start", String(seconds));
    }
    return { provider: "YouTube", src: player.href, key: "youtube:" + id };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const match = path.match(
      /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d+)(?:\/([a-z0-9]+))?$/i,
    );
    if (!match) return null;
    const player = new URL("https://player.vimeo.com/video/" + match[1]);
    const hash = match[2] || url.searchParams.get("h");
    if (hash && /^[a-z\d]+$/i.test(hash)) player.searchParams.set("h", hash);
    player.searchParams.set("dnt", "1");
    return { provider: "Vimeo", src: player.href, key: "vimeo:" + match[1] };
  }
  if (host === "loom.com") {
    const id = path.match(/^\/(?:share|embed)\/([a-f\d]{32})$/i)?.[1];
    if (id)
      return {
        provider: "Loom",
        src: "https://www.loom.com/embed/" + id,
        key: "loom:" + id,
      };
  }
  return null;
}
