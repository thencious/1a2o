import { expect, it } from "vitest";
import { agentSurface, pixelAvatar, nextAvatarSeed } from "./AgentAvatar";

it("assigns stable mirrored pixel shapes with two distinct colors to conversations", () => {
  const ids = Array.from({ length: 32 }, (_, i) => `same-timestamp-chat-${i}`);
  const avatars = ids.map((id) => pixelAvatar(id));
  const reversed = ids
    .slice()
    .reverse()
    .map((id) => pixelAvatar(id));
  expect(reversed.reverse()).toEqual(avatars);
  expect(new Set(avatars.map((avatar) => avatar.path)).size).toBeGreaterThan(
    25,
  );
  for (const { background, foreground, path } of avatars) {
    expect(background).not.toBe(foreground);
    const cells = new Set(
      Array.from(
        path.matchAll(/M([1-5]) ([1-5])/g),
        ([, x, y]) => Number(y) * 10 + Number(x),
      ),
    );
    expect(cells.size).toBeGreaterThan(0);
    expect(cells.size).toBeLessThan(25);
    for (const cell of cells)
      expect(cells.has(cell + 6 - 2 * (cell % 10))).toBe(true);
  }
});

it("uses stronger, stable shades for list rows while preserving each portrait", () => {
  const shades = new Map<string, Set<string>>();
  for (let i = 0; i < 512; i++) {
    const id = `avatar-${i}`;
    const panel = pixelAvatar(id);
    const row = pixelAvatar(id, "list");
    expect(row.path).toBe(panel.path);
    expect(row.foreground).toBe(panel.foreground);
    expect(row.background).not.toBe(panel.background);
    const family = shades.get(panel.background) ?? new Set<string>();
    family.add(row.background);
    shades.set(panel.background, family);
  }
  for (const family of shades.values()) expect(family.size).toBeGreaterThan(1);
});

it("keeps every conversation and new chat legible in either terminal theme", () => {
  const avatars = Array.from({ length: 256 }, (_, i) => pixelAvatar(String(i)));
  for (const avatar of [null, ...avatars]) {
    const dark = agentSurface(avatar, false);
    const light = agentSurface(avatar, true);
    // Opaque RGB is required by the terminal renderer. These channel limits
    // cover all hues, including selections that only change the avatar seed.
    for (const color of [dark, light]) expect(color).toMatch(/^#[\da-f]{6}$/i);
    for (const offset of [1, 3, 5]) {
      expect(
        Number.parseInt(light.slice(offset, offset + 2), 16),
      ).toBeGreaterThan(180);
      expect(Number.parseInt(dark.slice(offset, offset + 2), 16)).toBeLessThan(
        80,
      );
    }
    if (avatar) expect(dark).toBe(avatar.background);
  }
});

it("changes both the portrait and palette while leaving the original recoverable", () => {
  const threadId = "saved-agent";
  const original = pixelAvatar(threadId);
  let previous = original;
  for (let i = 0; i < 30; i++) {
    const seed = nextAvatarSeed(previous);
    const picture = pixelAvatar(seed);
    expect(picture.path).not.toBe(previous.path);
    expect(picture.foreground).not.toBe(previous.foreground);
    expect(picture.background).not.toBe(previous.background);
    previous = picture;
  }
  expect(pixelAvatar(threadId)).toEqual(original);
});
