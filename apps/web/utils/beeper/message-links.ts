import { linkifyPlainText } from "@inboxzero/mail-ui/linkify";
import type { ChatLinkPreview } from "./types";
import { messageVideoEmbed } from "./video-embed";

export function webLinkUrl(value: string) {
  try {
    const url = new URL(value);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function messagePreviewLinks(
  text: string,
  supplied: ChatLinkPreview[] = [],
) {
  const links = new Map<string, ChatLinkPreview>();
  for (const preview of supplied) {
    const url = webLinkUrl(preview.url);
    if (url) links.set(messageVideoEmbed(url)?.key ?? url, { ...preview, url });
  }
  // Beeper already associates these cards with their source messages, including
  // shortened and tracking URLs. Mixing in detected URLs duplicates those cards.
  const hasSuppliedCards = links.size > 0;
  // A bridge can supply just one card even when another link is a video.
  const videos = new Map<string, ChatLinkPreview>();
  for (const segment of linkifyPlainText(text)) {
    if (segment.type !== "link") continue;
    const url = webLinkUrl(segment.href);
    if (!url) continue;
    const video = messageVideoEmbed(url);
    if (video) {
      if (!videos.has(video.key))
        videos.set(video.key, { title: "", ...links.get(video.key), url });
      links.delete(video.key);
    } else if (!hasSuppliedCards && !links.has(url))
      links.set(url, { url, title: "" });
  }
  return [...videos.values(), ...links.values()].slice(0, 3);
}
