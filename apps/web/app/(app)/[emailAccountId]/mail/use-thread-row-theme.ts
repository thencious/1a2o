import { useMailAccountTheme } from "@/providers/MailAccountThemeProvider";
import { cn } from "@/utils";

export function useThreadRowTheme(
  accountId: string | undefined,
  labels: readonly { name: string }[],
) {
  const theme = useMailAccountTheme(accountId);
  const marketing = labels.some(
    (label) => label.name.trim().toLowerCase() === "marketing",
  );
  return {
    className: cn(
      accountId && "mail-account-theme mail-account-row",
      marketing && "mail-marketing-row",
    ),
    style: accountId ? theme : undefined,
  };
}
