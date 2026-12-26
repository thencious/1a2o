"use client";

import { useId, useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getTodoPreferencesAction,
  saveTodoPreferencesAction,
} from "@/utils/actions/todo";
import { getActionErrorMessage } from "@/utils/error";
import type { MonthCalendar } from "@/utils/calendar/month-types";

async function readPreferences() {
  const result = await getTodoPreferencesAction();
  if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
  return result.data;
}

type CalendarMode = "ask" | "default" | "off";
type CalendarTarget = Pick<MonthCalendar, "connectionId" | "calendarId">;
const field = "ui-field h-9 w-full";

export function TaskPreferences() {
  const topicId = useId();
  const tokenId = useId();
  const { data, error, mutate } = useSWR(
    "task-settings-preferences",
    readPreferences,
  );
  const { data: catalog } = useSWR<{ calendars: MonthCalendar[] }>(
    "/api/user/calendar/catalog",
  );
  const [mode, setMode] = useState<CalendarMode>();
  const [target, setTarget] = useState<CalendarTarget>();
  const [topic, setTopic] = useState<string>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  if (!data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {error ? (
          <>
            Could not load task preferences.{" "}
            <Button variant="link" onClick={() => mutate()}>
              Retry
            </Button>
          </>
        ) : (
          "Loading task preferences…"
        )}
      </p>
    );
  const calendarMode = mode ?? data.calendarMode ?? "ask";
  const selected = target ?? data.defaultCalendar;
  const calendars = (catalog?.calendars ?? []).filter((item) => item.writable);
  const selectedKey = calendars.find(
    (item) =>
      item.connectionId === selected?.connectionId &&
      item.calendarId === selected?.calendarId,
  )?.id;
  const changed =
    mode !== undefined ||
    target !== undefined ||
    topic !== undefined ||
    Boolean(token);
  return (
    <form
      className="space-y-3 rounded-lg border bg-card p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!changed || busy) return;
        setBusy(true);
        setNotice("");
        try {
          const result = await saveTodoPreferencesAction({
            calendarMode: mode,
            defaultCalendar: target,
            ntfyTopic: topic?.trim(),
            ntfyToken: token || undefined,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
          if (!result?.data)
            throw new Error(getActionErrorMessage(result ?? {}));
          const saved = await mutate();
          if (saved && typeof BroadcastChannel !== "undefined") {
            const channel = new BroadcastChannel("zenro-note-task-transfer");
            channel.postMessage({
              workspace: "task-preferences",
              preferences: {
                calendarMode: saved.calendarMode,
                defaultCalendar: saved.defaultCalendar,
                ntfyTopic: saved.ntfyTopic,
                ntfyTokenConfigured: saved.ntfyTokenConfigured,
              },
            });
            channel.close();
          }
          setMode(undefined);
          setTarget(undefined);
          setTopic(undefined);
          setToken("");
          setNotice("Preferences saved.");
        } catch (error) {
          setNotice(
            error instanceof Error
              ? error.message
              : "Could not save task preferences.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="font-semibold">Deadlines and alerts</h2>
      <fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="grid content-start gap-1.5">
          Task calendar
          <select
            className={field}
            value={calendarMode}
            onChange={(event) => setMode(event.target.value as CalendarMode)}
          >
            <option value="ask">Choose for each task</option>
            <option value="default">Use a default calendar</option>
            <option value="off">Keep tasks off calendar</option>
          </select>
        </label>
        {calendarMode === "default" && (
          <label className="grid gap-1.5">
            Default task calendar
            <select
              className={field}
              value={selectedKey ?? ""}
              required={mode === "default" || target !== undefined}
              onChange={(event) => {
                const item = calendars.find(
                  (calendar) => calendar.id === event.target.value,
                );
                if (item)
                  setTarget({
                    connectionId: item.connectionId,
                    calendarId: item.calendarId,
                  });
              }}
            >
              <option value="">
                {selected && !selectedKey
                  ? "Selected calendar unavailable"
                  : "Choose calendar"}
              </option>
              {calendars.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.accountEmail})
                </option>
              ))}
            </select>
          </label>
        )}
        <label htmlFor={topicId} className="grid gap-1.5 sm:col-start-1">
          Phone alerts · ntfy topic URL
          <Input
            id={topicId}
            type="url"
            placeholder="https://ntfy.sh/your-topic"
            value={topic ?? data.ntfyTopic ?? ""}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <label htmlFor={tokenId} className="grid gap-1.5">
          ntfy access token
          <Input
            id={tokenId}
            type="password"
            autoComplete="off"
            value={token}
            placeholder={
              data.ntfyTokenConfigured
                ? "Saved · leave blank to keep"
                : "Optional"
            }
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || !changed}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {notice}
        </span>
      </div>
    </form>
  );
}
