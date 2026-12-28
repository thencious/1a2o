"use client";

import { useEffect, useState } from "react";
import { useQueryState } from "nuqs";
import { PhoneSectionSelect, TabSelect } from "@/components/TabSelect";
import { History } from "@/app/(app)/[emailAccountId]/assistant/History";
import { Process } from "@/app/(app)/[emailAccountId]/assistant/Process";
import { SettingsTab } from "@/app/(app)/[emailAccountId]/assistant/settings/SettingsTab";
import { useInfiniteMessages } from "@/hooks/useMessages";
import { LocalRulesPanel } from "./LocalRulesPanel";
import { WorkflowPanel } from "./WorkflowPanel";
import type { RuleEditorState } from "./useRuleBook";
import {
  triggerDomain,
  domainSchema,
  automationDomains,
  domainNames,
  type Domain,
} from "@/utils/automation/workspace";

const automationTabs = ["rules", "test", "history", "settings"] as const;
export type AutomationTab = (typeof automationTabs)[number];

const defaultTab: AutomationTab = "rules";

const tabOptions = [
  {
    id: "rules",
    label: "Automation",
  },
  {
    id: "test",
    label: "Test",
  },
  {
    id: "history",
    label: "History",
  },
  {
    id: "settings",
    label: "Settings",
  },
] satisfies { id: AutomationTab; label: string }[];

export function AutomationTabs({
  mailActions,
  mailNotices,
}: {
  mailActions: React.ReactNode;
  mailNotices: React.ReactNode;
}) {
  const [domain, setDomain] = useQueryState("domain", {
    defaultValue: "mail",
    history: "push",
  });
  const [tab, setTab] = useQueryState("tab", {
    defaultValue: defaultTab,
    history: "push",
  });
  const selectedDomain = domainSchema.safeParse(domain).data ?? "mail";
  const domainOptions = automationDomains.map((id) => ({
    id,
    label: domainNames[id],
  }));
  const [draft, setDraft] = useState<RuleEditorState["draft"]>(null);
  const selectDomain = (
    value: Domain,
    next: RuleEditorState["draft"] = null,
  ) => {
    setDraft(next);
    if (value !== selectedDomain) setDomain(value === "mail" ? null : value);
  };
  const edit = (next: RuleEditorState["draft"]) => {
    selectDomain(
      next ? triggerDomain(next.rule.trigger) : selectedDomain,
      next,
    );
  };
  const selectedTab = isAutomationTab(tab) ? tab : defaultTab;
  const [historyFilter, setHistoryFilter] = useState<{
    domain: Domain;
    rule: string;
  }>();
  const changeTab = (value: AutomationTab) => {
    setDraft(null);
    setHistoryFilter(undefined);
    setTab(value === defaultTab ? null : value);
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 sm:mb-2 sm:min-h-9 sm:items-start sm:py-0">
        <h1 className="ui-title">Automation</h1>
        <PhoneSectionSelect
          label="Automation domain"
          selected={selectedDomain}
          onSelect={selectDomain}
          options={domainOptions}
        />
        {selectedDomain === "mail" && (
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:flex-1">
            {mailActions}
          </div>
        )}
      </div>
      {selectedDomain === "mail" && mailNotices}
      <div
        role="group"
        className="hidden overflow-x-auto border-b border-border sm:block"
        aria-label="Automation domains"
      >
        <TabSelect<Domain>
          className="w-max min-w-full whitespace-nowrap"
          options={domainOptions}
          selected={selectedDomain}
          onSelect={selectDomain}
        />
      </div>
      <AutomationTabNav selected={selectedTab} onSelect={changeTab} />
      <div className="mt-4 mb-10 space-y-7" key={selectedDomain}>
        {selectedDomain === "mail" && <MailTools tab={selectedTab} />}
        {selectedTab === "history" &&
          (selectedDomain === "messages" || selectedDomain === "calendars") && (
            <LocalRulesPanel
              domain={selectedDomain}
              tab={selectedTab}
              historyFilter={
                historyFilter?.domain === selectedDomain
                  ? historyFilter.rule
                  : undefined
              }
            />
          )}
        <WorkflowPanel
          domain={selectedDomain}
          tab={selectedTab}
          editor={{
            draft:
              draft && triggerDomain(draft.rule.trigger) === selectedDomain
                ? draft
                : null,
            edit,
          }}
          onHistory={
            selectedDomain === "mail"
              ? undefined
              : (rule) => {
                  setHistoryFilter({
                    domain: selectedDomain,
                    rule: `rule:${rule}`,
                  });
                  setTab("history");
                }
          }
        />
      </div>
    </>
  );
}

function MailTools({ tab }: { tab: AutomationTab }) {
  usePrefetchTestTabMessages(tab);
  if (tab === "settings") return <SettingsTab />;
  if (tab === "test") return <Process />;
  if (tab === "history") return <History />;
  return null;
}

function usePrefetchTestTabMessages(selectedTab: AutomationTab) {
  const [shouldPrefetch, setShouldPrefetch] = useState(false);
  useInfiniteMessages({ enabled: shouldPrefetch });

  useEffect(() => {
    if (shouldPrefetch || selectedTab === "test") return;

    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(() => setShouldPrefetch(true), {
        timeout: 1500,
      });
      return () => window.cancelIdleCallback(idleId);
    }

    const timeoutId = window.setTimeout(() => setShouldPrefetch(true), 500);
    return () => window.clearTimeout(timeoutId);
  }, [selectedTab, shouldPrefetch]);
}

function isAutomationTab(value: string): value is AutomationTab {
  return automationTabs.includes(value as AutomationTab);
}

function AutomationTabNav({
  selected,
  onSelect,
}: {
  selected: AutomationTab;
  onSelect: (tab: AutomationTab) => void;
}) {
  return (
    <div className="overflow-x-auto border-b border-border pt-2">
      <TabSelect
        className="max-sm:justify-between max-sm:[&_button]:px-2"
        options={tabOptions}
        selected={selected}
        onSelect={onSelect}
      />
    </div>
  );
}
