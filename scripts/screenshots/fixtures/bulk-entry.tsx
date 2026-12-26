import { createRoot } from "react-dom/client";
import { BulkUnsubscribe } from "../../../apps/web/app/(app)/[emailAccountId]/bulk-unsubscribe/BulkUnsubscribeSection";
import { TooltipProvider } from "../../../apps/web/components/ui/tooltip";

createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <BulkUnsubscribe />
  </TooltipProvider>,
);
