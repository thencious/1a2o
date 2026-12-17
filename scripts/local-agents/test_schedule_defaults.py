from dataclasses import dataclass
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, call, patch

from schedule_defaults import ScheduleDefaults, model_catalog


def task(chat="a", cwd="root", model="", effort="Default", status="scheduled", message=""):
    return SimpleNamespace(chat_id=chat, cwd=cwd, model=model, effort=effort, status=status, message=message)


@dataclass
class Call:
    id: str = "slot"
    chat_id: str = "same"
    model: str = ""
    effort: str = "Default"
    cwd: str = "folder"
    status: str = "scheduled"


class ScheduleDefaultsTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.connect = Mock(return_value=self.client)
        self.defaults = ScheduleDefaults(self.connect)

    def finish(self):
        worker = self.defaults.worker
        worker.join(timeout=3)
        self.assertFalse(worker.is_alive())

    def test_cache_only_probes_pending_calls_with_inheritance(self):
        self.defaults.refresh([task(model="model-a", effort="low"), task(status="sent"),
                               task(status="cancelled"), task(status="draft"), task(chat="")])
        self.connect.assert_not_called()

    def test_resolving_settings_never_changes_calls_or_fetches_turns(self):
        self.client.request.return_value = {
            "thread": {"model": "model-a", "reasoningEffort": "high", "preview": "private"}
        }
        pending = [task(), task(status="paused", model="model-b")]
        self.defaults.refresh(pending)
        self.finish()
        self.defaults.refresh(pending)
        self.client.request.assert_called_once_with("thread/read", {"threadId": "a", "includeTurns": False})
        self.assertEqual(self.defaults.values, {("a", "root"): {"model": "model-a", "effort": "high"}})
        self.assertEqual(pending[0].model, "")
        self.assertEqual(pending[1].effort, "Default")
        self.client.close.assert_called_once()
        self.defaults.refresh([])
        self.assertEqual(self.defaults.values, {})

    def test_new_chats_share_a_folder_lookup_and_return_no_other_config(self):
        def request(method, params):
            if method == "thread/read":
                if params["threadId"] == "a":
                    raise RuntimeError("fresh chat")
                return {"thread": {"model": "model-b"}}
            return {"config": {"model": "model-a", "model_reasoning_effort": "low", "other": "private"}}

        self.client.request.side_effect = request
        self.defaults.refresh([task("a"), task("b")])
        self.finish()
        self.assertEqual(self.client.request.call_args_list.count(call("config/read", {"cwd": "root"})), 1)
        self.assertEqual(self.defaults.values, {
            ("a", "root"): {"model": "model-a", "effort": "low"},
            ("b", "root"): {"model": "model-b", "effort": "low"},
        })

    def test_a_slow_proxy_never_blocks_state_or_creates_extra_workers(self):
        started, release = Event(), Event()

        def read(*args):
            started.set()
            release.wait(3)
            raise TimeoutError()

        self.client.request.side_effect = read
        try:
            self.defaults.refresh([task()])
            self.assertTrue(started.wait(2))
            self.assertTrue(self.defaults.worker.is_alive())
            self.defaults.refresh([task()])
            self.connect.assert_called_once()
        finally:
            release.set()
            self.finish()
        self.assertEqual(self.defaults.values, {})
        self.client.close.assert_called_once()

    def test_retries_and_observes_updated_thread_defaults(self):
        with patch("schedule_defaults.time.monotonic", return_value=100) as now:
            self.connect.side_effect = [OSError("offline"), self.client]
            self.client.request.return_value = {"thread": {"model": "model-a", "reasoningEffort": "high"}}
            self.defaults.refresh([task()])
            self.finish()
            self.assertEqual(self.defaults.values, {})
            self.defaults.refresh([task()])
            self.connect.assert_called_once()
            now.return_value = 131
            self.defaults.refresh([task()])
            self.finish()
            self.assertEqual(self.defaults.values["a", "root"]["effort"], "high")

    def test_live_panel_overrides_last_turn_and_is_read_again_at_delivery(self):
        with TemporaryDirectory() as directory:
            home = Path(directory)
            file = home / "panels.json"
            settings = ScheduleDefaults(self.connect, file)
            first, second = Call(), Call(id="second")
            stale = {"model": "stale", "reasoningEffort": "low"}
            panel = {"taskIds": ["slot"], "chat_id": "same", "model": "current", "effort": "high"}
            other = {"taskId": "second", "chat_id": "same", "model": "alternate", "effort": "low"}
            file.write_text(json.dumps([panel, other]), encoding="utf-8")
            settings.refresh([first, second])
            self.connect.assert_not_called()
            self.assertEqual(settings.inherited(first), {"model": "current", "effort": "high"})
            self.assertEqual(settings.inherited(second), {"model": "alternate", "effort": "low"})
            file.write_text(json.dumps([dict(panel, effort="medium"), other]), encoding="utf-8")
            delivered = settings.delivery(first, stale, home)
            self.assertEqual((delivered.model, delivered.effort), ("current", "medium"))
            self.assertEqual((first.model, first.effort), ("", "Default"))
            explicit = Call(model="fixed", effort="max")
            self.assertIs(settings.delivery(explicit, stale, home), explicit)
            override = settings.delivery(Call(effort="low"), stale, home)
            self.assertEqual((override.model, override.effort), ("current", "low"))
            wrong = settings.delivery(Call(chat_id="different"), stale, home)
            self.assertEqual((wrong.model, wrong.effort), ("stale", "low"))

    def test_incompatible_panel_effort_uses_the_explicit_models_supported_default(self):
        with TemporaryDirectory() as directory:
            home = Path(directory)
            file = home / "panels.json"
            file.write_text(json.dumps([{"taskIds": ["slot"], "chat_id": "same", "model": "current", "effort": "persistent"}]), encoding="utf-8")
            (home / "models_cache.json").write_text(json.dumps({"models": [
                {"slug":"other","supported_reasoning_levels":[{"effort":"medium"}],
                 "default_reasoning_level":"medium"}
            ]}), encoding="utf-8")
            settings = ScheduleDefaults(self.connect, file)
            delivered = settings.delivery(Call(model="other"), {}, home)
            self.assertEqual((delivered.model, delivered.effort), ("other", "medium"))

    def test_model_defaults_must_be_supported_by_the_selected_model(self):
        with TemporaryDirectory() as directory:
            home = Path(directory)
            cache = home / "models_cache.json"
            self.assertEqual(model_catalog(home), {"levels": {}, "defaultEfforts": {}})
            choices = [{"effort": "low"}, {"effort": "high"}]
            cache.write_text(json.dumps({"models": [
                {"slug": "a", "supported_reasoning_levels": choices, "default_reasoning_level": "high"},
                {"slug": "b", "supported_reasoning_levels": choices, "default_reasoning_level": "ultra"},
                None,
            ]}), encoding="utf-8")
            self.assertEqual(model_catalog(home), {
                "levels": {"a": ["low", "high"], "b": ["low", "high"]},
                "defaultEfforts": {"a": "high"},
            })
            cache.write_text("{", encoding="utf-8")
            self.assertEqual(model_catalog(home), {"levels": {}, "defaultEfforts": {}})


if __name__ == "__main__":
    unittest.main()
