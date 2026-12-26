from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import os
import time
import unittest
from unittest.mock import patch


@unittest.skipUnless(os.environ.get("LOCAL_AGENTS_TIMER_ROOT"), "Requires local Codex Task Timer")
class EmptyPromptTests(unittest.TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = root.name
        self.enterContext(patch.dict(os.environ, {"LOCAL_AGENTS_DATA": self.root, "LOCAL_AGENTS_CODEX_PATH": "unused"}))
        import timer_bridge as bridge
        self.bridge = bridge
        self.timer = bridge.Scheduler(bridge.Store(Path(self.root)), "unused", runner=self.fail)
        self.gate = bridge.ScheduleGate()
        self.enterContext(patch.object(bridge, "scheduler", self.timer))
        self.enterContext(patch.object(bridge, "gate", self.gate))
        self.enterContext(patch.object(bridge, "scheduler_reset", return_value=SimpleNamespace(send_at=time.time()+3000)))
        self.enterContext(patch.object(bridge.schedule_defaults, "refresh"))
        self.handle = bridge.handle

    def prepare(self, **timing):
        return self.handle("timer", {"chat_id": "sample", "cwd": self.root, **timing})

    def empty(self):
        self.assertEqual(self.timer.tasks, [])
        self.assertEqual(self.timer.store.load(), [])
        self.gate.tick(self.timer)
        self.assertEqual(self.timer.tasks, [])

    def test_clock_add_call_and_weekly_are_only_previews_until_the_prompt_is_filled(self):
        for timing in [{}, {"delay":"1:30"}, {"due":time.time()+5000},
                       {"delay":{"kind":"weekly","windowHours":24,"minRemaining":10}}]:
            with self.subTest(timing=timing):
                item = self.prepare(**timing)
                target = {"taskId": item["id"]}
                self.assertEqual(item["status"], "draft")
                self.assertFalse(item["delivery_id"])
                self.empty()
                self.handle("editing", dict(target,active=True))
                self.handle("edit",dict(target,message="  \n\t ",model="custom",effort="high"))
                self.handle("editing", dict(target,active=False))
                self.empty()
                saved = self.handle("edit",dict(target,message="real prompt"))
                self.assertEqual(saved["status"],"scheduled")
                self.assertEqual(saved["due"],item["due"])
                self.assertEqual(saved["delay"],item["delay"])
                self.assertEqual(saved["model"],"custom")
                self.assertEqual(len(self.timer.store.load()),1)
                self.handle("edit",dict(target,message=""))
                self.empty()
                self.handle("cancel",target)
                self.assertIsNone(self.handle("edit",dict(target,message="late save")))

    def test_reopening_an_empty_panel_reuses_its_editor_without_copying_the_previous_prompt(self):
        initial = self.prepare(id="panel", taskIds=[], message="Previous panel text")
        for _ in range(4):
            draft = self.prepare(id="panel", taskIds=[initial["id"]], message="Previous panel text")
            self.assertEqual(draft["id"],initial["id"])
            self.assertFalse(draft["message"])
        self.assertEqual(len(self.gate.previews),1)
        self.empty()

    def test_changing_time_or_model_does_not_arm_an_empty_prompt(self):
        target={"taskId": self.prepare()["id"]}
        self.handle("timer",dict(target,delay="2:00"))
        self.handle("edit",dict(target,model="example"))
        self.handle("timer",dict(target,delay={"kind":"weekly","windowHours":24,"minRemaining":10}))
        self.handle("pause",target)
        self.empty()
        self.handle("cancel",target)
        self.assertEqual(self.handle("state",{}),[])

    def test_no_repeat_or_blank_after_clearing_or_adding(self):
        due=time.time()+4000
        first=self.prepare(message="Keep me",delay="1:00")
        second=self.prepare(message="Keep me",due=due)
        self.assertEqual(second["status"],"draft")
        self.assertEqual([task.message for task in self.timer.tasks],["Keep me"])
        target={"taskId":second["id"]}
        self.handle("edit",dict(target,message="Another"))
        self.assertEqual(len(self.timer.store.load()),2)
        self.handle("edit",dict(target,message=" \t"))
        self.assertEqual([t.id for t in self.timer.store.load()],[first["id"]])
        self.handle("edit",dict(target,message="Replacement"))
        self.assertEqual([t.id for t in self.timer.store.load()],[first["id"],second["id"]])
        self.assertEqual(self.timer.tasks[-1].due,due)
        self.assertEqual(self.timer.tasks[-1].message,"Replacement")

    def test_paused_task_stays_paused_through_replacing_its_text(self):
        target={"taskId":self.prepare(message="Original",delay="1:00")["id"]}
        paused=self.handle("pause",target)
        self.handle("edit",dict(target,message="   "))
        self.empty()
        restored=self.handle("edit",dict(target,message="Replacement"))
        self.assertEqual(restored["status"],"paused")
        self.assertEqual(restored["remaining"],paused["remaining"])

    def test_expired_preview_never_sends_when_text_arrives(self):
        with patch.object(self.bridge,"scheduler_reset",return_value=SimpleNamespace(send_at=time.time()-50)):
            item=self.prepare()
            self.empty()
            saved=self.handle("edit",{"taskId":item["id"],"message":"Decide timing"})
            self.assertEqual(saved["status"],"draft")
            self.assertIsNone(saved["due"])
            self.assertFalse(saved["delivery_id"])

    def test_recovery_retires_empty_entries_and_keeps_filled_schedules(self):
        valid=self.prepare(message="Keep me",delay="1:00")
        self.timer.tasks.extend(self.bridge.Task(status=status, message="  ",due=time.time()+3600)
                                for status in ["scheduled","paused","draft"])
        self.timer.save()
        self.gate.tick(self.timer)
        self.assertEqual([t.id for t in self.timer.store.load()],[valid["id"]])
