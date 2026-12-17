"""Read-only Codex settings for scheduled prompts that inherit a model or effort."""
from dataclasses import replace
import json
import threading
import time


def model_catalog(home):
    """Read both supported levels and their defaults from the same local snapshot."""
    try:
        models = json.loads((home / "models_cache.json").read_text(encoding="utf-8"))["models"]
    except (OSError, ValueError, TypeError, KeyError):
        models = []
    if not isinstance(models, list):
        models = []
    levels, defaults = {}, {}
    for model in models:
        if not isinstance(model, dict) or not isinstance(model.get("slug"), str):
            continue
        key = model["slug"]
        choices = model.get("supported_reasoning_levels")
        if not isinstance(choices, list):
            choices = []
        levels[key] = [
            item["effort"] for item in choices
            if isinstance(item, dict) and isinstance(item.get("effort"), str)
        ]
        default = model.get("default_reasoning_level")
        if default in levels[key]:
            defaults[key] = default
    return {"levels": levels, "defaultEfforts": defaults}


def panel_choices(file):
    """Match by call and thread, since two panels may show the same conversation."""
    if not file:
        return {}
    try:
        panels = json.loads(file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    result = {}
    for panel in panels if isinstance(panels, list) else []:
        if not isinstance(panel, dict):
            continue
        model, effort = panel.get("model"), panel.get("effort")
        # Older panels only saved the history's model, not the editor's selection.
        if not isinstance(model, str) or not model or not isinstance(effort, str) or effort in ("", "Default"):
            continue
        for task_id in panel.get("taskIds") or [panel.get("taskId")]:
            if task_id:
                result[task_id, panel.get("chat_id")] = {"model": model, "effort": effort}
    return result


class ScheduleDefaults:
    def __init__(self, connect, panels_file=None):
        self.connect = connect
        self.panels_file = panels_file
        self.panels = {}
        self.values = {}
        self.targets = set()
        self.refresh_after = 0
        self.worker = None

    def inherited(self, task):
        return self.panels.get((task.id, task.chat_id)) or self.values.get((task.chat_id, task.cwd))

    def delivery(self, task, thread, home):
        """Resolve once per attempt. A busy chat retries against the latest panel."""
        if task.model and task.effort != "Default":
            return task
        live = panel_choices(self.panels_file).get((task.id, task.chat_id))
        fallback = self.values.get((task.chat_id, task.cwd), {})
        model = task.model or (live or {}).get("model") or thread.get("model") or fallback.get("model")
        effort = task.effort
        if effort == "Default":
            effort = (live or {}).get("effort") or thread.get("reasoningEffort") or fallback.get("effort")
            if task.model:
                catalog = model_catalog(home)
                levels = catalog["levels"].get(model)
                source = (live or {}).get("model") or thread.get("model") or fallback.get("model")
                if (levels is not None and effort not in levels) or (levels is None and source != model):
                    effort = catalog["defaultEfforts"].get(model)
        return replace(task, model=model or "", effort=effort or "Default")

    def refresh(self, tasks):
        self.panels = panel_choices(self.panels_file)
        # The queue must never wait for Codex. Share one lookup across all calls
        # for the same conversation, and only while a client is reading state.
        if self.worker and self.worker.is_alive():
            return
        targets = {
            (task.chat_id, task.cwd) for task in tasks
            if task.chat_id and (not task.model or task.effort == "Default")
            and (not self.panels or (task.id, task.chat_id) not in self.panels)
            and (task.status in {"scheduled", "paused", "running", "resuming"}
                 or (task.status == "draft" and (task.message or "").strip()))
        }
        if targets == self.targets and time.monotonic() < self.refresh_after:
            return
        self.targets = targets
        self.refresh_after = time.monotonic() + 30
        if not targets:
            self.values = {}
            return
        self.worker = threading.Thread(target=self._read, args=(targets,), daemon=True)
        self.worker.start()

    def _read(self, targets):
        client = None
        values = {}
        try:
            client = self.connect()
            configs = {}
            for chat_id, cwd in targets:
                try:
                    result = client.request("thread/read", {"threadId": chat_id, "includeTurns": False})
                    thread = result.get("thread") or {}
                except RuntimeError:
                    # A fresh chat has no saved thread until its first turn.
                    thread = {}
                model, effort = thread.get("model"), thread.get("reasoningEffort")
                if not model or not effort:
                    if cwd not in configs:
                        try:
                            result = client.request("config/read", {"cwd": cwd} if cwd else {})
                            configs[cwd] = result.get("config") or {}
                        except RuntimeError:
                            configs[cwd] = {}
                    model = model or configs[cwd].get("model")
                    effort = effort or configs[cwd].get("model_reasoning_effort")
                if model or effort:
                    values[chat_id, cwd] = {
                        "model": model if isinstance(model, str) else None,
                        "effort": effort if isinstance(effort, str) else None,
                    }
        except (OSError, RuntimeError, AttributeError, TypeError, ValueError, EOFError):
            # Missing defaults are shown as Default. Never override the job.
            pass
        finally:
            self.values = values
            if client:
                client.close()
