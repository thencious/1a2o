import { createRoot } from "react-dom/client";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { AutomationTabs } from "../../../apps/web/app/(app)/[emailAccountId]/automation/AutomationTabs";
import { TooltipProvider } from "../../../apps/web/components/ui/tooltip";
import { defaultRules } from "../../../apps/web/utils/automation/local-rules";
import { synchronizedRule } from "../../../apps/web/utils/automation/upgrade";
import { commandDefaults } from "../../../apps/web/utils/automation/workspace";

window.fetch = async (input) => {
  const url = new URL(String(input), location.origin);
  if (url.searchParams.has("view")) return Response.json([]);
  if (url.pathname === "/api/user/automation/workflows")
    return Response.json({
      revision: "demo",
      enabled: true,
      rules: [
        ...defaultRules("messages").map((rule) => synchronizedRule("messages", rule)),
        ...commandDefaults,
      ],
    });
  if (url.pathname === "/api/user/automation")
    return Response.json({
      revision: "demo",
      enabled: true,
      rules: defaultRules("messages"),
      history: [],
    });
  return Response.json([]);
};

createRoot(document.getElementById("root")!).render(
  <NuqsTestingAdapter searchParams="?domain=messages">
    <TooltipProvider>
      <main className="mx-auto max-w-6xl p-6">
        <AutomationTabs mailActions={null} mailNotices={null} />
      </main>
    </TooltipProvider>
  </NuqsTestingAdapter>,
);
