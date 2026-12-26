"use client";
import { useState } from "react";
import { X } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toastSuccess } from "@/components/Toast";
import { MonthEventEditor } from "../calendars/MonthEventEditor";
import type { MonthCalendar } from "@/utils/calendar/month-types";
import type {
  MessageInviteResult,
  PreparedMessageInvite,
} from "@/utils/messages/invite";
import type { SaveMonthEvent } from "@/utils/actions/calendar-month.validation";
import { generalInviteDraft } from "@/utils/calendar/invite-link";

export function MessageInvitation({
  invite,
  onDraft,
  onDismiss,
}: {
  invite: MessageInviteResult;
  onDraft: (message: string) => void;
  onDismiss: () => void;
}) {
  const [review, setReview] = useState(false);
  const missing = invite.kind === "email_request";
  function insertDraft(message: string) {
    onDraft(message);
    onDismiss();
  }
  if (review && invite.proposal)
    return (
      <MessageInviteDialog
        proposal={invite.proposal}
        onLink={missing ? insertDraft : undefined}
        onClose={() => setReview(false)}
        onDone={onDismiss}
      />
    );
  return (
    <div
      role="status"
      className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
    >
      {missing && (
        <span className="mr-1">
          {invite.proposal
            ? "Email not found. Prepare a general invite link instead?"
            : "Email not found."}
        </span>
      )}
      {invite.proposal && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setReview(true)}
        >
          {missing ? "Prepare link" : "Review invitation"}
        </Button>
      )}
      {missing && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => insertDraft(invite.text)}
        >
          Ask for email
        </Button>
      )}
      <button
        type="button"
        aria-label="Dismiss invitation"
        title="Dismiss"
        className="ml-auto grid size-7 shrink-0 place-items-center rounded hover:bg-muted"
        onClick={onDismiss}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function MessageInviteDialog({
  proposal,
  onClose,
  onDone,
  onLink,
}: {
  proposal: PreparedMessageInvite;
  onClose: () => void;
  onDone: () => void;
  onLink?: (text: string) => void;
}) {
  const [pending, setPending] = useState<{
    event: SaveMonthEvent;
    id: string;
  }>();
  const { mutate: mutateAll } = useSWRConfig();
  const refreshCalendars = () =>
    mutateAll((key) =>
      Boolean(
        key &&
          typeof key === "object" &&
          "url" in key &&
          typeof key.url === "string" &&
          key.url.startsWith("/api/user/calendar/month"),
      ),
    );
  const { data, error, mutate } = useSWR<{ calendars: MonthCalendar[] }>(
    "/api/user/calendar/catalog",
  );
  if (pending && onLink)
    return (
      <PendingMeetingLink
        event={pending.event}
        eventId={pending.id}
        onLink={onLink}
        onClose={onDone}
      />
    );
  if (!data?.calendars.some((calendar) => calendar.writable))
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent>
          <DialogTitle>Meeting invitation</DialogTitle>
          <DialogDescription>
            {error
              ? "Could not load calendars. Your invitation has not been sent."
              : data
                ? "Connect a calendar with editing permission in Settings → Calendars to save this event."
                : "Loading your calendars…"}
          </DialogDescription>
          {error && <Button onClick={() => mutate()}>Retry</Button>}
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    );
  return (
    <MonthEventEditor
      calendars={data.calendars}
      day={proposal.start ? new Date(proposal.start) : new Date()}
      draft={proposal}
      onClose={onClose}
      onCopy={() => {}}
      onLinkSaved={
        onLink
          ? (event, saved) => {
              refreshCalendars();
              const draft = generalInviteDraft(event, saved.conferenceUrl);
              if (draft) onLink(draft);
              else setPending({ event, id: saved.id });
            }
          : undefined
      }
      onSaved={() => {
        onDone();
        toastSuccess({
          description:
            "Calendar invitation created and sent to the listed guests.",
        });
        refreshCalendars();
      }}
    />
  );
}

function PendingMeetingLink({
  event,
  eventId,
  onLink,
  onClose,
}: {
  event: SaveMonthEvent;
  eventId: string;
  onLink: (draft: string) => void;
  onClose: () => void;
}) {
  const query = new URLSearchParams({
    connectionId: event.connectionId,
    calendarId: event.calendarId,
    eventId,
  });
  const [checks, setChecks] = useState(0);
  const { isValidating, error, mutate } = useSWR<{
    conferenceUrl: string | null;
  }>(`/api/user/calendar/conference?${query}`, {
    dedupingInterval: 0,
    revalidateOnFocus: false,
    shouldRetryOnError: false,
    refreshInterval: checks < 3 ? 1500 : 0,
    onSuccess(data) {
      const draft = generalInviteDraft(event, data.conferenceUrl ?? undefined);
      if (draft) onLink(draft);
      else setChecks((count) => count + 1);
    },
  });
  const waiting = isValidating || (!error && checks < 3);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>Event saved</DialogTitle>
        <DialogDescription role="status">
          {waiting
            ? "Waiting for the meeting link…"
            : "The meeting link isn’t available yet. Retry checks the saved event without creating another one."}
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {!waiting && <Button onClick={() => mutate()}>Retry</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
