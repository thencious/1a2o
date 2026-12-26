"use client";

import useSWR from "swr";
import { useAction } from "next-safe-action/hooks";
import { setSenderLearningAction } from "@/utils/actions/sender-learning";
import { toastError } from "@/components/Toast";
import { getActionErrorMessage } from "@/utils/error";
import { LoadingContent } from "@/components/LoadingContent";
import { Switch } from "@/components/ui/switch";
import {
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from "@/components/ui/item";

export function SenderLearning() {
  const { data, isLoading, error, mutate } = useSWR<{ enabled: boolean }>(
    "/api/user/sender-learning",
  );
  const { execute, isExecuting } = useAction(setSenderLearningAction, {
    onSuccess: ({ data }) => {
      if (data) return mutate(data, { revalidate: false }).then(() => {});
    },
    onError: ({ error }) =>
      toastError({ description: getActionErrorMessage(error) }),
  });
  return (
    <LoadingContent loading={isLoading} error={error}>
      {data && (
        <Item size="sm">
          <ItemContent>
            <ItemTitle>Learned patterns</ItemTitle>
            <ItemDescription
              className="line-clamp-none"
              id="sender-learning-hint"
            >
              Recognize recurring senders in each mailbox. Turning this off
              pauses learning and ignores saved AI patterns across all accounts.
              Your corrections still apply.
            </ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch
              aria-label="Learned patterns"
              aria-describedby="sender-learning-hint"
              checked={data.enabled}
              disabled={isExecuting}
              onCheckedChange={(enabled) => execute({ enabled })}
            />
          </ItemActions>
        </Item>
      )}
    </LoadingContent>
  );
}
