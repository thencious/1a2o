"use client";

import Link from "next/link";
import { toast } from "sonner";
import {
  MoreHorizontalIcon,
  PenIcon,
  PlusIcon,
  HistoryIcon,
  Trash2Icon,
  SparklesIcon,
  CopyIcon,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { LoadingContent } from "@/components/LoadingContent";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell } from "@/components/ui/table";
import { RulePromptCell, RulesTable, RulesTableRow } from "./RulesTable";
import { TriggerName } from "@/components/RuleHelp";
import { ActionBadges } from "./ActionBadges";
import { Switch } from "@/components/ui/switch";
import { deleteRuleAction, toggleRuleAction } from "@/utils/actions/rule";
import { setMemberOrganizationRuleEnabledAction } from "@/utils/actions/organization-rule";
import { Badge } from "@/components/Badge";
import { Tooltip } from "@/components/Tooltip";
import { toastError } from "@/components/Toast";
import { useRules } from "@/hooks/useRules";
import { LogicalOperator } from "@/generated/prisma/enums";
import { useAction } from "next-safe-action/hooks";
import { useAccount } from "@/providers/EmailAccountProvider";
import { prefixPath } from "@/utils/path";
import type { RulesResponse } from "@/app/api/user/rules/route";
import { RuleDialog } from "./RuleDialog";
import { useDialogState } from "@/hooks/useDialogState";
import { useChatCommands } from "@/providers/ChatProvider";
import { useSidebar } from "@/components/ui/sidebar";
import { useLabels } from "@/hooks/useLabels";
import { conditionsToString } from "@/utils/condition";
import { getRuleConfig, getDefaultActions } from "@/utils/rule/consts";
import {
  SYSTEM_RULE_ORDER,
  shouldShowSystemRule,
  sortRulesByCanonicalOrder,
} from "@/utils/rule/sort";
import {
  STEP_KEYS,
  getOnboardingStepHref,
} from "@/app/(app)/[emailAccountId]/onboarding/onboardingFlow";

export function Rules({
  showAddRuleButton = true,
  children,
  migrated,
}: {
  showAddRuleButton?: boolean;
  migrated?: Record<string, string>;
  children?: ReactNode;
}) {
  const { data, isLoading, error, mutate } = useRules();
  const { setOpen } = useSidebar();
  const { setInput } = useChatCommands();

  const { userLabels } = useLabels();
  const ruleDialog = useDialogState<{
    ruleId?: string;
    editMode?: boolean;
    duplicateRule?: RulesResponse[number];
  }>();
  const onCreateRule = () => ruleDialog.onOpen();

  const { emailAccountId, provider } = useAccount();
  const { executeAsync: toggleRule } = useAction(
    toggleRuleAction.bind(null, emailAccountId),
  );
  const { executeAsync: toggleMemberOrgRule } = useAction(
    setMemberOrganizationRuleEnabledAction.bind(null, emailAccountId),
  );

  const handleToggle = async (
    rule: RulesResponse[number],
    enabled: boolean,
  ) => {
    const isOrgManaged = !!rule.organizationRuleId;
    const isSystemRule = !!rule.systemType;

    mutate(
      data?.map((r) => {
        if (isOrgManaged) {
          return r.id === rule.id
            ? { ...r, organizationRuleMemberEnabled: enabled, enabled }
            : r;
        }
        if (isSystemRule) {
          return r.systemType === rule.systemType ? { ...r, enabled } : r;
        }
        return r.id === rule.id ? { ...r, enabled } : r;
      }),
      { revalidate: false },
    );

    const result = isOrgManaged
      ? await toggleMemberOrgRule({ ruleId: rule.id, enabled })
      : await toggleRule({
          ruleId: isSystemRule ? undefined : rule.id,
          systemType: rule.systemType || undefined,
          enabled,
        });

    if (result?.serverError) {
      toastError({
        description: `There was an error ${enabled ? "enabling" : "disabling"} the automation. ${result.serverError || ""}`,
      });
    }

    mutate();
  };

  const rules: RulesResponse = useMemo(() => {
    const existingRules = data || [];

    const systemRulePlaceholders = SYSTEM_RULE_ORDER.flatMap((systemType) => {
      const existingRule = existingRules.find(
        (r) => r.systemType === systemType,
      );
      if (
        migrated &&
        (!existingRule || Object.hasOwn(migrated, existingRule.id))
      )
        return [];
      if (!shouldShowSystemRule(systemType, existingRule)) return [];
      if (existingRule) return [existingRule];

      const ruleConfiguration = getRuleConfig(systemType);

      return [
        {
          id: `placeholder-${systemType}`,
          name: ruleConfiguration.name,
          instructions: ruleConfiguration.instructions,
          enabled: false,
          runOnThreads: false,
          automate: true,
          actions: getDefaultActions(systemType, provider).map((action) => ({
            ...action,
            emailAccountId,
            messagingChannel: null,
            messagingChannelEmailAccountId: null,
          })),
          group: null,
          emailAccountId: emailAccountId,
          createdAt: new Date(),
          updatedAt: new Date(),
          categoryFilterType: null,
          conditionalOperator: LogicalOperator.OR,
          groupId: null,
          systemType,
          to: null,
          from: null,
          subject: null,
          body: null,
          promptText: null,
          organizationRuleId: null,
          organizationRuleMemberEnabled: null,
          organizationRule: null,
        },
      ];
    });

    const userRules = existingRules.filter(
      (rule) => !rule.systemType && !Object.hasOwn(migrated ?? {}, rule.id),
    );

    return sortRulesByCanonicalOrder([...systemRulePlaceholders, ...userRules]);
  }, [data, emailAccountId, provider, migrated]);

  const hasRules = !!rules?.length;

  return (
    <div className="space-y-6">
      <Card>
        <LoadingContent loading={isLoading} error={error}>
          {hasRules || children ? (
            <RulesTable
              headerAction={
                showAddRuleButton ? (
                  <div className="flex justify-end">
                    <div className="my-2">
                      <Button size="sm" onClick={onCreateRule}>
                        <PlusIcon className="mr-2 hidden size-4 md:block" />
                        Add Automation
                      </Button>
                    </div>
                  </div>
                ) : undefined
              }
            >
              {rules.map((rule) => {
                const isPlaceholder = rule.id.startsWith("placeholder-");
                const isOrgManaged = !!rule.organizationRuleId;
                const isDisabledByOrg =
                  isOrgManaged && rule.organizationRule?.enabled === false;

                return (
                  <RulesTableRow
                    key={rule.id}
                    enabled={rule.enabled}
                    interactive={!isPlaceholder && !isOrgManaged}
                    onClick={() => {
                      if (isPlaceholder || isOrgManaged) return;
                      ruleDialog.onOpen({ ruleId: rule.id, editMode: false });
                    }}
                  >
                    <TableCell
                      onClick={(e) => e.stopPropagation()}
                      className="text-center p-2 sm:p-4"
                    >
                      <Tooltip
                        content="Disabled by your organization"
                        hide={!isDisabledByOrg}
                      >
                        <span>
                          <Switch
                            size="sm"
                            aria-label={`Enable ${rule.name}`}
                            checked={rule.enabled}
                            disabled={isDisabledByOrg}
                            onCheckedChange={(enabled) =>
                              handleToggle(rule, enabled)
                            }
                          />
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell className="font-medium p-2 sm:p-4">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
                        {rule.name}
                        {isOrgManaged && (
                          <Tooltip content="Managed by Organization">
                            <Badge color="blue">Org</Badge>
                          </Tooltip>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="p-2 text-sm sm:p-4">
                      <TriggerName
                        trigger={rule.runOnThreads ? "inbox" : "thread"}
                        label={rule.runOnThreads ? "New email" : "New thread"}
                      />
                    </TableCell>
                    <RulePromptCell text={conditionsToString(rule)} />
                    <TableCell className="p-2 sm:p-4">
                      <ActionBadges
                        actions={rule.actions}
                        provider={provider}
                        labels={userLabels}
                      />
                    </TableCell>
                    <TableCell className="w-fit whitespace-nowrap text-center px-1 py-2">
                      {!isPlaceholder && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              aria-haspopup="true"
                              size="icon"
                              variant="ghost"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MoreHorizontalIcon className="size-4" />
                              <span className="sr-only">Toggle menu</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!isOrgManaged && (
                              <>
                                <DropdownMenuItem
                                  onClick={() => {
                                    ruleDialog.onOpen({
                                      ruleId: rule.id,
                                      editMode: true,
                                    });
                                  }}
                                >
                                  <PenIcon className="mr-2 size-4" />
                                  Edit manually
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    setInput(
                                      `I'd like to edit the "${rule.name}" automation:\n`,
                                    );
                                    setOpen((arr) => [...arr, "chat-sidebar"]);
                                  }}
                                >
                                  <SparklesIcon className="mr-2 size-4" />
                                  Edit via AI
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    ruleDialog.onOpen({
                                      duplicateRule: rule,
                                    });
                                  }}
                                >
                                  <CopyIcon className="mr-2 size-4" />
                                  Duplicate
                                </DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuItem asChild>
                              <Link
                                href={prefixPath(
                                  emailAccountId,
                                  `/automation?tab=history&ruleId=${rule.id}`,
                                )}
                              >
                                <HistoryIcon className="mr-2 size-4" />
                                History
                              </Link>
                            </DropdownMenuItem>
                            {!rule.systemType && !isOrgManaged && (
                              <>
                                <DropdownMenuSeparator />

                                <DropdownMenuItem
                                  onClick={async () => {
                                    const yes = confirm(
                                      `Are you sure you want to delete the automation "${rule.name}"?`,
                                    );
                                    if (yes) {
                                      toast.promise(
                                        async () => {
                                          const res = await deleteRuleAction(
                                            emailAccountId,
                                            { id: rule.id },
                                          );

                                          if (
                                            res?.serverError ||
                                            res?.validationErrors
                                          ) {
                                            throw new Error(
                                              res?.serverError ||
                                                "There was an error deleting your automation",
                                            );
                                          }

                                          mutate(
                                            (currentRules) =>
                                              currentRules?.filter(
                                                (currentRule) =>
                                                  currentRule.id !== rule.id,
                                              ),
                                            { revalidate: false },
                                          );
                                          mutate();
                                        },
                                        {
                                          loading: "Deleting automation...",
                                          success: "Automation deleted",
                                          error: (error: unknown) =>
                                            `Error deleting automation. ${
                                              error instanceof Error
                                                ? error.message
                                                : "There was an error deleting your automation"
                                            }`,
                                          finally: () => {
                                            mutate();
                                          },
                                        },
                                      );
                                    }
                                  }}
                                >
                                  <Trash2Icon className="mr-2 size-4" />
                                  Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </RulesTableRow>
                );
              })}
              {children}
            </RulesTable>
          ) : (
            <NoRules />
          )}
        </LoadingContent>
      </Card>

      <RuleDialog
        ruleId={ruleDialog.data?.ruleId}
        duplicateRule={ruleDialog.data?.duplicateRule}
        isOpen={ruleDialog.isOpen}
        onClose={ruleDialog.onClose}
        onSuccess={() => {
          mutate();
          ruleDialog.onClose();
        }}
        editMode={ruleDialog.data?.editMode}
      />
    </div>
  );
}

function NoRules() {
  const { emailAccountId } = useAccount();

  return (
    <CardHeader>
      <CardDescription className="flex flex-col items-center gap-4 py-20">
        You don't have any automations yet.
        <div>
          <Button asChild size="sm">
            <Link
              href={getOnboardingStepHref(emailAccountId, STEP_KEYS.LABELS)}
            >
              Set up default automations
            </Link>
          </Button>
        </div>
      </CardDescription>
    </CardHeader>
  );
}
