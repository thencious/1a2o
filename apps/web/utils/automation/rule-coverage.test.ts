import { describe, expect, it } from "vitest";
import {
  actionKinds,
  triggerKeys,
  newAction,
  saveWorkflows,
  triggerDomain,
  type ActionKind,
  type Trigger,
  type Workflow,
} from "./workspace";
import {
  isMailOperation,
  needsApproval,
  needsConversation,
  needsEmail,
  taskPolicyKey,
} from "./action-catalog";
import { hotkeyTrigger, manualTrigger, textTrigger } from "./activation";
import { eventWindow } from "./delivery-window";
import { eligibleEvents, planEvents } from "./events";
import { previewRules } from "./preview";
import { manualSteps } from "./manual";
import { sampleCases } from "./sample";

// Complete the normal editor defaults with concrete destinations. There is no
// per-tab action allowlist. New triggers and actions enter this test by default.
function configuredAction(kind: ActionKind) {
  const action = newAction(kind);
  if (needsApproval(kind)) action.approved = true;
  if (needsConversation(kind)) action.target = "chat";
  if (kind === "calendars.label") action.target = "calendar:event";
  if (kind.endsWith(".label")) action.label = "Work";
  if (kind === "mail.draft" || isMailOperation(kind)) action.target = "mailbox";
  if (isMailOperation(kind) && needsEmail(kind)) action.messageId = "email";
  if (kind === "mail.chatDraft" || kind === "mail.chatNotify")
    action.channel = "channel";
  if (kind === "mail.move") action.folder = "folder";
  if (kind === "mail.webhook") action.url = "https://example.org/hook";
  if (["mail.draft", "mail.send", "mail.forward"].includes(kind))
    action.recipient = "person@example.org";
  if (kind === "notes.append") action.target = "note";
  if (kind === "agents.send" || kind === "agents.draft") {
    action.target = "agent";
    action.text = "Review {title}";
  }
  if (taskPolicyKey(kind) || kind === "tasks.calendar") action.target = "task";
  if (kind === "tasks.instruction") action.text = "Allow for travel time.";
  if (action.timer) action.timer.name = "Follow up";
  if (kind === "general.operation")
    action.operation = {
      name: "contacts.search",
      input: '{"query":"example"}',
    };
  return action;
}

function configuredRule(trigger: Trigger, kind: ActionKind): Workflow {
  const rule: Workflow = {
    id: "subject",
    enabled: true,
    name: "Review",
    trigger,
    filters: [],
    actions: [configuredAction(kind)],
  };
  if (trigger === "mail.inbox") rule.mailboxId = "mailbox";
  if (trigger.endsWith(".timer")) rule.timerId = "alarm";
  if (textTrigger(trigger)) rule.command = "/reviewitem";
  if (hotkeyTrigger(trigger)) rule.command = "Ctrl+Alt+K";
  return rule;
}

describe("cross-tab Trigger → Prompt → Action contract", () => {
  it.each([
    "messages.command",
    "messages.hotkey",
    "messages.received",
  ] as const)("resolves a named and current chat once per group for %s", async (trigger) => {
    const rule = configuredRule(trigger, "messages.label");
    rule.actions = [
      { kind: "messages.label", label: "New", exclusiveGroup: "State" },
      {
        kind: "messages.label",
        label: "Done",
        exclusiveGroup: "State",
        target: "work",
      },
      { kind: "general.show", text: "Linked", requirePrevious: true },
      { kind: "general.show", text: "Independent" },
    ];
    const config = saveWorkflows.parse({
      domain: "messages",
      enabled: true,
      revision: "sample",
      rules: [rule],
    });
    for (const chatId of ["work", "other"]) {
      const event = {
        chatId,
        title: "Meeting",
        text: rule.command ?? "Hello",
        sourceText: "Hello",
      };
      const preview = await previewRules(
        "fixture",
        { ...config, since: { subject: 0 } },
        trigger,
        event,
        true,
      );
      expect(preview.previews.map((p) => p.index)).toEqual(
        chatId === "work" ? [0, 3] : [0, 1, 2, 3],
      );
    }
  });

  it.each(
    triggerKeys.filter((trigger) => trigger.endsWith(".timer")),
  )("enforces the same late delivery setting on every %s action in either position", async (trigger) => {
    const domain = triggerDomain(trigger);
    const now = Date.now();
    const item = {
      id: "timer-event",
      title: "Meeting",
      text: "Agenda",
      timerId: "alarm",
      alarmId: "armed",
      time: now - eventWindow,
    };
    for (const kind of actionKinds) {
      const rule = configuredRule(trigger, kind);
      const actions = [
        configuredAction("general.show"),
        { ...rule.actions[0], runLate: true },
      ];
      for (const reversed of [false, true]) {
        const result = saveWorkflows.safeParse({
          domain,
          revision: "test",
          enabled: true,
          rules: [
            { ...rule, actions: reversed ? actions.toReversed() : actions },
          ],
        });
        if (domain === "agents" && kind === "agents.send") {
          expect(result.success).toBe(false);
          if (!result.success)
            expect(result.error.issues.map((i) => i.message)).toEqual([
              expect.stringContaining("cannot start another agent turn"),
            ]);
          continue;
        }
        if (!result.success) throw result.error;
        const config = { ...result.data, since: { subject: 0 } };
        const plan = (at: number) =>
          planEvents("fixture", config, [{ trigger, item }], at, true);
        expect(
          (await plan(now)).map((s) => s.pipeline?.index),
          kind,
        ).toEqual([0, 1]);
        const late = await plan(now + 1);
        expect(
          late.map((s) => [
            s.action.kind,
            s.pipeline?.index,
            s.pipeline?.first,
            s.pipeline?.last,
          ]),
          kind,
        ).toEqual([[kind, reversed ? 0 : 1, true, true]]);
        if (!reversed)
          expect(Object.hasOwn(late[0].pipeline!.values, 0), kind).toBe(true);
      }
    }
  });

  it("ignores expired claims and skips transitive dependencies without renumbering independent actions", async () => {
    const now = Date.now();
    const item = {
      id: "timer-event",
      title: "Meeting",
      text: "Agenda",
      timerId: "alarm",
      alarmId: "armed",
      time: now - eventWindow - 1,
    };
    const trigger = "messages.timer";
    const earlier: Workflow = {
      ...configuredRule(trigger, "messages.label"),
      actions: [
        {
          kind: "messages.label",
          label: "Expired",
          target: "chat",
          exclusiveGroup: "All",
        },
        {
          kind: "notes.create",
          title: "Blocked",
          text: "{text}",
          runLate: true,
          requirePrevious: true,
        },
        {
          kind: "notes.create",
          title: "Blocked too",
          text: "{steps.2}",
          runLate: true,
        },
        {
          kind: "notes.create",
          title: "Independent",
          text: "{text}",
          runLate: true,
        },
      ],
    };
    const later: Workflow = {
      ...earlier,
      id: "next",
      actions: [
        {
          kind: "messages.label",
          target: "chat",
          label: "Current",
          exclusiveGroup: "All",
          runLate: true,
        },
      ],
    };
    const saved = saveWorkflows.parse({
      domain: "messages",
      revision: "trial",
      enabled: true,
      rules: [earlier, later],
    });
    const config = { ...saved, since: { subject: 0, next: 0 } };
    const plan = await planEvents(
      "fixture",
      config,
      [{ trigger, item }],
      now,
      true,
    );
    expect(plan.map((s) => [s.ruleId, s.pipeline?.index])).toEqual([
      ["subject", 3],
      ["next", 0],
    ]);
    expect(
      await planEvents(
        "fixture",
        config,
        [{ trigger, item: { ...item, alarmId: undefined } }],
        now,
        true,
      ),
    ).toHaveLength(0);
  });

  it.each(
    triggerKeys,
  )("validates, previews and plans each destination for %s", async (trigger) => {
    const domain = triggerDomain(trigger);
    const now = Date.now();
    for (const kind of actionKinds) {
      const rule = configuredRule(trigger, kind);
      const result = saveWorkflows.safeParse({
        domain,
        revision: "trial",
        enabled: true,
        rules: [rule],
      });
      // Count only genuine recursion protection as a valid rejection.
      const loop =
        trigger === "tasks.analysis" && kind === "tasks.analyze"
          ? "analysis cannot request itself"
          : domain === "agents" &&
              !manualTrigger(trigger) &&
              kind === "agents.send"
            ? "cannot start another agent turn"
            : undefined;
      if (loop) {
        expect(result.success, kind).toBe(false);
        if (!result.success)
          expect(result.error.issues.map((i) => i.message)).toEqual([
            expect.stringContaining(loop),
          ]);
        continue;
      }
      if (!result.success)
        throw new Error(`${trigger} → ${kind} ${result.error.message}`);
      const config = {
        ...saveWorkflows.parse(JSON.parse(JSON.stringify(result.data))),
        since: { subject: now - 1000 },
      };
      const event = {
        id: "event",
        title: "Review",
        text:
          rule.command ??
          (trigger === "all.slash"
            ? "/review the meeting agenda"
            : trigger === "notes.checklist"
              ? "- [ ] Review the meeting agenda"
              : "Review the meeting agenda"),
        mailboxId: "mailbox",
        timerId: "alarm",
        time: now,
        start: new Date(now + 3_600_000).toISOString(),
      };
      const steps = manualTrigger(trigger)
        ? sampleCases(trigger, event, config.rules).flatMap(
            ({ binding, item }) => (binding ? manualSteps(binding, item) : []),
          )
        : eligibleEvents(config, [{ trigger, item: event }], now);
      const preview = await previewRules(
        "fixture",
        config,
        trigger,
        event,
        false,
      );
      expect(preview.ruleIds, kind).toEqual(steps.map((s) => s.ruleId));
      expect(steps, kind).toMatchObject([
        {
          source: domain,
          ruleId: rule.id,
          action: { kind },
          pipeline: { index: 0, last: true },
        },
      ]);
    }
  });
});
