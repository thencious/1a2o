import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import prisma from "@/utils/prisma";
import { automationRuleScope } from "@/utils/rule/scope";
import { createSystemRule, setColdEmailSetting } from "@/utils/rule/rule";

describe.skipIf(!process.env.RUN_DB_TESTS)(
  "mailbox cold email settings",
  { timeout: 30_000 },
  () => {
    const email = "cold-email-settings-test@example.com";
    let emailAccountId: string;
    let ruleId: string;
    let updatedAt: Date;

    beforeEach(async () => {
      await prisma.user.deleteMany({ where: { email } });
      const user = await prisma.user.create({ data: { email } });
      const account = await prisma.account.create({
        data: {
          userId: user.id,
          type: "oauth",
          provider: "google",
          providerAccountId: email,
        },
      });
      const mailbox = await prisma.emailAccount.create({
        data: {
          email,
          userId: user.id,
          accountId: account.id,
        },
      });
      emailAccountId = mailbox.id;
      const rule = await prisma.rule.create({
        data: {
          emailAccountId,
          name: "Outreach",
          instructions: "My criteria",
          systemType: "COLD_EMAIL",
          actions: {
            createMany: {
              data: [
                { type: "LABEL", labelId: "kept-label", label: "Outreach" },
              ],
            },
          },
        },
      });
      ruleId = rule.id;
      updatedAt = rule.updatedAt;
    });
    afterEach(async () => {
      await prisma.user.deleteMany({ where: { email } });
    });

    test("excludes mailbox screening from bulk rule edits but includes personal and ordinary system rules", async () => {
      await prisma.rule.createMany({
        data: [
          { emailAccountId, name: "Personal", enabled: true },
          {
            emailAccountId,
            name: "Newsletter",
            systemType: "NEWSLETTER",
            enabled: true,
          },
        ],
      });
      const changed = await prisma.rule.updateMany({
        where: { emailAccountId, ...automationRuleScope },
        data: { enabled: false },
      });
      expect(changed.count).toBe(2);
      expect(
        (await prisma.rule.findUniqueOrThrow({ where: { id: ruleId } }))
          .enabled,
      ).toBe(true);
    });
    test("starting screening cannot overwrite a personal rule of the same name", async () => {
      await prisma.rule.delete({ where: { id: ruleId } });
      const data = { name: "Cold Email", emailAccountId, enabled: true };
      const personal = await prisma.rule.create({ data });
      await expect(
        createSystemRule({
          ...data,
          systemType: "COLD_EMAIL",
          runOnThreads: false,
          instructions: "Outreach",
          actions: [{ type: "LABEL", label: "Cold Email" }],
        }),
      ).rejects.toMatchObject({ code: "P2002" });
      expect(
        await prisma.rule.findUnique({ where: { id: personal.id } }),
      ).toEqual(personal);
    });
    test("keeps label identity, history and preferences through archive and pause", async () => {
      const label = await prisma.action.findFirstOrThrow({ where: { ruleId } });
      const cold = {
        emailAccountId,
        ruleId,
        updatedAt,
        setting: "archive" as const,
        enabled: true,
      };
      const enabled = await setColdEmailSetting(cold);
      expect(enabled.actions).toEqual(
        expect.arrayContaining([
          label,
          expect.objectContaining({ type: "ARCHIVE", ruleId, emailAccountId }),
        ]),
      );
      const paused = await setColdEmailSetting({
        ...cold,
        setting: "label",
        updatedAt: enabled.updatedAt,
        enabled: false,
      });
      expect(paused.enabled).toBe(false);
      expect(paused.actions).toHaveLength(2);
      const on = await setColdEmailSetting({
        ...cold,
        setting: "label",
        updatedAt: paused.updatedAt,
      });
      const restored = await setColdEmailSetting({
        ...cold,
        updatedAt: on.updatedAt,
        enabled: false,
      });
      expect(restored).toMatchObject({
        enabled: true,
        instructions: "My criteria",
        name: "Outreach",
        actions: [label],
      });
      await vi.waitFor(async () =>
        expect(await prisma.ruleHistory.count({ where: { ruleId } })).toBe(4),
      );
    });

    test("rejects stale updates, wrong mailboxes, and custom action chains", async () => {
      const cold = {
        emailAccountId,
        ruleId,
        updatedAt,
        setting: "archive" as const,
        enabled: true,
      };
      await expect(
        setColdEmailSetting({ ...cold, emailAccountId: "different" }),
      ).rejects.toMatchObject({ code: "P2025" });
      await expect(
        setColdEmailSetting({ ...cold, updatedAt: new Date(0) }),
      ).rejects.toMatchObject({ code: "P2025" });
      await prisma.action.create({
        data: { emailAccountId, ruleId, type: "MARK_READ" },
      });
      await expect(setColdEmailSetting(cold)).rejects.toMatchObject({
        code: "P2025",
      });
      expect(
        await prisma.action.count({ where: { ruleId, type: "ARCHIVE" } }),
      ).toBe(0);
    });

    test("concurrent requests add a single archive action", async () => {
      const cold = {
        emailAccountId,
        ruleId,
        updatedAt,
        setting: "archive" as const,
        enabled: true,
      };
      const results = await Promise.allSettled([
        setColdEmailSetting(cold),
        setColdEmailSetting(cold),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(
        await prisma.action.count({ where: { ruleId, type: "ARCHIVE" } }),
      ).toBe(1);
      await vi.waitFor(async () =>
        expect(await prisma.ruleHistory.count({ where: { ruleId } })).toBe(1),
      );
    });
  },
);
