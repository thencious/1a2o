import "server-only";
import type { ContactAccount } from "@/utils/beeper/contact-types";
import {
  readEncryptedJson,
  writeEncryptedJson,
} from "@/utils/storage/encrypted-json";
import { contactFiles } from "./files";

type EmailContactSnapshot = { accounts: ContactAccount[]; nextSyncAt: number };

export function readEmailContactSnapshot(userId: string) {
  return readEncryptedJson<EmailContactSnapshot>(contactFiles.email(userId));
}

export function saveEmailContactSnapshot(
  userId: string,
  snapshot: EmailContactSnapshot,
) {
  return writeEncryptedJson(contactFiles.email(userId), snapshot);
}
