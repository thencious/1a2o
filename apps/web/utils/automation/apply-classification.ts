import { syncTrigger } from "./trigger-logic";
import "server-only";
import type { Logger } from "@/utils/logger";
import type { ChatMessage } from "@/utils/beeper/types";
import type { RuleItem, RuleDomain } from "./local-rules";
import { drainObserved } from "./background";
import { enqueueObserved } from "./event-queue";
import {
  fingerprint,
  sameSnapshot,
  sourceTime,
  observedTime,
  olderSnapshot,
} from "./classification-results";
import { read } from "./label-store";
import type { RuleEvent } from "./workspace";
import { hashId, type WorkflowConfig } from "./workspace-store";
import type { Observed } from "./events";

// Classification is batched and may finish after the next message arrives.
// Use only the incoming message matching the version that was classified.
export function classifiedMessage(
  item: Pick<RuleItem, "id" | "version">,
  messages: ChatMessage[],
) {
  const time = Date.parse(item.version);
  const matching = messages.filter(
    (m) => m.chatId === item.id && Date.parse(m.time) === time,
  );
  const [message] = matching;
  if (matching.length !== 1 || message.deleted || message.outgoing) return;
  return {
    time,
    chatId: message.chatId,
    messageId: message.id,
    sender: message.sender,
    text: message.text.slice(0, 16_000),
  };
}

type Synced = {
  item: RuleItem;
  existing?: boolean;
  observedAt?: number;
  context?: string;
  metadata?: Partial<RuleEvent> & { time: number };
};
export async function dispatchSynced(
  userId: string,
  domain: RuleDomain,
  config: WorkflowConfig,
  batch: Synced[],
  logger: Logger,
) {
  const now = Date.now();
  const { config: current, results: previous } = await read(userId, domain);
  if (
    !current.enabled ||
    current.syncPaused ||
    current.syncRevision !== config.syncRevision
  )
    return;
  const events = batch.flatMap<Observed>(
    ({ item, metadata, context, existing, observedAt = now }) => {
      // A title, the available context and the label definitions may change
      // independently of the underlying message or calendar revision.
      const signature = fingerprint(item);

      const prior = previous[item.id];
      const sourceAt = sourceTime(domain, item, observedAt, metadata?.time);
      if (olderSnapshot({ sourceAt, observedAt }, prior)) return [];
      const unchanged = sameSnapshot(
        prior,
        item,
        config.syncRevision ?? "initial",
      );
      if (unchanged && !prior?.held?.length) return [];
      const occurrence = hashId(
        item.id,
        domain === "messages" && sourceAt
          ? sourceAt
          : item.version || metadata?.time,
      );

      const repeated =
        prior &&
        (prior.occurrence
          ? prior.occurrence === occurrence ||
            prior.occurrence === hashId(item.id, item.version || metadata?.time)
          : prior.fingerprint === signature ||
            (metadata?.time !== undefined &&
              Date.parse(prior.at) >= metadata.time));
      return {
        trigger: syncTrigger(domain),
        item: {
          ...item,
          itemId: item.id,
          ...(domain === "messages" && {
            chatId: item.id,
            contextTime: sourceAt,
          }),
          ...metadata,
          time: observedAt,
          id: hashId(signature, config.syncRevision),
        },
        synced: {
          ...(unchanged && { resume: prior?.held }),
          sourceAt,
          context,
          existing,
          occurrence,
          occurredAt: repeated
            ? undefined
            : observedTime(metadata?.time, observedAt),
          fingerprint: signature,
          revision: config.syncRevision ?? "initial",
        },
      };
    },
  );
  await enqueueObserved(userId, domain, config, events);
  await drainObserved(userId, domain, config, logger, { syncOnly: true });
  const { results } = await read(userId, domain);
  return new Map(batch.map(({ item }) => [item.id, results[item.id]]));
}
