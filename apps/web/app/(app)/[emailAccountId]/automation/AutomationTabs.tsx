"use client";

import { useCallback, useEffect, useState } from "react";
import { useQueryState } from "nuqs";
import { TabSelect } from "@/components/TabSelect";
import { History } from "@/app/(app)/[emailAccountId]/assistant/History";
import { Process } from "@/app/(app)/[emailAccountId]/assistant/Process";
import { SettingsTab } from "@/app/(app)/[emailAccountId]/assistant/settings/SettingsTab";
import { useInfiniteMessages } from "@/hooks/useMessages";
import { LocalRulesPanel } from "./LocalRulesPanel";
import { WorkflowPanel } from "./WorkflowPanel";
import {
  domainSchema,
  domains,
  domainNames,
  type Domain,
} from "@/utils/automation/workspace";

const automationTabs = ["rules", "test", "history", "settings"] as const;
export type AutomationTab = (typeof automationTabs)[number];

const defaultTab: AutomationTab = "rules";

const tabOptions = [
  {
    id: "rules",
    label: "Rules",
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
  mailHeader,
}: {
  mailHeader?: React.ReactNode;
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
  const selectedTab = isAutomationTab(tab) ? tab : defaultTab;
  const [historyFilter, setHistoryFilter] = useState<{
    domain: Domain;
    rule: string;
  }>();
  const changeTab = (value: AutomationTab) => {
    setHistoryFilter(undefined);
    setTab(value === defaultTab ? null : value);
  };
  return (
    <>
      {selectedDomain === "mail" ? (
        mailHeader
      ) : (
        <h1 className="mb-4 text-xl font-semibold tracking-tight">Rules</h1>
      )}
      <div
        role="group"
        className="overflow-x-auto border-b border-border"
        aria-label="Rule domains"
      >
        <TabSelect<Domain>
          className="w-max min-w-full whitespace-nowrap"
          options={domains.map((id) => ({ id, label: domainNames[id] }))}
          selected={selectedDomain}
          onSelect={(value: Domain) =>
            setDomain(value === "mail" ? null : value)
          }
        />
      </div>
      {selectedDomain === "mail" ? (
        <MailAutomationTabs />
      ) : (
        <>
          <AutomationTabNav selected={selectedTab} onSelect={changeTab} />
          <div className="mt-4 mb-10 space-y-7" key={selectedDomain}>
            {selectedTab !== "rules" &&
              (selectedDomain === "messages" ||
                selectedDomain === "calendars") && (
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
              onHistory={(rule) => {
                setHistoryFilter({
                  domain: selectedDomain,
                  rule: `rule:${rule}`,
                });
                setTab("history");
              }}
            />
          </div>
        </>
      )}
    </>
  );
}

function MailAutomationTabs() {
  const [tab, setTab] = useQueryState("tab", {
    defaultValue: defaultTab,
    history: "push",
  });
  const selectedTab = isAutomationTab(tab) ? tab : defaultTab;
  usePrefetchTestTabMessages(selectedTab);

  const onSelect = useCallback(
    (value: AutomationTab) => {
      setTab(value === defaultTab ? null : value);
    },
    [setTab],
  );

  return (
    <>
      <AutomationTabNav selected={selectedTab} onSelect={onSelect} />

      <div className="mt-2 mb-10 space-y-7">
        {selectedTab === "settings" && <SettingsTab />}
        {selectedTab === "test" && <Process />}
        {selectedTab === "history" && <History />}
        <WorkflowPanel domain="mail" tab={selectedTab} />
      </div>
    </>
  );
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
      <TabSelect options={tabOptions} selected={selected} onSelect={onSelect} />
    </div>
  );
}
