import { z } from "zod";
export const addMessageContacts = z.object({
  command: z.string().max(100).default("/add"),
  chatId: z.string().min(1).max(2048),
});
