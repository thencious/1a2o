"""Weekly scheduling policies for the Agents queue, independent of UI lifetime."""
from dataclasses import dataclass
import math
import time
import uuid


def validate_weekly(delay):
    if not isinstance(delay, dict) or delay.get("kind") != "weekly":
        raise ValueError("Choose a valid schedule.")
    hours = delay.get("windowHours")
    threshold = delay.get("minRemaining")
    if type(hours) is not int or not 1 <= hours <= 168:
        raise ValueError("Choose a window of 1 to 168 hours.")
    if type(threshold) is not int or not 0 <= threshold < 100:
        raise ValueError("Choose a remaining allowance of 0 to 99%.")
    return {"kind": "weekly", "windowHours": hours, "minRemaining": threshold}


def is_weekly(task):
    # Each queue entry stores either a duration string or a structured delay.
    # Never turn an unrecognized policy into an ordinary timed call.
    return isinstance(task.delay, dict)


@dataclass(frozen=True)
class WeeklyLimits:
    resets_at: float
    remaining: float
    checked_at: float
    limited_until: float | None = None

    @classmethod
    def read(cls, result, now):
        bucket = (result.get("rateLimitsByLimitId") or {}).get("codex") or result.get("rateLimits") or {}
        weekly, limited_until = None, None
        for key in ("primary", "secondary"):
            window = bucket.get(key) or {}
            duration = window.get("windowDurationMins")
            if duration not in (300, 10080):
                continue
            try:
                reset = float(window["resetsAt"])
                used = float(window["usedPercent"])
            except (KeyError, TypeError, ValueError):
                continue
            if not math.isfinite(reset) or reset <= now or not 0 <= used <= 100:
                continue
            if duration == 10080:
                weekly = reset, 100 - used
            elif used == 100:
                limited_until = reset
        return cls(*weekly, now, limited_until) if weekly else None

    def fresh(self, now):
        return 0 <= now - self.checked_at <= 90 and now < self.resets_at

    def public(self, now):
        if not self.fresh(now):
            return None
        return {"resetsAt": self.resets_at, "remainingPercent": self.remaining,
                "limitedUntil": self.limited_until}


def waiting_for(delay, limits, now):
    try:
        policy = validate_weekly(delay)
    except ValueError:
        return "invalid"
    if not limits or not limits.fresh(now):
        return "limits"
    if now < limits.resets_at - policy["windowHours"] * 3600:
        return "window"
    if limits.remaining <= policy["minRemaining"]:
        return "allowance"
    if limits.limited_until:
        return "shortLimit" if limits.limited_until > now else "limits"
    return None


def schedule_weekly(scheduler, task, delay):
    previous = vars(task).copy()
    task.delay = validate_weekly(delay)
    task.default_timer, task.default_due = False, None
    task.due, task.remaining = None, 0
    task.status = "paused" if task.status == "paused" else "scheduled"
    task.delivery_id = str(uuid.uuid4())
    task.retry_at, task.turn_id, task.error = 0, "", ""
    try:
        scheduler.save()
    except OSError:
        vars(task).update(previous)
        raise


class ScheduleGate:
    def __init__(self, clock=time.time):
        self.clock = clock
        self.limits = None
        self.last_claim = None
        self.holds = {}
        self.previews = {}

    def editing(self, scheduler, task_id, active):
        # A lost browser must not hold a job indefinitely.
        if active:
            scheduler.editing.add(task_id)
            self.holds[task_id] = self.clock() + 90
        else:
            scheduler.editing.discard(task_id)
            self.holds.pop(task_id, None)

    def tick(self, scheduler):
        now = self.clock()
        for task_id, expires in list(self.holds.items()):
            if expires <= now:
                self.editing(scheduler, task_id, False)

        # Older builds persisted empty editor slots, including weekly and
        # paused ones. Retire them before they can block another delivery.
        blank = {task.id for task in scheduler.tasks
                 if task.status in {"draft", "scheduled", "paused"} and not task.message.strip()}
        if blank:
            previous = scheduler.tasks[:]
            scheduler.tasks[:] = [task for task in previous if task.id not in blank]
            try:
                scheduler.save()
            except OSError:
                scheduler.tasks[:] = previous
                raise
            for task_id in blank:
                self.editing(scheduler, task_id, False)

        # Only expose an eligible task to the timer's per-chat FIFO. A waiting
        # policy has no deadline and cannot block a regular call in that chat.
        limits = self.limits
        candidate = None
        busy = {task.queue_key for task in scheduler.tasks if task.status in {"running", "resuming"}}
        for task in scheduler.tasks:
            if task.status != "scheduled" or not is_weekly(task):
                continue
            task.due = None
            if (candidate is None and limits and self.last_claim != limits.checked_at
                    and task.id not in scheduler.editing and task.retry_at <= now
                    and task.queue_key not in busy and task.message.strip()
                    and not waiting_for(task.delay, limits, now)):
                if error := scheduler.readiness_error(task):
                    task.error = error
                    continue
                candidate = task
                task.due = now
        try:
            scheduler.tick()
        finally:
            if candidate:
                # Give the next job a fresh quota reading, even for different chats.
                if candidate.status == "running":
                    self.last_claim = limits.checked_at
                candidate.due = None
