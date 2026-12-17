"use client";

import { useState, type ChangeEvent } from "react";
import useSWR from "swr";
import { PlayIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AutosizeTextarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/Input";
import { LoadingContent } from "@/components/LoadingContent";
import { MutedText, SectionHeader } from "@/components/Typography";
import { SettingCard } from "@/components/SettingCard";
import { ActionBadges } from "@/app/(app)/[emailAccountId]/assistant/ActionBadges";
import { ActionType } from "@/generated/prisma/enums";
import {
  saveLocalAutomationAction,
  testLocalAutomationAction,
} from "@/utils/actions/local-automation";
import { getActionErrorMessage } from "@/utils/error";
import type {
  LocalRule,
  RuleDomain,
  RuleHistory,
} from "@/utils/automation/local-rules";
import { actionSummary } from "@/utils/automation/rule-editor";
import type { AutomationTab } from "./AutomationTabs";

type Settings = {
  revision: string;
  enabled: boolean;
  rules: LocalRule[];
  history: RuleHistory[];
  lastError?: string;
};
export async function fetchClassification(url: string): Promise<Settings> {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Could not load rules.");
  return data;
}

export function LocalRulesPanel({
  domain,
  tab,
  historyFilter,
}: {
  domain: RuleDomain;
  tab: AutomationTab;
  historyFilter?: string;
}) {
  const { data, error, mutate } = useSWR(
    `/api/user/automation?domain=${domain}`,
    fetchClassification,
    { refreshInterval: tab === "history" ? 5000 : 0 },
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [text, setText] = useState("");
  const [testResult, setTestResult] = useState<{
    label: string | null;
    ruleName?: string;
    ruleId?: string | null;
  } | null>(null);
  const [historyRule, setHistoryRule] = useState(historyFilter ?? "all");
  const subject = domain === "messages" ? "messages" : "calendar events";
  const provider = domain === "messages" ? "beeper" : "calendar";
  const save = async (rules: LocalRule[], enabled = data?.enabled ?? true) => {
    if (!data) return;
    setBusy(true);
    setFailure("");
    try {
      const result = await saveLocalAutomationAction({
        domain,
        revision: data.revision,
        rules,
        enabled,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not save rules.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <LoadingContent
      loading={!data && !error}
      error={error ? { error: error.message } : undefined}
    >
      {data && (
        <div className="space-y-6">
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          {data.lastError && (
            <p role="status" className="text-sm text-muted-foreground">
              {data.lastError}
            </p>
          )}
          {tab === "test" && (
            <div className="space-y-4">
              <CardDescription>
                Check how your rules perform against {subject}.
              </CardDescription>
              <Card>
                <CardContent className="space-y-4 p-4">
                  <Label
                    name="local-rule-test"
                    label={
                      domain === "messages"
                        ? "Conversation text"
                        : "Event details"
                    }
                  />
                  <AutosizeTextarea
                    id="local-rule-test"
                    minRows={5}
                    value={text}
                    onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                      setText(event.target.value)
                    }
                    placeholder={`Paste ${domain === "messages" ? "a conversation" : "an event"} to test your rules`}
                  />
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      Icon={PlayIcon}
                      loading={busy}
                      disabled={!text.trim()}
                      onClick={async () => {
                        setBusy(true);
                        setFailure("");
                        try {
                          const result = await testLocalAutomationAction({
                            domain,
                            text,
                          });
                          if (!result?.data)
                            throw new Error(
                              getActionErrorMessage(result ?? {}),
                            );
                          setTestResult(result.data);
                        } catch (error) {
                          setFailure(
                            error instanceof Error
                              ? error.message
                              : "Could not test rules.",
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Test rules
                    </Button>
                  </div>
                  {testResult && (
                    <div role="status" className="space-y-2">
                      <MutedText>
                        {testResult.ruleName || "No matching rule"}
                      </MutedText>
                      {data.rules
                        .find((r) => r.id === testResult.ruleId)
                        ?.steps?.map((a, i) => (
                          <span
                            key={i}
                            className="rounded-md bg-muted px-2 py-1 text-xs"
                          >
                            {actionSummary(a)}
                          </span>
                        ))}
                      {testResult.label && (
                        <ActionBadges
                          actions={[
                            {
                              id: "test",
                              type: ActionType.LABEL,
                              label: testResult.label,
                            },
                          ]}
                          provider={provider}
                          labels={[]}
                        />
                      )}
                    </div>
                  )}
                  <MutedText>
                    Uses your selected AI model. No actions run.
                  </MutedText>
                </CardContent>
              </Card>
            </div>
          )}
          {tab === "history" && (
            <div>
              <Select value={historyRule} onValueChange={setHistoryRule}>
                <SelectTrigger
                  className="mb-2 w-[220px]"
                  aria-label="Filter history by rule"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All rules</SelectItem>
                  {[
                    ...new Set([
                      ...data.rules.map((rule) => rule.name),
                      ...data.history.map((item) => item.ruleName),
                    ]),
                  ]
                    .filter(Boolean)
                    .map((name) => (
                      <SelectItem key={name} value={`rule:${name}`}>
                        {name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        {domain === "messages" ? "Conversation" : "Event"}
                      </TableHead>
                      <TableHead>Rule</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.history
                      .filter(
                        (item) =>
                          historyRule === "all" ||
                          `rule:${item.ruleName}` === historyRule,
                      )
                      .map((item, index) => (
                        <TableRow key={`${item.id}:${item.at}:${index}`}>
                          <TableCell className="font-medium">
                            {item.title}
                          </TableCell>
                          <TableCell>{item.ruleName}</TableCell>
                          <TableCell>
                            {item.label ? (
                              <ActionBadges
                                actions={[
                                  {
                                    id: item.id,
                                    type: ActionType.LABEL,
                                    label: item.label,
                                  },
                                ]}
                                provider={provider}
                                labels={[]}
                              />
                            ) : (
                              <MutedText>No label</MutedText>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {new Date(item.at).toLocaleString()}
                          </TableCell>
                        </TableRow>
                      ))}
                    {!data.history.some(
                      (item) =>
                        historyRule === "all" ||
                        `rule:${item.ruleName}` === historyRule,
                    ) && (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="py-12 text-center text-muted-foreground"
                        >
                          No history
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </Card>
            </div>
          )}
          {tab === "settings" && (
            <div className="max-w-4xl space-y-6">
              <SectionHeader>Automation</SectionHeader>
              <SettingCard
                title="Automatically apply rules"
                description={`Apply AI rules to ${subject} across your connected accounts. Rules run from top to bottom; the first matching rule applies.`}
                right={
                  <Switch
                    aria-label="Automatically apply rules"
                    checked={data.enabled}
                    disabled={busy}
                    onCheckedChange={(enabled) => save(data.rules, enabled)}
                  />
                }
              />
            </div>
          )}
        </div>
      )}
    </LoadingContent>
  );
}
