"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import { MessagingConnections } from "@/components/MessagingConnections";
import { BeeperRecoverySettings } from "./BeeperRecoverySettings";
import { useState } from "react";
import { networkName } from "@/utils/beeper/network";
import { pagePreload } from "@/utils/workspace/page-preload";
import useSWRInfinite from "swr/infinite";
import { Button } from "@/components/ui/button";
import { useSearchParams } from "next/navigation";
import { setBeeperGroupAction } from "@/utils/actions/beeper";
import { getActionErrorMessage } from "@/utils/error";
import type { MessagingConnectionTarget } from "@/utils/beeper/types";
import {
  readMessages,
  useMessagingStatus,
  useRefreshMessages,
} from "@/hooks/useMessagingStatus";

export function ConversationSettings() {
  const params = useSearchParams();
  const source = params.get("connection");
  const target: MessagingConnectionTarget | undefined =
    source === "direct"
      ? { source, networkKey: params.get("network") ?? undefined }
      : source === "beeper"
        ? { source }
        : undefined;
  const { data: status, error, mutate: refresh } = useMessagingStatus();
  const onConnected = useRefreshMessages();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [groupsOpen, setGroupsOpen] = useState(false);
  const {
    data: groupPages,
    error: groupsError,
    mutate: refreshGroups,
    setSize: setGroupSize,
    isValidating: groupsLoading,
  } = useSWRInfinite<{
    items: { id: string; title: string; approved: boolean }[];
    hasMore: boolean;
    cursor: string | null;
  }>(
    (index, previous) =>
      !groupsOpen ||
      !status?.running ||
      (index && (!previous?.hasMore || !previous.cursor))
        ? null
        : `/api/user/messages/discord-groups${index ? `?cursor=${encodeURIComponent(previous!.cursor!)}` : ""}`,
    readMessages,
  );
  const groups = groupPages?.flatMap((page) => page.items);
  return (
    <section
      className="space-y-4 rounded-lg border bg-card p-4"
      aria-label="Messaging accounts"
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Could not load messaging account status.{" "}
          <Button variant="link" onClick={() => refresh()}>
            Retry
          </Button>
        </p>
      )}
      <MessagingConnections
        key={
          target?.source === "direct"
            ? `direct:${target.networkKey ?? ""}`
            : target?.source
        }
        target={target}
      >
        <BeeperRecoverySettings open onUpdated={onConnected} />
      </MessagingConnections>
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
                Beeper does not distinguish server channels from group DMs here.
                Only check conversations you recognize as private group DMs;
                leave every server channel unchecked.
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
                <label key={item.id} className="flex items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={item.approved}
                    disabled={busy}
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
                        await Promise.all([refreshGroups(), onConnected()]);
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
              <ScrollPreload
                {...pagePreload(
                  groupPages,
                  groupsLoading,
                  setGroupSize,
                  (page) => page.hasMore && page.cursor,
                )}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function actionError(
  result: Parameters<typeof getActionErrorMessage>[0] | undefined,
) {
  if (!result || result.serverError || result.validationErrors)
    throw new Error(getActionErrorMessage(result ?? {}));
}
