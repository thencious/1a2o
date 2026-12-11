"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { connectBeeperAction } from "@/utils/actions/beeper";
import { getActionErrorMessage } from "@/utils/error";

export function BeeperConnectionForm({
  linked,
  onConnected,
}: {
  linked: boolean;
  onConnected: () => void;
}) {
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !token.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await connectBeeperAction({ token: token.trim() });
      if (!result?.data?.connected)
        throw new Error(getActionErrorMessage(result ?? {}));
      setToken("");
      setSaved(true);
      setEditing(false);
      onConnected();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not connect to Beeper Desktop.",
      );
    } finally {
      setBusy(false);
    }
  }

  if ((linked || saved) && !editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          Beeper is linked. Manage your chat accounts in Beeper Desktop.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEditing(true)}
        >
          Replace access token
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={connect} className="space-y-3">
      <ol className="list-outside list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          Open Beeper Desktop on the computer running 1a2o. Add any chat
          accounts you want to manage there.
        </li>
        <li>
          In Beeper, open <strong>Settings → Integrations</strong> and enable
          the Desktop API.
        </li>
        <li>
          Choose <strong>+</strong> next to{" "}
          <strong>Approved connections</strong>, create a token for 1a2o, and
          paste it below.
        </li>
      </ol>
      <label className="block space-y-1 text-sm">
        <span>Beeper access token</span>
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || !token.trim()}>
          {busy
            ? "Connecting…"
            : editing
              ? "Update connection"
              : "Connect Beeper"}
        </Button>
        {editing && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setToken("");
              setError("");
              setEditing(false);
            }}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
