import { command } from "./agent-command";

import type { ModelChoice } from "./agent-schedules";

type Snapshot = { text?: string; choice?: ModelChoice; error?: string };

// A prompt can move between the compact and full editors while a save is in
// flight. Both views own the same draft and serialized writes for that call.
export class SchedulePrompt {
  private state: Snapshot = {};
  private readonly listeners = new Set<() => void>();
  private tail = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private renewal?: ReturnType<typeof setInterval>;
  private pending?: {
    text?: string;
    choice?: ModelChoice;
    saved: Promise<void>;
  };
  private readonly target: { id: string; taskId: string };
  private readonly refresh: () => Promise<unknown>;

  constructor(
    target: { id: string; taskId: string },
    refresh: () => Promise<unknown>,
  ) {
    this.target = target;
    this.refresh = refresh;
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(state: Snapshot) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private enqueue(job: () => Promise<void>) {
    const next = this.tail.then(job);
    this.tail = next.catch((error) => {
      this.publish({
        ...this.state,
        error:
          error instanceof Error
            ? error.message
            : "Could not update the schedule.",
      });
    });
    return next;
  }

  begin = () => {
    if (this.renewal) return;
    const renew = () =>
      this.enqueue(async () => {
        await command({ ...this.target, op: "editing", active: true });
      });
    renew();
    this.renewal = setInterval(renew, 30_000);
  };

  update(text: string) {
    this.publish({ text, choice: this.state.choice });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }

  choose(choice: ModelChoice) {
    this.publish({ text: this.state.text, choice });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 120);
  }

  flush() {
    clearTimeout(this.timer);
    const { text, choice } = this.state;
    if (text === undefined && !choice) return this.tail;
    if (
      this.pending &&
      text === this.pending.text &&
      choice === this.pending.choice
    )
      return this.pending.saved;
    const operation = this.enqueue(async () => {
      try {
        const saved = await command({
          ...this.target,
          op: "edit_schedule",
          settings: {
            ...choice,
            ...(text !== undefined ? { message: text } : {}),
          },
        });
        if (!saved) throw new Error("This schedule is no longer available.");
        await this.refresh();
        if (
          this.state.text === text &&
          this.state.choice === choice &&
          this.pending?.saved === operation
        )
          this.publish({});
      } finally {
        if (this.pending?.saved === operation) this.pending = undefined;
      }
    });
    this.pending = { text, choice, saved: operation };
    return operation;
  }

  end = () => {
    const flushed = this.flush();
    if (!this.renewal) return flushed;
    clearInterval(this.renewal);
    this.renewal = undefined;
    return this.enqueue(async () => {
      await command({ ...this.target, op: "editing", active: false });
    });
  };
}
