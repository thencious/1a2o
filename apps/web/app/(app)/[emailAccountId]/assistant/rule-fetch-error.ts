const missingMessages = new Set(["Automation not found", "Rule not found"]);

export function isMissingRuleError(
  error?: {
    error?: string;
    info?: { error?: string };
    message?: string;
    status?: number;
  } | null,
) {
  if (!error) return false;

  return (
    error.status === 404 ||
    [error.info?.error, error.error, error.message].some(
      (message) => message !== undefined && missingMessages.has(message),
    )
  );
}
