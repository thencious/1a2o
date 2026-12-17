"use client";

import { monitoring } from "@/utils/monitoring";
import { useEffect } from "react";
import { Button } from "@/components/Button";
import { ErrorDisplay } from "@/components/ErrorDisplay";
import { logOut } from "@/utils/user";

export function LandingErrorBoundary({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    monitoring?.captureException(error);
  }, [error]);

  return (
    <div className="p-4">
      <ErrorDisplay error={{ error: error?.message }} />
      <Button className="mt-2" onClick={() => logOut()}>
        Log out
      </Button>
    </div>
  );
}
