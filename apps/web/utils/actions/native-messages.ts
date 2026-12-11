"use server";
import { z } from "zod";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { actionClientUser } from "./safe-action";
import { assertBeeperOwner, beeperConnection } from "@/utils/beeper/connection";
import {
  writePrivate,
  nativeDir,
  nativePreferences,
  networks,
  provision,
  readOptional,
  saveNativePreferences,
  startHelper,
} from "@/utils/native-messages/host";
import { localAccounts } from "@/utils/native-messages/client";
import {
  nativeLoginState,
  type NativeLogin,
} from "@/utils/native-messages/account-state";
import { SafeError } from "@/utils/error";

const key = z.string().regex(/^[a-z0-9]{1,32}$/);
const id = z.string().min(1).max(256);
const input = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({
    op: z.literal("telegramApp"),
    apiId: z.number().int().positive().max(2147483647),
    apiHash: z.string().regex(/^[a-f0-9]{32}$/i),
  }),
  z.object({ op: z.literal("prepare"), key }),
  z.object({ op: z.literal("check"), key }),
  z.object({ op: z.literal("helper"), key, flow: id }),
  z.object({ op: z.literal("start"), key, flow: id }),
  z.object({ op: z.literal("unlink"), key, login: id }),
  z.object({ op: z.literal("cancel"), key, login: id }),
  z.object({
    op: z.literal("advance"),
    key,
    login: id,
    step: id,
    txn: z.string().max(256).optional(),
    type: z.enum(["display_and_wait", "user_input"]),
    fields: z.record(z.string().max(128), z.string().max(4096)).optional(),
  }),
  z.object({
    op: z.literal("select"),
    backend: z.enum(["native", "desktop", "mixed", "linked"]),
  }),
]);
export const nativeMessagingAction = actionClientUser
  .metadata({ name: "manageNativeMessaging" })
  .inputSchema(input)
  .action(async ({ ctx: { userId }, parsedInput: p }) => {
    assertBeeperOwner(userId);
    const catalog = await networks();
    if (p.op === "list") {
      const prefs = await nativePreferences();
      const hasPreferences = prefs?.owner === userId;
      return {
        catalog: Object.entries(catalog).map(([key, n]) => ({
          key,
          name: n.name,
          reason: n.reason,
        })),
        backend: hasPreferences ? prefs.backend : ("desktop" as const),
        direct: hasPreferences && (await localAccounts()).length > 0,
        legacy: Boolean(await beeperConnection(userId)),
      };
    }
    if (p.op === "select") {
      const hasLegacy = Boolean(await beeperConnection(userId));
      const prefs = await nativePreferences();
      const backend =
        p.backend === "linked"
          ? hasLegacy && prefs?.backend !== "native"
            ? "mixed"
            : "native"
          : p.backend;
      if (backend !== "desktop" && !(await localAccounts()).length)
        throw new SafeError(
          "Link a messaging account before switching inboxes.",
        );
      if (backend !== "native" && !hasLegacy)
        throw new SafeError("Connect with Beeper first.");
      await saveNativePreferences({
        owner: userId,
        backend,
        groups: prefs?.owner === userId ? prefs.groups : [],
      });
      return { backend };
    }
    if (p.op === "telegramApp") {
      if (
        process.platform === "win32" &&
        !existsSync(resolve(nativeDir(), ".private"))
      )
        throw new SafeError(
          "Local account storage is being prepared. Try again in a moment.",
        );
      await writePrivate("telegram-app.json", {
        api_id: p.apiId,
        api_hash: p.apiHash,
      });
      startHelper("install", "telegram");
      return { waiting: true };
    }
    const network = catalog[p.key];
    if (!network?.port)
      throw new SafeError(network?.reason ?? "Unknown network.");
    if (p.key === "telegram" && !(await readOptional("telegram-app.json"))) {
      if (p.op === "prepare") startHelper("install", p.key, "--prepare-only");
      return { needsTelegramApp: true };
    }
    if (p.op === "prepare") {
      startHelper("install", p.key);
      return { waiting: true };
    }
    if (p.op === "check") {
      const status = await readOptional<{ phase: string; detail: string }>(
        p.key + "/install.json",
      );
      if (status?.phase === "failed") throw new SafeError(status.detail);
      try {
        const who = await provision(p.key, "whoami");
        const flows = who.login_flows as { id: string; name: string }[];
        const accounts = (who.logins ?? []).map((a: NativeLogin) => ({
          id: a.id,
          name: a.name,
          state: nativeLoginState(a),
        }));
        return {
          flows: flows.filter((f) => !f.id.toLowerCase().includes("debug")),
          accounts,
          signin: (
            await readOptional<{ phase: string }>(p.key + "/signin-state.json")
          )?.phase,
        };
      } catch {
        const health = await readOptional<{ failed: boolean; detail: string }>(
          p.key + "/health.json",
        );
        if (health?.failed) throw new SafeError(health.detail);
        if (existsSync(resolve(nativeDir(), p.key, "enabled")))
          startHelper("runtime");
        return {
          waiting: true,
          detail: status?.detail ?? "Preparing local messaging",
        };
      }
    }
    if (p.op === "unlink") {
      const who = await provision(p.key, "whoami");
      if (
        p.login === "all" ||
        !who.logins?.some((l: { id: string }) => l.id === p.login)
      )
        throw new SafeError("Choose a linked account.");
      await provision(p.key, "logout/" + encodeURIComponent(p.login), {});
      if (who.logins.length === 1)
        await writePrivate(`${p.key}/linked.json`, false);
      return { unlinked: true };
    }
    if (p.op === "cancel") {
      await provision(p.key, "login/cancel/" + encodeURIComponent(p.login), {});
      return { canceled: true };
    }
    if (p.op === "helper") {
      const who = await provision(p.key, "whoami");
      if (!who.login_flows?.some((f: { id: string }) => f.id === p.flow))
        throw new SafeError("Select a sign-in method offered by this network.");
      await writePrivate(p.key + "/signin-state.json", { phase: "opening" });
      startHelper("signin", p.key, p.flow);
      return { waiting: true };
    }
    const reply =
      p.op === "start"
        ? await provision(
            p.key,
            "login/start/" + encodeURIComponent(p.flow),
            {},
          )
        : await provision(
            p.key,
            [
              "login/step",
              encodeURIComponent(p.login),
              encodeURIComponent(p.step),
              p.type,
            ].join("/") + (p.txn ? "?txn_id=" + encodeURIComponent(p.txn) : ""),
            p.fields ?? {},
          );
    // Only user-facing login data crosses the app boundary. Native browser login is handled by the upstream sign-in component.
    return {
      step: {
        login: String(reply.login_id ?? (p.op === "advance" ? p.login : "")),
        id: String(reply.step_id ?? ""),
        type: String(reply.type),
        txn: String(reply.txn_id ?? ""),
        instructions:
          typeof reply.instructions === "string" ? reply.instructions : "",
        display: reply.display_and_wait as
          | { type: string; data?: string }
          | undefined,
        fields: reply.user_input?.fields as
          | {
              id: string;
              type: string;
              name: string;
              optional?: boolean;
              default_value?: string;
              options?: (string | { id: string; name: string })[];
            }[]
          | undefined,
      },
    };
  });
