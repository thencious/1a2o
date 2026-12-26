"use client";

import { ActionName, MailActionName } from "@/components/RuleHelp";
import { Badge } from "@/components/Badge";
import { getActionColor } from "@/components/PlanBadge";
import type { ActionType, MessagingProvider } from "@/generated/prisma/client";
import {
  getActionDisplay,
  getActionIcon,
  getVisibleActions,
} from "@/utils/action-display";

export function ActionBadges({
  actions,
  provider,
  labels,
  domain = "mail",
}: {
  domain?: "mail" | "messages" | "calendars";
  actions: {
    id: string;
    type: ActionType;
    label?: string | null;
    labelId?: string | null;
    folderName?: string | null;
    content?: string | null;
    to?: string | null;
    messagingChannel?: { provider: MessagingProvider } | null;
  }[];
  provider: string;
  labels: Array<{ id: string; name: string }>;
}) {
  const visibleActions = getVisibleActions(actions);

  return (
    <div className="flex gap-1 sm:gap-2 flex-wrap min-w-0 justify-start">
      {visibleActions.map((action) => {
        const Icon = getActionIcon(action.type);
        const label = getActionDisplay(action, provider, labels);

        return (
          <Badge
            key={action.id}
            color={getActionColor(action.type)}
            className="w-fit min-w-0 max-w-full whitespace-normal [overflow-wrap:anywhere]"
          >
            <Icon className="size-3 mr-1.5 hidden sm:block" />
            {domain === "mail" ? (
              <MailActionName action={action} label={label} />
            ) : (
              <ActionName action={{ kind: `${domain}.label` }} label={label} />
            )}
          </Badge>
        );
      })}
    </div>
  );
}
