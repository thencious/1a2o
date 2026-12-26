"use client";

import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useAction } from "next-safe-action/hooks";
import { ActionType, SystemType } from "@/generated/prisma/enums";
import { useRules } from "@/hooks/useRules";
import { setColdEmailSettingAction } from "@/utils/actions/rule";
import { getActionErrorMessage } from "@/utils/error";
import { prefixPath } from "@/utils/path";
import { LoadingContent } from "@/components/LoadingContent";
import { toastError } from "@/components/Toast";
import { Switch } from "@/components/ui/switch";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";

const detectionLabel = "Detect cold email";

export function MailRuleSettings({
  emailAccountId,
}: {
  emailAccountId: string;
}) {
  return (
    <section aria-label="Settings" className="space-y-2 pt-3">
      <h3>
        <Link
          className="inline-flex items-center gap-1 rounded-sm text-base font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          href={`/settings?section=mail&mailAccount=${encodeURIComponent(emailAccountId)}`}
        >
          Settings
          <ChevronRightIcon
            aria-hidden
            className="size-4 text-muted-foreground"
          />
        </Link>
      </h3>
      <Card className="gap-0 divide-y overflow-hidden py-0">
        <ColdEmailSettings emailAccountId={emailAccountId} />
      </Card>
    </section>
  );
}

export function ColdEmailSettings({
  emailAccountId,
}: {
  emailAccountId: string;
}) {
  const { data, isLoading, error, mutate } = useRules(emailAccountId);
  const rule = data?.find((row) => row.systemType === SystemType.COLD_EMAIL);
  const { execute, isPending } = useAction(
    setColdEmailSettingAction.bind(null, emailAccountId),
    {
      onError: ({ error }) =>
        toastError({ description: getActionErrorMessage(error) }),
      onSettled: async () => {
        await mutate();
      },
    },
  );
  const editable =
    !rule ||
    (!rule.organizationRuleId &&
      rule.actions.some((a) => a.type === ActionType.LABEL) &&
      rule.actions.every(
        (a) =>
          (a.type === ActionType.LABEL || a.type === ActionType.ARCHIVE) &&
          a.delayInMinutes == null,
      ));
  const archived =
    rule?.actions.some((a) => a.type === ActionType.ARCHIVE) ?? false;
  function change(setting: "label" | "archive", enabled: boolean) {
    if (!rule) {
      if (setting === "label" && enabled)
        execute({ create: true, setting, enabled });
      return;
    }
    execute({
      ruleId: rule.id,
      updatedAt: new Date(rule.updatedAt),
      setting,
      enabled,
    });
  }
  return (
    <LoadingContent loading={isLoading} error={error}>
      {data &&
        (editable ? (
          <>
            <Item size="sm">
              <ItemContent>
                <ItemTitle>{detectionLabel}</ItemTitle>
                <ItemDescription className="line-clamp-none">
                  Check new mail for unsolicited outreach before other
                  categories.
                  {archived &&
                    !rule?.enabled &&
                    " Turning this back on also resumes archiving."}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  aria-label={detectionLabel}
                  checked={!!rule?.enabled}
                  disabled={isPending}
                  onCheckedChange={(enabled) => change("label", enabled)}
                />
              </ItemActions>
            </Item>
            <Item size="sm">
              <ItemContent>
                <ItemTitle>Auto-archive cold email</ItemTitle>
                <ItemDescription className="line-clamp-none">
                  Skip the inbox for new matches. Existing mail stays in place.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  aria-label="Archive cold email"
                  checked={archived}
                  disabled={isPending || !rule?.enabled}
                  onCheckedChange={(enabled) => change("archive", enabled)}
                />
              </ItemActions>
            </Item>
          </>
        ) : (
          <Item size="sm">
            <ItemContent>
              <ItemTitle>Cold email</ItemTitle>
              <ItemDescription className="line-clamp-none">
                {rule?.organizationRuleId ? (
                  "Managed by your organization."
                ) : (
                  <Link
                    className="underline underline-offset-4"
                    href={prefixPath(
                      emailAccountId,
                      "/cold-email-blocker?tab=settings",
                    )}
                  >
                    Edit screening settings
                  </Link>
                )}
              </ItemDescription>
            </ItemContent>
          </Item>
        ))}
    </LoadingContent>
  );
}
