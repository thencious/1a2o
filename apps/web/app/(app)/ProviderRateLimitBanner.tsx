"use client";

import { WorkspaceAlert } from "@/components/workspace/WorkspaceAlerts";
import { useEmailAccountFull } from "@/hooks/useEmailAccountFull";
import { getProviderRateLimitBannerLabel } from "@/utils/email/rate-limit-mode-error";

export function ProviderRateLimitBanner() {
  const { data, isLoading, error } = useEmailAccountFull();

  if (isLoading || error || !data?.providerRateLimit) return null;

  const { provider, retryAt } = data.providerRateLimit;
  const providerLabel = getProviderRateLimitBannerLabel(provider);

  const retryAtDate = new Date(retryAt);
  const retryAtLabel = Number.isNaN(retryAtDate.getTime())
    ? retryAt
    : retryAtDate.toLocaleString();

  return (
    <WorkspaceAlert
      id={`${data.id}:${provider}:${retryAt}`}
      title={`${providerLabel} Is Rate Limiting This Account`}
      description={
        <p>
          1a2o actions are temporarily paused until around{" "}
          <strong>{retryAtLabel}</strong>. This limit is enforced by{" "}
          {providerLabel}, and other apps connected to this mailbox can
          contribute to the same shared limit.
        </p>
      }
    />
  );
}
