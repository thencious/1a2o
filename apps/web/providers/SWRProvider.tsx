"use client";

import { useCallback, useMemo, useEffect, useRef } from "react";
import { SWRConfig, useSWRConfig } from "swr";
import {
  EmailAccountProvider,
  useAccount,
} from "@/providers/EmailAccountProvider";
import { swrFetcher } from "./swr-fetcher";
import { EMAIL_ACCOUNTS_KEY } from "@/hooks/useAccounts";
import {
  accountIdFromSnapshotKey,
  clearPersistedSwrCacheForAccount,
  PERSISTED_SWR_KEYS,
  persistSwrEntries,
  readPersistedSwrEntries,
} from "@/utils/swr-persistence";
import {
  shouldResetSwrCacheForAccountId,
  shouldRevalidateAllLiveSwrKeysForAccountId,
  getDevSWRErrorRetryMs,
} from "@/utils/swr";

const sessionCache = { provider: () => new Map(), ...getDevOnlySWRConfig() };

// Account discovery and all account-bound fetchers must share the same cache.
// Only the inner fetcher needs the currently selected mailbox's header.
export function SWRProvider({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={sessionCache}>
      <SWRRequestConfig>
        <EmailAccountProvider>
          <MailboxRequests>{children}</MailboxRequests>
        </EmailAccountProvider>
      </SWRRequestConfig>
    </SWRConfig>
  );
}

function MailboxRequests({ children }: { children: React.ReactNode }) {
  const { emailAccountId } = useAccount();
  const enhancedFetcher = useCallback(
    async (keyOrUrl: string | [string, string], init?: RequestInit) => {
      if (Array.isArray(keyOrUrl)) {
        const [url, overrideEmailAccountId] = keyOrUrl;
        return swrFetcher(url, init, overrideEmailAccountId);
      }
      return swrFetcher(keyOrUrl, init, emailAccountId);
    },
    [emailAccountId],
  );

  const config = useMemo(
    () => ({ fetcher: enhancedFetcher }),
    [enhancedFetcher],
  );
  return (
    <SWRConfig value={config}>
      <PersistedSwrCache />
      {children}
    </SWRConfig>
  );
}

function SWRRequestConfig({ children }: { children: React.ReactNode }) {
  const { mutate: scopedMutate } = useSWRConfig();
  const connectionRefresh = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (connectionRefresh.current !== null)
        clearTimeout(connectionRefresh.current);
    },
    [],
  );
  const config = useMemo(
    () => ({
      shouldRetryOnError: (error: { retryable?: boolean }) =>
        error?.retryable !== false,
      onError: (error: { retryable?: boolean }, key: string) => {
        if (error?.retryable !== false) {
          console.log("SWR error:", error);
          return;
        }

        // Refresh user-level status without recursively retrying it if that
        // endpoint itself fails with an authentication error.
        if (key === EMAIL_ACCOUNTS_KEY || key === "/api/user/error-messages")
          return;

        // Include every account in a burst of background failures, without
        // replacing the workspace or dropping the most recent failure.
        if (connectionRefresh.current !== null)
          clearTimeout(connectionRefresh.current);
        connectionRefresh.current = setTimeout(() => {
          connectionRefresh.current = null;
          Promise.allSettled([
            scopedMutate(EMAIL_ACCOUNTS_KEY),
            scopedMutate("/api/user/error-messages"),
          ]);
        }, 100);
      },
    }),
    [scopedMutate],
  );

  return <SWRConfig value={config}>{children}</SWRConfig>;
}

/**
 * Hydrates whitelisted SWR entries from localStorage and snapshots them back.
 * Must live inside SWRConfig: SWR initializes its cache from the provider
 * exactly once, so only the scoped `cache`/`mutate` from useSWRConfig reach
 * the live cache. Hydrating in an effect (after the hydration render) keeps
 * client and server HTML identical.
 */
function PersistedSwrCache() {
  const { cache, mutate: scopedMutate } = useSWRConfig();
  const { emailAccountId } = useAccount();
  const hydratedForRef = useRef<string | null>(null);
  const previousEmailAccountIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (hydratedForRef.current === emailAccountId) return;
    if (!emailAccountId) {
      hydratedForRef.current = "";
      return;
    }
    const isAccountSwitch = shouldResetSwrCacheForAccountId(
      hydratedForRef.current,
      emailAccountId,
    );
    hydratedForRef.current = emailAccountId;
    const persisted = readPersistedSwrEntries(emailAccountId);
    for (const key of PERSISTED_SWR_KEYS) {
      const data = persisted.get(key)?.data;
      if (isAccountSwitch) {
        // Always clear or replace account-specific values before reusing
        // these unscoped keys under the new mailbox.
        scopedMutate(key, data, { populateCache: true, revalidate: false });
      } else if (data !== undefined && cache.get(key)?.data === undefined) {
        scopedMutate(key, data, { populateCache: true, revalidate: false });
      }
    }
  }, [emailAccountId, cache, scopedMutate]);

  useEffect(() => {
    const previousEmailAccountId = previousEmailAccountIdRef.current;
    if (
      shouldRevalidateAllLiveSwrKeysForAccountId(
        previousEmailAccountId,
        emailAccountId,
      )
    ) {
      scopedMutate(shouldRevalidateLiveKeyOnEmptyAccountId);
    }
    previousEmailAccountIdRef.current = emailAccountId;
  }, [emailAccountId, scopedMutate]);

  // If another tab removes an account's snapshot (logout or account
  // deletion), stop this tab from re-persisting it out of its warm cache.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.newValue !== null) return;
      const removedAccountId = accountIdFromSnapshotKey(event.key ?? "");
      if (removedAccountId) clearPersistedSwrCacheForAccount(removedAccountId);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Snapshot when the app is backgrounded, closed, or this account unmounts;
  // there is no per-write hook on the SWR cache, and the visibility event also
  // covers the desktop shell hiding its window.
  useEffect(() => {
    if (!emailAccountId) return;

    const persist = () => persistSwrEntries(emailAccountId, cache);
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persist();
    };

    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      persist();
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [emailAccountId, cache]);

  return null;
}

// Dev-only config to handle transient 404s during HMR
function getDevOnlySWRConfig() {
  if (process.env.NODE_ENV !== "development") return {};

  return {
    keepPreviousData: true,
    onErrorRetry: (
      error: Error & { status?: number },
      _key: string,
      _config: unknown,
      revalidate: (opts: { retryCount: number }) => void,
      { retryCount }: { retryCount: number },
    ) => {
      const delayMs = getDevSWRErrorRetryMs(error, retryCount);
      if (delayMs == null) return;
      setTimeout(() => revalidate({ retryCount }), delayMs);
    },
  };
}

function shouldRevalidateLiveKeyOnEmptyAccountId(key: unknown) {
  const path = Array.isArray(key) ? key[0] : key;
  if (typeof path !== "string") return true;
  return !(PERSISTED_SWR_KEYS as readonly string[]).includes(path);
}
