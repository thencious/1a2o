import { describe, expect, it } from "vitest";
import { phoneUpdate } from "./update";

const old = "wv 1a2o-Android/1.2.2 1a2o-PhoneAgents/1";
const current = "wv 1a2o-Android/1.2.3 1a2o-PhoneAgents/1 1a2o-Updates/12";
const android = { code: 12, version: "1.2.3", sha256: "a".repeat(64) };
const versions = { web: "abc", android };
describe("phone update selection", () => {
  it("only offers the first manual download to an older Android shell", () => {
    expect(phoneUpdate(old, "abc", versions)).toEqual({
      type: "download",
      id: android.sha256,
      url: `/api/mobile/update?download=${android.sha256}`,
    });
    expect(
      phoneUpdate(old.replace("1.2.2", "1.2.10"), "abc", versions),
    ).toBeNull();
    expect(phoneUpdate("Chrome", "previous", versions)).toBeNull();
  });
  it("does not prompt on the same release or for a downgrade", () => {
    expect(phoneUpdate(current, "abc", versions)).toBeNull();
    expect(
      phoneUpdate(current, "abc", {
        web: "abc",
        android: { ...android, code: 11 },
      }),
    ).toBeNull();
    expect(
      phoneUpdate(current, "abc", {
        web: "abc",
        android: { ...android, code: 13, sha256: "other/path" },
      }),
    ).toBeNull();
  });
  it("makes a single offer, preferring a signed shell update when both change", () => {
    expect(phoneUpdate(current, "old", versions)?.type).toBe("reload");
    expect(
      phoneUpdate(current, "old", {
        web: "abc",
        android: { ...android, code: 13 },
      }),
    ).toEqual({
      type: "install",
      id: android.sha256,
      url: `onea2o://update/${android.sha256}`,
    });
  });
});
