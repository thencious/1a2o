import { useCallback, useState } from "react";
import Link from "next/link";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import Pricing from "@/app/(app)/premium/Pricing";
import { tiers } from "@/app/(app)/premium/config";

const modalTiers = tiers.filter((tier) => tier.name !== "Enterprise");

function PricingDialogHeader() {
  return (
    <div className="mb-4 text-center">
      <DialogTitle className="font-title text-2xl">
        Upgrade to Premium
      </DialogTitle>
    </div>
  );
}

function EnterpriseFooter() {
  return (
    <div className="flex items-center justify-between rounded-3xl border bg-card p-4 text-card-foreground">
      <div>
        <h3 className="font-semibold">Enterprise</h3>
        <p className="text-sm text-muted-foreground">
          SSO, SCIM, on-premise deployment, and dedicated support for large
          teams.
        </p>
      </div>
      <Button variant="outline" asChild>
        <Link href="https://www.getinboxzero.com/sales">Speak to Sales</Link>
      </Button>
    </div>
  );
}

export function usePremiumModal() {
  const [isOpen, setIsOpen] = useState(false);

  const openModal = useCallback(() => setIsOpen(true), []);

  const PremiumModal = useCallback(
    () => (
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-6xl">
          <Pricing
            header={<PricingDialogHeader />}
            displayTiers={modalTiers}
            className="px-0 pt-0 lg:px-0"
          />
          <EnterpriseFooter />
        </DialogContent>
      </Dialog>
    ),
    [isOpen],
  );

  return {
    openModal,
    PremiumModal,
  };
}
