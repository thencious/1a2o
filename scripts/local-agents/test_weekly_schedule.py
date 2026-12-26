import json
import os
import time
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from weekly_schedule import ScheduleGate, WeeklyLimits, schedule_weekly, validate_weekly, waiting_for

NOW = 1_790_000_000
DELAY = {"kind": "weekly", "windowHours": 24, "minRemaining": 10}
DAY = 86400


def report(used=89, reset=NOW + DAY):
    return {"rateLimits": {
        "primary": {"windowDurationMins": 300, "resetsAt": NOW + 60, "usedPercent": 1},
        "secondary": {"windowDurationMins": 10080, "resetsAt": reset, "usedPercent": used},
    }}


class WeeklyWindowTests(unittest.TestCase):
    def test_strict_threshold_and_inclusive_window(self):
        for used, seconds, reason in [(89, DAY + 1, "window"), (89, DAY, None),
                                      (90, DAY, "allowance"), (91, 1, "allowance"),
                                      (89, 0, "limits")]:
            with self.subTest(used=used, seconds=seconds):
                limits = WeeklyLimits.read(report(used, NOW + seconds), NOW)
                self.assertEqual(waiting_for(DELAY, limits, NOW), reason)

    def test_both_parameters_and_weekly_primary(self):
        custom = dict(DELAY, windowHours=8, minRemaining=35)
        weekly = report(66, NOW + 8 * 3600)["rateLimits"]["secondary"]
        limits = WeeklyLimits.read({"rateLimitsByLimitId": {"codex": {"primary": weekly}}}, NOW)
        self.assertEqual(waiting_for(custom, limits, NOW), "allowance")
        self.assertEqual(waiting_for(dict(custom, minRemaining=33), limits, NOW), None)
        self.assertEqual(waiting_for(dict(custom, windowHours=7), limits, NOW), "window")

    def test_short_window_is_never_used_as_the_weekly_reset(self):
        data = report()
        data["rateLimits"]["primary"]["usedPercent"] = 100
        limits = WeeklyLimits.read(data, NOW)
        self.assertEqual(waiting_for(DELAY, limits, NOW), "shortLimit")
        self.assertEqual(waiting_for(DELAY, limits, NOW + 61), "limits")
        del data["rateLimits"]["secondary"]
        self.assertIsNone(WeeklyLimits.read(data, NOW))

    def test_offline_missing_and_stale_reports_wait(self):
        limits = WeeklyLimits.read(report(), NOW)
        self.assertEqual(waiting_for(DELAY, None, NOW), "limits")
        self.assertEqual(waiting_for(DELAY, limits, NOW + 91), "limits")
        for invalid in [None, -1, 101, float("nan")]:
            self.assertIsNone(WeeklyLimits.read(report(invalid), NOW))
        data = report()
        del data["rateLimits"]["secondary"]["usedPercent"]
        self.assertIsNone(WeeklyLimits.read(data, NOW))

    def test_policy_validation(self):
        for invalid in [dict(DELAY, windowHours=0), dict(DELAY, windowHours=169),
                        dict(DELAY, minRemaining=100), dict(DELAY, minRemaining=-1),
                        dict(DELAY, minRemaining=False), {}]:
            with self.assertRaises(ValueError):
                validate_weekly(invalid)
            self.assertEqual(waiting_for(invalid, None, NOW), "invalid")

    def test_busy_panel_and_unavailable_folder_do_not_block_another_chat(self):
        gate = ScheduleGate(lambda: NOW)
        gate.limits = WeeklyLimits.read(report(), NOW)
        def queued(name):
            return SimpleNamespace(id=name, queue_key=name, status="scheduled", delay=DELAY,
                                   due=None, retry_at=0, message=name)
        first, missing, ready = queued("busy"), queued("missing"), queued("ready")
        running = SimpleNamespace(queue_key="busy", status="running")
        claimed = []
        def tick():
            claimed.extend(task.id for task in (first, missing, ready) if task.due is not None)
        scheduler = SimpleNamespace(tasks=[running, first, missing, ready], editing=set(), tick=tick,
                                    readiness_error=lambda task: "Missing folder" if task is missing else "")
        gate.tick(scheduler)
        self.assertEqual(claimed, ["ready"])
        self.assertEqual(missing.error, "Missing folder")

    def test_only_one_claim_per_reading_and_edit_lease_expires(self):
        now = NOW
        gate = ScheduleGate(lambda: now)
        def task(name):
            return SimpleNamespace(id=name, queue_key=name, status="scheduled", delay=DELAY, due=None, retry_at=0, message=name)

        a, b = task("one"), task("two")
        def claim():
            for item in [a, b]:
                if item.due is not None:
                    item.status = "running"
        scheduler = SimpleNamespace(tasks=[a, b], editing=set(), tick=claim, readiness_error=lambda _: "")
        gate.limits = WeeklyLimits.read(report(), now)
        gate.editing(scheduler, a.id, True)
        gate.tick(scheduler)
        gate.editing(scheduler, a.id, False)
        gate.tick(scheduler)
        self.assertEqual((a.status, b.status), ("scheduled", "running"))
        gate.editing(scheduler, a.id, True)
        now += 91
        gate.limits = WeeklyLimits.read(report(), now)
        gate.tick(scheduler)
        self.assertEqual(a.status, "running")


@unittest.skipUnless(os.environ.get("LOCAL_AGENTS_TIMER_ROOT"), "Requires local Codex Task Timer")
class DurableQueueTests(unittest.TestCase):
    def test_bridge_configure_pause_change_and_cancel_without_sending(self):
        with TemporaryDirectory() as root, patch.dict(os.environ, {
            "LOCAL_AGENTS_DATA": root, "LOCAL_AGENTS_CODEX_PATH": "unused",
        }):
            import timer_bridge as bridge
            timer = bridge.Scheduler(bridge.Store(Path(root)), "unused")
            gate = ScheduleGate()
            with patch.object(bridge, "scheduler", timer), patch.object(bridge, "gate", gate):
                initial = bridge.handle("timer", {"cwd": root, "chat_id": "one", "delay": "1:30"})
                target = {"taskId": initial["id"]}
                bridge.handle("editing", {**target, "active": True})
                bridge.handle("edit", {**target, "message": "Review"})
                bridge.handle("timer", {**target, "delay": DELAY})
                gate.tick(timer)
                state = bridge.handle("state", {})[0]
                self.assertEqual(state["message"], "Review")
                self.assertEqual(state["delay"], DELAY)
                self.assertIsNone(state["due"])
                self.assertEqual(state["waitingFor"], "limits")
                self.assertEqual(bridge.handle("pause", target)["status"], "paused")
                changed = dict(DELAY, minRemaining=40)
                self.assertEqual(bridge.handle("timer", {**target, "delay": changed})["status"], "paused")
                self.assertEqual(bridge.handle("pause", target)["status"], "scheduled")
                self.assertEqual(bridge.handle("timer", {**target, "delay": "1:05"})["delay"], "1:05")
                again = bridge.handle("timer", {**target, "delay": changed})
                self.assertEqual(again["delay"], changed)
                self.assertEqual(bridge.handle("cancel", target)["status"], "cancelled")
                self.assertFalse(timer.editing)
                added = bridge.handle("timer", {"cwd": root, "chat_id": "one", "message": "Review", "due": time.time()+3600})
                self.assertEqual(added["message"], "")
                with self.assertRaisesRegex(ValueError, "1 to 168"):
                    bridge.handle("timer", {"cwd": root, "delay": dict(DELAY, windowHours=170)})
                self.assertEqual([call.id for call in timer.tasks], [initial["id"]])
                self.assertIn(added["id"], gate.previews)

    def test_timer_follows_panel_when_open_or_resumed_and_preserves_manual_overrides(self):
        with TemporaryDirectory() as root, patch.dict(os.environ, {
            "LOCAL_AGENTS_DATA": root, "LOCAL_AGENTS_CODEX_PATH": "unused",
        }):
            import timer_bridge as bridge
            from schedule_defaults import ScheduleDefaults
            store = bridge.Store(Path(root) / "queue")
            timer = bridge.Scheduler(store, "unused")
            file = Path(root) / "panels.json"
            defaults = ScheduleDefaults(None, file)
            with patch.object(bridge, "scheduler", timer), patch.object(bridge, "schedule_defaults", defaults), \
                    patch.object(bridge, "ProxyClient") as client, \
                    patch.object(bridge, "deliver_to_open_chat", return_value=(0, "")) as deliver, \
                    patch.object(timer, "_run", return_value=(0, "")) as resume:
                initial = bridge.handle("timer", {"chat_id": "same", "cwd": root, "model": "old",
                                                  "effort": "high", "message": "Example", "delay": "1:00"})
                self.assertEqual((initial["model"], initial["effort"]), ("", "Default"))
                panel = {"taskIds": [initial["id"]], "chat_id": "same", "model": "new", "effort": "medium"}
                file.write_text(json.dumps([panel]), encoding="utf-8")
                self.assertEqual(bridge.handle("state", {})[0]["inherited"], {"model":"new","effort":"medium"})
                call = timer.tasks[0]
                client.return_value.request.return_value = {"thread":{"status":{"type":"idle"},"model":"stale"}}
                bridge.run_task(call)
                sent = deliver.call_args.args[1]
                self.assertEqual((sent.model, sent.effort), ("new", "medium"))
                file.write_text(json.dumps([dict(panel, effort="high")]), encoding="utf-8")
                client.return_value.request.return_value = {"thread":{"status":{"type":"notLoaded"}}}
                bridge.run_task(call)
                resumed = resume.call_args.args[0]
                self.assertEqual((resumed.model, resumed.effort), ("new", "high"))
                self.assertEqual((call.model, call.effort), ("", "Default"))
                bridge.handle("edit", {"taskId":call.id,"model":"fixed","effort":"low"})
                bridge.handle("timer", {"taskId":call.id, "delay":"2:00"})
                bridge.run_task(call)
                fixed = resume.call_args.args[0]
                self.assertEqual((fixed.model, fixed.effort), ("fixed", "low"))
                saved = store.load()[0]
                self.assertEqual((saved.model, saved.effort), ("fixed", "low"))

    def test_new_quota_reading_can_block_delivery_after_claim(self):
        with TemporaryDirectory() as root, patch.dict(os.environ, {
            "LOCAL_AGENTS_DATA": root, "LOCAL_AGENTS_CODEX_PATH": "unused",
        }):
            import timer_bridge as bridge
            task = bridge.Task(cwd=root, chat_id="fake", message="Example", delay=DELAY)
            reset = time.time() + 3600
            gate = ScheduleGate()
            gate.limits = WeeklyLimits.read(report(50, reset), time.time())
            with patch.object(bridge, "ProxyClient") as proxy, patch.object(bridge, "gate", gate), \
                    patch.object(bridge, "read_rate_limits") as read, \
                    patch.object(bridge, "deliver_to_open_chat", return_value=(0, "")) as deliver:
                proxy.return_value.request.return_value = {"thread": {"status": {"type": "idle"}}}
                read.return_value = report(90, reset)
                self.assertEqual(bridge.run_task(task)[0], -2)
                read.side_effect = TimeoutError()
                self.assertEqual(bridge.run_task(task)[0], -2)
                deliver.assert_not_called()
                read.side_effect = None
                read.return_value = report(89, reset)
                self.assertEqual(bridge.run_task(task)[0], 0)
                deliver.assert_called_once()

    def test_restart_and_regular_timers_in_same_chat(self):
        sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
        try:
            from core import Task, Scheduler, Store
        finally:
            sys.path.pop(0)
        with TemporaryDirectory() as root:
            now = NOW
            store = Store(Path(root))
            delivered = []
            def run(task):
                delivered.append(task.message)
                return 0, ""
            def restart():
                return Scheduler(store, "unused", clock=lambda: now, runner=run)
            def drain():
                result = scheduler.completions.get(timeout=3)
                scheduler.completions.put(result)
                gate.tick(scheduler)

            scheduler = restart()
            weekly = Task(cwd=root, chat_id="same", message="weekly")
            regular = Task(cwd=root, chat_id="same", message="regular", delay="0:01")
            blank = Task(cwd=root, chat_id="same", message="", delay="0:01", default_timer=False)
            scheduler.tasks.extend([weekly, blank, regular])
            scheduler.start(blank, validate=False)
            schedule_weekly(scheduler, weekly, DELAY)
            scheduler.start(regular)
            scheduler = restart()
            gate = ScheduleGate(lambda: now)
            self.assertEqual(scheduler.tasks[0].delay, DELAY)
            now += 60
            gate.tick(scheduler)
            drain()
            self.assertEqual(delivered, ["regular"])
            gate.limits = WeeklyLimits.read(report(90), now)
            gate.tick(scheduler)
            self.assertEqual(delivered, ["regular"])
            now += 7 * DAY
            gate.limits = WeeklyLimits.read(report(5, now + DAY), now)
            gate.tick(scheduler)
            drain()
            gate.tick(restart())
            self.assertEqual(delivered, ["regular", "weekly"])
            self.assertEqual(store.load(), [])


if __name__ == "__main__":
    unittest.main()
