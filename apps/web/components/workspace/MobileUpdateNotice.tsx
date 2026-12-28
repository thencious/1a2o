"use client";

import { useState } from "react";
import useSWR from "swr";
import { type PhoneVersions, phoneUpdate } from "@/utils/mobile-pairing/update";
import { PhoneUpdate } from "./PhoneUpdate";

export function MobileUpdateNotice({ release }: { release: string | null }) {
  const [saving, setSaving] = useState("");
  const { data } = useSWR<PhoneVersions>(
    "/api/mobile/update",
    async (url) => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        throw Object.assign(new Error("Update check unavailable"), {
          status: response.status,
        });
      }
      return response.json();
    },
    {
      revalidateOnFocus: true,
      refreshInterval: 60_000,
      // A hot swap can briefly make the paired server unreachable.
      shouldRetryOnError: (error) => !error.status || error.status >= 500,
      errorRetryInterval: 5000,
      errorRetryCount: 4,
    },
  );
  const offer = data && phoneUpdate(navigator.userAgent, release, data);
  if (!offer) return null;

  return (
    <PhoneUpdate
      id={offer.id}
      label={
        saving === offer.id ? "Save and open the APK to update" : undefined
      }
      onApply={() => {
        if (offer.type === "reload") return window.location.reload();
        if (offer.type === "download") setSaving(offer.id);
        window.location.assign(offer.url);
      }}
    />
  );
}
