"use client";

import { MessagingConnections } from "@/components/MessagingConnections";
import { BeeperRecoverySettings } from "./BeeperRecoverySettings";
import { useState } from "react";
import { networkName } from "@/utils/beeper/network";
import useSWRInfinite from "swr/infinite";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { setBeeperGroupAction } from "@/utils/actions/beeper";
import { getActionErrorMessage } from "@/utils/error";
import type {
  BeeperStatus,
  MessagingConnectionTarget,
} from "@/utils/beeper/types";
import { readMessages } from "./read-messages";

export function ConversationSettings({
  open,
  onClose,
  target,
  status,
  onConnected,
}: {
  open: boolean;
  onClose: () => void;
  target?: MessagingConnectionTarget;
  status?: BeeperStatus;
  onConnected: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [groupsOpen, setGroupsOpen] = useState(false);
  const {
    data: groupPages,
    error: groupsError,
    mutate: refreshGroups,
    size: groupSize,
    setSize: setGroupSize,
    isValidating: groupsLoading,
  } = useSWRInfinite<{
    items: { id: string; title: string; approved: boolean }[];
    hasMore: boolean;
    cursor: string | null;
  }>(
    (index, previous) =>
      !open ||
      !groupsOpen ||
      !status?.running ||
      (previous && !previous.hasMore)
        ? null
        : `/api/user/messages/discord-groups${index ? `?cursor=${encodeURIComponent(previous!.cursor!)}` : ""}`,
    readMessages,
  );
  const groups = groupPages?.flatMap((page) => page.items);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>Messages settings</DialogTitle>
        <DialogDescription>
          Connect and manage your messaging accounts.
        </DialogDescription>
        {open && (
          <MessagingConnections
            key={
              target?.source === "direct"
                ? `direct:${target.networkKey ?? ""}`
                : target?.source
            }
            target={target}
            onUpdated={onConnected}
          >
            <BeeperRecoverySettings open={open} onUpdated={onConnected} />
          </MessagingConnections>
        )}
        {status?.accounts.map((item) => (
          <p key={item.id} className="text-xs text-muted-foreground">
            {networkName(item.network)} · {item.name} ·{" "}
            {item.status.replaceAll("_", " ")}
            {item.source ? ` · ${item.source}` : ""}
          </p>
        ))}
        <p className="text-xs text-muted-foreground">
          Discord one-to-one DMs are included. Server channels stay excluded.
          WhatsApp, WeChat, and SMS groups appear normally.
        </p>

        {status?.running && (
          <>
            <Button
              variant="outline"
              onClick={() => setGroupsOpen((value) => !value)}
            >
              Choose private Discord groups
            </Button>
            {failure && (
              <p role="alert" className="text-xs text-destructive">
                {failure}
              </p>
            )}
            {groupsOpen && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Beeper does not distinguish server channels from group DMs
                  here. Only check conversations you recognize as private group
                  DMs; leave every server channel unchecked.
                </p>
                {groupsError && (
                  <p role="alert" className="text-xs text-destructive">
                    Could not load Discord groups.{" "}
                    <button type="button" onClick={() => refreshGroups()}>
                      Retry
                    </button>
                  </p>
                )}
                {!groups && !groupsError && (
                  <p className="text-xs text-muted-foreground">
                    Loading Discord groups…
                  </p>
                )}
                {groups?.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-start gap-2 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={item.approved}
                      onChange={async (event) => {
                        const include = event.target.checked;
                        setBusy(true);
                        setFailure("");
                        try {
                          const result = await setBeeperGroupAction({
                            chatId: item.id,
                            include,
                          });
                          actionError(result);
                          refreshGroups();
                          onConnected();
                        } catch (error) {
                          setFailure((error as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    />
                    {item.title}
                  </label>
                ))}
                {groupPages?.at(-1)?.hasMore && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={groupsLoading}
                    onClick={() => setGroupSize(groupSize + 1)}
                  >
                    Load more Discord groups
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function actionError(
  result: Parameters<typeof getActionErrorMessage>[0] | undefined,
) {
  if (!result || result.serverError || result.validationErrors)
    throw new Error(getActionErrorMessage(result ?? {}));
}
