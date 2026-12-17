import { jsonrepair } from "jsonrepair";
import type { LlmRepairMetadata } from "@/utils/error";
import { hash } from "@/utils/hash";
import { createScopedLogger } from "@/utils/logger";

const logger = createScopedLogger("llms");

type RepairCandidateKind = "original" | "trimmed" | "unwrapped" | "extracted";
type RepairResultKind = "object-or-array" | "string-wrapped-object-or-array";
export type RepairAttemptState = {
  inputLength: number;
  inputFingerprint: string;
  startsWithQuote: boolean;
  startsWithBrace: boolean;
  startsWithBracket: boolean;
  looksCodeFenced: boolean;
  candidateKindsTried: RepairCandidateKind[];
  successfulCandidateKind?: RepairCandidateKind;
};

export function repairObjectText(text: string, label: string) {
  const attempt = createRepairAttemptState(text);
  let lastError: unknown;

  for (const candidate of getRepairCandidates(text)) {
    attempt.candidateKindsTried.push(candidate.kind);

    try {
      const repaired = jsonrepair(candidate.text);
      const normalized = normalizeRepairedObjectText(repaired);

      if (normalized) {
        attempt.successfulCandidateKind = candidate.kind;
        return { text: normalized.text, attempt };
      }
    } catch (error) {
      lastError = error;
    }
  }

  logger.warn("Failed to repair invalid JSON response", {
    label,
    length: text.length,
    startsWithQuote: /^[\s]*['"`]/.test(text),
    startsWithBrace: /^[\s]*\{/.test(text),
    startsWithBracket: /^[\s]*\[/.test(text),
    error: lastError,
  });

  return { text, attempt };
}

function getRepairCandidates(text: string) {
  const trimmed = text.trim();
  const unwrapped = unwrapQuotedJson(trimmed);
  const extracted = extractBalancedJsonRegions(trimmed);

  return dedupeRepairCandidates([
    { kind: "unwrapped", text: unwrapped },
    ...extracted.map((region) => ({
      kind: "extracted" as const,
      text: region,
    })),
    { kind: "trimmed", text: trimmed },
    { kind: "original", text },
  ]);
}

function extractBalancedJsonRegions(text: string): string[] {
  const regions: string[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (ch === "{" || ch === "[") {
      const region = walkBalancedJsonFrom(text, i);
      if (region) {
        regions.push(region);
        i += region.length;
        continue;
      }
    }
    i++;
  }

  return regions.sort((a, b) => {
    if (a.length !== b.length) return b.length - a.length;
    if (a[0] === b[0]) return 0;
    return a[0] === "{" ? -1 : 1;
  });
}

function walkBalancedJsonFrom(
  text: string,
  openIdx: number,
): string | undefined {
  const openChar = text[openIdx];
  const closeChar = openChar === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let stringChar: string | undefined;
  let escaped = false;

  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (inString) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === stringChar) {
        inString = false;
        stringChar = undefined;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      inString = true;
      stringChar = ch;
      continue;
    }

    if (ch === "{" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) {
        if (ch !== closeChar) return;
        return text.slice(openIdx, i + 1);
      }
    }
  }
}

function unwrapQuotedJson(text: string) {
  if (text.length < 2) return;

  const wrapChar = text[0];
  const supportedWrapChars = new Set(["'", '"', "`"]);

  if (!supportedWrapChars.has(wrapChar) || text.at(-1) !== wrapChar) return;

  const inner = text.slice(1, -1).trim();

  if (!inner.startsWith("{") && !inner.startsWith("[")) return;

  return inner;
}

function normalizeRepairedObjectText(
  text: string,
): { text: string; kind: RepairResultKind } | undefined {
  const trimmed = text.trim();

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return { text: trimmed, kind: "object-or-array" };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed !== "string") return;

    const inner = parsed.trim();
    if (inner.startsWith("{") || inner.startsWith("[")) {
      return { text: inner, kind: "string-wrapped-object-or-array" };
    }
  } catch {
    return;
  }
}

function createRepairAttemptState(text: string): RepairAttemptState {
  return {
    inputLength: text.length,
    inputFingerprint: hash(text) || "",
    startsWithQuote: /^[\s]*['"`]/.test(text),
    startsWithBrace: /^[\s]*\{/.test(text),
    startsWithBracket: /^[\s]*\[/.test(text),
    looksCodeFenced: /^[\s]*```/.test(text),
    candidateKindsTried: [],
  };
}

export function buildRepairMetadata({
  attempt,
  label,
  provider,
  model,
}: {
  attempt: RepairAttemptState | undefined;
  label: string;
  provider: string;
  model: string;
}): LlmRepairMetadata | undefined {
  if (!attempt) return;

  return {
    attempted: true,
    successful: Boolean(attempt.successfulCandidateKind),
    label,
    provider,
    model,
    ...attempt,
  };
}

function dedupeRepairCandidates(
  candidates: Array<{ kind: RepairCandidateKind; text: string | undefined }>,
): Array<{ kind: RepairCandidateKind; text: string }> {
  const seen = new Set<string>();

  return candidates.flatMap((candidate) => {
    if (!candidate.text || seen.has(candidate.text)) return [];

    seen.add(candidate.text);
    return [{ kind: candidate.kind, text: candidate.text }];
  });
}
