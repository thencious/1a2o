"use server";

import { actionClient } from "@/utils/actions/safe-action";
import {
  confirmAssistantCreateRuleBody,
  confirmAssistantEmailActionBody,
  confirmAssistantSaveMemoryBody,
} from "./assistant-chat.validation";

// Resolve implementations after authentication and schema validation. Opening
// a chat or rejecting invalid input shouldn't load provider and rule runners.
const confirmations = () => import("./assistant-chat-confirmation");

export const confirmAssistantEmailAction = actionClient
  .metadata({ name: "confirmAssistantEmail" })
  .inputSchema(confirmAssistantEmailActionBody)
  .action(async ({ ctx: { emailAccountId, provider, logger }, parsedInput }) =>
    (await confirmations()).confirmAssistantEmailActionForAccount({
      ...parsedInput,
      emailAccountId,
      provider,
      logger,
      waitForPersistence: true,
    }),
  );

export const confirmAssistantCreateRule = actionClient
  .metadata({ name: "confirmAssistantCreateRule" })
  .inputSchema(confirmAssistantCreateRuleBody)
  .action(async ({ ctx: { emailAccountId, provider, logger }, parsedInput }) =>
    (await confirmations()).confirmAssistantCreateRuleForAccount({
      ...parsedInput,
      emailAccountId,
      provider,
      logger,
      waitForPersistence: true,
    }),
  );

export const confirmAssistantSaveMemory = actionClient
  .metadata({ name: "confirmAssistantSaveMemory" })
  .inputSchema(confirmAssistantSaveMemoryBody)
  .action(async ({ ctx: { emailAccountId, logger }, parsedInput }) =>
    (await confirmations()).confirmAssistantSaveMemoryForAccount({
      ...parsedInput,
      emailAccountId,
      logger,
      waitForPersistence: true,
    }),
  );
