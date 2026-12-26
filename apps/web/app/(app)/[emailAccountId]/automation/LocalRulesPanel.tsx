"use client";

import { useState } from "react";
import useSWR from "swr";
import { Card } from "@/components/ui/card";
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
import { LoadingContent } from "@/components/LoadingContent";
import { MutedText } from "@/components/Typography";
import { StepName } from "@/components/RuleHelp";
import { ActionBadges } from "@/app/(app)/[emailAccountId]/assistant/ActionBadges";
import { ActionType } from "@/generated/prisma/enums";
import type {
  LocalRule,
  RuleDomain,
  RuleHistory,
} from "@/utils/automation/local-rules";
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
  if (!response.ok)
    throw new Error(data.error ?? "Could not load automations.");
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
  const { data, error } = useSWR(
    `/api/user/automation?domain=${domain}`,
    fetchClassification,
    { refreshInterval: tab === "history" ? 5000 : 0 },
  );
  const [historyRule, setHistoryRule] = useState(historyFilter ?? "all");
  const provider = domain === "messages" ? "beeper" : "calendar";
  return (
    <LoadingContent
      loading={!data && !error}
      error={error ? { error: error.message } : undefined}
    >
      {data && (
        <div className="space-y-6">
          {data.lastError && (
            <p role="status" className="text-sm text-muted-foreground">
              {data.lastError}
            </p>
          )}
          {tab === "history" && (
            <div>
              <Select value={historyRule} onValueChange={setHistoryRule}>
                <SelectTrigger
                  className="mb-2 w-[220px]"
                  aria-label="Filter history by automation"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All automations</SelectItem>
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
                      <TableHead>Automation</TableHead>
                      <TableHead>
                        <StepName name="Action" />
                      </TableHead>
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
                                domain={domain}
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
        </div>
      )}
    </LoadingContent>
  );
}
