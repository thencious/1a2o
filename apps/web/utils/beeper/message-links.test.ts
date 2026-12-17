import { describe, expect, it } from "vitest";
import { messagePreviewLinks, webLinkUrl } from "./message-links";
import { messageVideoEmbed } from "./video-embed";

describe("inline message videos", () => {
  it("keeps a shared YouTube timestamp and merges an equivalent bridge card", () => {
    const url = "https://youtu.be/M7lc1UVf-VE?t=1m30s";
    const cards = messagePreviewLinks(url, [
      { url: "https://www.youtube.com/watch?v=M7lc1UVf-VE", title: "Demo" },
      { url: "https://example.com/story", title: "Story" },
    ]);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual({ url, title: "Demo" });
    expect(messageVideoEmbed(cards[0].url)?.src).toBe(
      "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?start=90",
    );
  });
  it("includes a video missed by the bridge and retains the original web card", () => {
    const native = { url: "https://example.com/story", title: "Story" };
    expect(
      messagePreviewLinks("Also https://vimeo.com/123456/abcdef1234", [native]),
    ).toEqual([
      { url: "https://vimeo.com/123456/abcdef1234", title: "" },
      native,
    ]);
    expect(messageVideoEmbed("https://vimeo.com/123456/abcdef1234")?.src).toBe(
      "https://player.vimeo.com/video/123456?h=abcdef1234&dnt=1",
    );
  });
  it.each([
    "shorts",
    "live",
    "embed",
  ])("recognizes YouTube %s links", (path) => {
    expect(
      messageVideoEmbed("https://www.youtube.com/" + path + "/M7lc1UVf-VE")
        ?.provider,
    ).toBe("YouTube");
  });
  it("uses the official Loom player", () => {
    const id = "1234567890abcdef1234567890abcdef";
    expect(messageVideoEmbed("https://www.loom.com/share/" + id)?.src).toBe(
      "https://www.loom.com/embed/" + id,
    );
  });
  it.each([
    "https://youtube.com.example.org/watch?v=M7lc1UVf-VE",
    "https://www.youtube.com/@channel",
    "https://user@vimeo.com/12345",
    "https://www.loom.com/pricing",
  ])("leaves ordinary links alone", (url) => {
    expect(messageVideoEmbed(url)).toBeNull();
  });
});

describe("message link detection", () => {
  it("uses standard URL detection with punctuation and bare domains", () => {
    expect(
      messagePreviewLinks(
        "See https://example.com/path?q=1, and www.example.org. Email alex@example.net.",
      ).map((link) => link.url),
    ).toEqual(["https://example.com/path?q=1", "http://www.example.org/"]);
  });
  it("uses native previews instead of duplicating them for tracking links", () => {
    const native = {
      url: "https://example.com",
      title: "Native title",
      description: "Native summary",
    };
    expect(
      messagePreviewLinks(
        "https://example.com https://a.example.org https://b.example.org https://c.example.org",
        [native],
      ),
    ).toEqual([{ ...native, url: "https://example.com/" }]);
  });
  it("deduplicates detected URLs and limits fallback cards", () => {
    expect(
      messagePreviewLinks(
        "https://example.com https://example.com https://a.example.org https://b.example.org https://c.example.org",
      ).map((link) => link.url),
    ).toEqual([
      "https://example.com/",
      "https://a.example.org/",
      "https://b.example.org/",
    ]);
  });
  it("excludes unsafe schemes, credentials, and non-website links from cards", () => {
    expect(webLinkUrl("javascript:alert(1)")).toBeNull();
    expect(webLinkUrl("https://user:secret@example.org")).toBeNull();
    expect(messagePreviewLinks("alex@example.com report.final")).toEqual([]);
  });
});
