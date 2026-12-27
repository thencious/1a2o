"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import useSWR from "swr";
import { Copy, QrCode, Smartphone, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";

const endpoint = "/api/user/agents/phone";
type Invitation = { id: string; link: string; expires: number };
type Status = {
  configured: boolean;
  invitation?: { id: string; online: boolean };
  devices?: {
    id: string;
    name: string;
    online: boolean;
    active: boolean;
    controls?: boolean;
    confirmed: boolean;
    created: number;
  }[];
};

async function control<T>(method = "GET", id?: string): Promise<T> {
  const response = await fetch(endpoint, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: id ? JSON.stringify({ id }) : undefined,
  });
  if (!response.ok)
    throw new Error(
      response.status === 403
        ? "Open this setting from the owner’s account on the PC."
        : "Can’t reach the phone service on this PC. Reopen 1a2o and retry.",
    );
  return response.json();
}

export function PhoneAgentsSettings() {
  const [invite, setInvite] = useState<Invitation>();
  const [now, setNow] = useState(Date.now());
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [imported, setImported] = useState<{ url: string; contents: string }>();
  const { data, error, mutate } = useSWR<Status>(
    endpoint,
    () => control<Status>(),
    {
      refreshInterval: invite ? 2000 : 15_000,
      shouldRetryOnError: false,
    },
  );
  const device = data?.devices?.find((row) => row.id === invite?.id);
  const valid = invite && now < invite.expires;
  const connected =
    valid && data?.invitation?.id === invite.id && data.invitation.online;

  useEffect(() => {
    if (!invite) return;
    if (device?.confirmed) {
      setNotice(`${device.name} connected.`);
      setInvite(undefined);
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [invite, device?.confirmed, device?.name]);
  useEffect(() => {
    let active = true;
    setQr("");
    if (connected && invite)
      import("qrcode")
        .then((module) =>
          module.default.toDataURL(invite.link, { scale: 3, margin: 4 }),
        )
        .then((url) => {
          if (active) setQr(url);
        })
        .catch(() => {
          if (active) setNotice("Use Copy link to pair this phone.");
        });
    return () => {
      active = false;
    };
  }, [connected, invite]);

  async function change(id?: string) {
    setBusy(true);
    setNotice("");
    try {
      if (id) {
        await control("DELETE", id);
        if (id === invite?.id) setInvite(undefined);
      } else {
        const invitation = await control<Invitation>("POST");
        setNow(Date.now());
        setInvite(invitation);
      }
      await mutate();
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Could not update phone access.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function readInvite(file?: File) {
    if (!file) return;
    setNotice("");
    try {
      if (file.size > 2048) throw new Error("Invitation too large.");
      const contents = await file.text();
      const target = new URL(JSON.parse(contents).url);
      if (target.protocol !== "wss:") throw new Error("Secure relay required.");
      setImported({ url: target.host, contents });
    } catch {
      setNotice(
        "Choose the relay invitation file provided by your administrator.",
      );
    }
  }
  async function activate() {
    if (!imported) return;
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: imported.contents,
      });
      if (!response.ok) throw new Error("Relay verification failed.");
      setImported(undefined);
      setNotice("Relay verified. Choose Pair phone to connect Android.");
      await new Promise((resolve) => setTimeout(resolve, 750));
      await mutate();
    } catch {
      setNotice(
        "Couldn’t verify this invitation. Check the file and your connection.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-medium">
          <Smartphone className="size-4" />
          Agents on Android
        </h2>
        {data?.configured && !valid && (
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={busy || (data.devices?.length ?? 0) >= 8}
            onClick={() => change()}
          >
            <QrCode className="size-4" />
            Pair phone
          </Button>
        )}
      </div>
      <p className="max-w-prose text-muted-foreground">
        A paired phone can open saved conversations, start and close agents,
        answer requests and manage scheduled calls with this PC’s permissions.
        Keep the computer awake and online. You can close the 1a2o window.
      </p>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p>Checking phone access…</p>
      ) : !data.configured ? (
        <div className="space-y-3">
          <p className="max-w-prose text-muted-foreground">
            To use Agents away from home, connect this PC to your 1a2o relay.
            Import the private invitation from the person who set up the relay.
          </p>
          {imported ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="break-all">Connect to {imported.url}?</span>
              <Button size="sm" disabled={busy} onClick={activate}>
                Connect relay
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setImported(undefined)}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <label className="relative inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 font-medium hover:bg-muted focus-within:ring-2">
              Import relay invitation
              <input
                type="file"
                accept="application/json,.json"
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                onChange={(event) => {
                  readInvite(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
          )}
        </div>
      ) : null}
      {invite && valid && (
        <div className="flex flex-wrap items-center gap-5">
          {qr && connected && (
            <Image
              src={qr}
              alt="One-use code for pairing Agents"
              width={330}
              height={330}
              unoptimized
              className="h-auto w-auto max-w-full rounded-lg [image-rendering:pixelated]"
            />
          )}
          <div className="max-w-sm space-y-3">
            {device ? (
              <p>Waiting for {device.name} to finish pairing…</p>
            ) : connected ? (
              <>
                <p>
                  On your phone, open{" "}
                  <strong>1a2o → Agents → Scan QR code</strong>.
                </p>
                <p className="text-xs text-muted-foreground">
                  Keep this code private. Expires in{" "}
                  {Math.ceil((invite.expires - now) / 60_000)} min.
                </p>
              </>
            ) : (
              <p>Connecting to the relay…</p>
            )}
            {connected && (
              <Button
                size="sm"
                className="gap-1.5"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(invite.link);
                    setNotice("Pairing link copied.");
                  } catch {
                    setNotice(
                      "Could not copy the link. Scan the code instead.",
                    );
                  }
                }}
              >
                <Copy className="size-4" />
                Copy link
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => change(invite.id)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {invite && !valid && (
        <p>Code expired. Choose Pair phone for a new one.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {data?.devices
        ?.filter((row) => row.confirmed)
        .map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{row.name}</p>
              <p className="text-xs text-muted-foreground">
                {row.active
                  ? "Connected"
                  : row.online
                    ? "Paired"
                    : "Relay offline"}{" "}
                · {new Date(row.created).toLocaleDateString()}
              </p>
            </div>
            {row.controls === false && (
              <ConfirmDialog
                title={`Enable full controls for ${row.name}?`}
                description="This phone will be able to open saved chats, manage panels and schedules and respond to Codex requests. Update the Android app and reconnect after enabling."
                confirmText="Enable full controls"
                trigger={
                  <Button size="sm" variant="secondary" disabled={busy}>
                    Enable full controls
                  </Button>
                }
                onConfirm={async () => {
                  setBusy(true);
                  try {
                    await control("PATCH", row.id);
                    await mutate();
                    setNotice(`Reconnect ${row.name} to use full controls.`);
                  } catch {
                    setNotice("Couldn’t enable full controls. Try again.");
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            )}
            <ConfirmDialog
              title={`Disconnect ${row.name}?`}
              description="This phone will need a new code to use Agents. Running tasks will continue on the computer."
              confirmText="Disconnect"
              trigger={
                <Button variant="ghost" size="sm" className="gap-1.5">
                  <Unplug className="size-4" />
                  Disconnect
                </Button>
              }
              onConfirm={() => change(row.id)}
            />
          </div>
        ))}
    </section>
  );
}
