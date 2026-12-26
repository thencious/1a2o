"""JSONL adapter to the user's existing timer; owns a separate durable queue."""
import json
import os
from pathlib import Path
import queue
import sys
import threading
import time
import subprocess
from dataclasses import asdict
from conversation_history import terminal_conversation
from schedule_defaults import ScheduleDefaults, model_catalog
from weekly_schedule import ScheduleGate, WeeklyLimits, is_weekly, schedule_weekly, validate_weekly, waiting_for

sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
from core import CODEX_HOME, Task, Store, Scheduler, discover_chats, automatic_directory, parse_delay
from shared_codex import ProxyClient, BusyChat, deliver_to_open_chat
from rate_limits import read_rate_limits, scheduler_reset, default_delay

executable = os.environ["LOCAL_AGENTS_CODEX_PATH"]
scheduler = Scheduler(Store(Path(os.environ["LOCAL_AGENTS_DATA"]) / "queue"), executable)
gate = ScheduleGate()
schedule_defaults = ScheduleDefaults(
    lambda: ProxyClient(executable, timeout=2),
    Path(os.environ["LOCAL_AGENTS_DATA"]) / "panels.json",
)
output_lock = threading.Lock()
terminal_replies = {}
def emit(value):
    with output_lock:
        print(json.dumps(value, ensure_ascii=False), flush=True)
def run_task(task):
    thread = {}
    client = ProxyClient(executable)
    try:
        thread = client.request("thread/read", {"threadId": task.chat_id, "includeTurns": False})["thread"]
        loaded = thread.get("status", {}).get("type") in {"active", "idle", "systemError"}
    except Exception:
        loaded = False
    finally:
        client.close()
    if is_weekly(task):
        # Recheck on the worker, after waiting for the chat and immediately
        # before handoff. A sleep, reset or another turn can invalidate a poll.
        try:
            limits = WeeklyLimits.read(read_rate_limits(executable), time.time())
        except Exception:
            limits = None
        gate.limits = limits
        if waiting_for(task.delay, limits, time.time()):
            return -2, ""
    task = schedule_defaults.delivery(task, thread, CODEX_HOME)
    if loaded:
        try:
            return deliver_to_open_chat(executable, task)
        except BusyChat as error:
            return -2, str(error)
    result = scheduler._run(task)
    if result[0] == -2:
        if is_weekly(task):
            # A remote queue could start after the weekly window has closed.
            return result
        client = ProxyClient(executable)
        submitted = False
        try:
            submitted = True
            queued = client.request("thread/queue/add", {"threadId": task.chat_id, "clientUserMessageId": task.delivery_id,
                "input": [{"type": "text", "text": task.message}]})
            with open(task.log, "a", encoding="utf-8") as log:
                log.write(json.dumps({"delivery": "existing CLI queue", "queuedSubmission": queued}) + "\n")
            return 0, ""
        except Exception as error:
            return 1, "Queue delivery could not be confirmed. Check the chat before retrying. " + str(error)
        finally:
            client.close()
    if result[0] == 1 and task.log and "no rollout found for thread id" in Path(task.log).read_text(encoding="utf-8", errors="replace")[-16384:]:
        if is_weekly(task) and waiting_for(task.delay, gate.limits, time.time()):
            return -2, ""
        reply = queue.Queue()
        terminal_replies[task.delivery_id] = reply
        emit({"event": "terminal_delivery", "deliveryId": task.delivery_id, "chatId": task.chat_id, "message": task.message})
        try:
            error = reply.get(timeout=15)
            return (1, error) if error else (0, "")
        except queue.Empty:
            return 1, "Terminal delivery could not be confirmed. Check the terminal before retrying."
        finally:
            terminal_replies.pop(task.delivery_id, None)
    return result
scheduler.runner = run_task
requests = queue.Queue()
limit_snapshot = ({}, "Reading Codex reset time…")
chats = []
refreshed = 0

def limits():
    global limit_snapshot
    while True:
        try:
            snapshot = read_rate_limits(executable)
            gate.limits = WeeklyLimits.read(snapshot, time.time())
            limit_snapshot = (snapshot, "")
        except Exception as error:
            gate.limits = None
            limit_snapshot = (limit_snapshot[0], str(error))
        time.sleep(60)

def describe(task):
    result = asdict(task)
    if task.id in gate.previews:
        result["status"] = "draft"
        return result
    inherited = schedule_defaults.inherited(task)
    if inherited:
        result["inherited"] = inherited
    if is_weekly(task):
        result["waitingFor"] = waiting_for(task.delay, gate.limits, time.time())
    return result

def set_timing(task, args, reset, reset_error):
    """Resolve a preview's deadline once, without creating a delivery."""
    now = time.time()
    delay = args.get("delay")
    due = args.get("due")
    if due is not None and due <= now + 1:
        raise ValueError("Choose a future schedule time.")
    if isinstance(delay, dict):
        delay, due = validate_weekly(delay), None
    elif due is not None:
        delay = default_delay(due, now)
    elif delay:
        seconds = parse_delay(delay)
        if seconds <= 0:
            raise ValueError("Choose a future delay. Scheduling never sends immediately.")
        due = now + seconds
    elif reset and reset.send_at > now:
        due = reset.send_at
        delay = default_delay(due, now)
    else:
        if task.status != "draft" and task.message.strip():
            raise ValueError(reset_error or "Choose a future delay.")
        delay = ""
    task.default_timer = bool(due and not args.get("delay") and not args.get("due"))
    task.default_due = due if task.default_timer else None
    task.delay, task.due = delay, due
    task.remaining = max(0, due - now) if due else 0
    task.error = "" if delay else reset_error
    if task.status == "paused":
        task.due = None


def save_prompt(task, *, arm, immediate=False):
    """A blank editor can hold options but never belongs to the durable queue."""
    queued = task in scheduler.tasks
    if not task.message.strip():
        if queued:
            index = scheduler.tasks.index(task)
            scheduler.tasks.pop(index)
            try:
                scheduler.save()
            except Exception:
                scheduler.tasks.insert(index, task)
                raise
        if task.status != "paused":
            task.status = "draft"
            task.delivery_id = ""
        task.message = ""
        task.retry_at, task.turn_id = 0, ""
        gate.previews[task.id] = task
        return describe(task)

    if not queued:
        scheduler.tasks.append(task)
    try:
        if immediate:
            scheduler.start(task)
        elif not arm or task.status == "paused":
            scheduler.save()
        elif is_weekly(task):
            schedule_weekly(scheduler, task, task.delay)
        elif task.due and task.due > time.time():
            scheduler.start(task, deadline=task.due)
        else:
            # An expired preview must not fire when the user later starts typing.
            task.error = task.error or "Choose a future delay."
            task.status, task.delay, task.due = "draft", "", None
            task.default_timer, task.default_due = False, None
            scheduler.save()
    except Exception:
        if not queued:
            scheduler.tasks.remove(task)
        raise
    gate.previews.pop(task.id, None)
    return asdict(task)


def update_prompt(method, args, task, reset, reset_error):
    if task and task.status in {"running", "resuming"}:
        raise ValueError("This task is already running. Wait for it before sending again.")
    if task and task.status == "scheduled" and task.delay == "0:00":
        raise ValueError("This call is already being delivered.")
    new_task = task is None
    if new_task:
        task = Task(default_timer=False)
    previous = vars(task).copy()
    try:
        for key in ("chat_id", "chat_title", "cwd", "model", "effort", "message", "cwd_manual"):
            if key in args:
                setattr(task, key, args[key])
        if method == "timer" and new_task:
            task.model, task.effort = "", "Default"
            # An appended panel may carry the previous call's text. Only the
            # deadline and the live panel defaults are inherited by a new slot.
            if args.get("id") or args.get("due") is not None:
                task.message = ""
            # Opening the same empty editor twice only needs one reference.
            for slot in args.get("taskIds") or ():
                draft = gate.previews.get(slot)
                if draft and draft.chat_id == task.chat_id and slot not in scheduler.editing:
                    task.id = slot
                    break
        if method == "timer":
            set_timing(task, args, reset, reset_error)
        if method != "edit" or task.cwd != previous["cwd"]:
            if not task.cwd or not Path(task.cwd).is_dir():
                raise ValueError("Choose an existing working folder.")
        if method == "send":
            if not task.message.strip():
                raise ValueError("Enter a prompt before sending.")
            task.default_timer, task.default_due = False, None
            task.status, task.delay, task.due = "draft", "0:00", None
        return save_prompt(task, arm=method != "edit" or task.id in gate.previews, immediate=method == "send")
    except Exception:
        vars(task).update(previous)
        raise


def handle(method, args):
    global chats, refreshed
    if method == "ensure_server":
        result = subprocess.run(
            [executable, "app-server", "daemon", "start"],
            stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8", timeout=35,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode:
            raise RuntimeError(result.stderr.strip() or "The shared Codex daemon could not start.")
        state = json.loads(result.stdout)
        # New daemon builds report the managed binary and socket without the
        # legacy backend field.
        managed = state.get("backend") or (
            state.get("managedCodexPath") and state.get("socketPath")
        )
        if not managed:
            raise RuntimeError("The shared Codex socket is occupied by a server outside daemon management.")
        return True
    if method == "terminal_conversation":
        client = ProxyClient(executable, timeout=3)
        try:
            return terminal_conversation(client, args["prefix"])
        finally:
            client.close()
    if method == "terminal_result":
        reply = terminal_replies.get(args["deliveryId"])
        if reply:
            reply.put(args.get("error", ""))
        return True
    reset, reset_error = None, ""
    if method in {"metadata", "timer"}:
        snapshot, reset_error = limit_snapshot
        reset = scheduler_reset(snapshot)
        if not reset and not reset_error:
            reset_error = "No upcoming five-hour or weekly reset is available. Enter a delay."
    if method == "metadata":
        if time.time() - refreshed > 15:
            chats, refreshed = discover_chats(), time.time()
        weekly = gate.limits
        return {"weekly": weekly.public(time.time()) if weekly else None,
                "chats": [asdict(chat) for chat in chats], **model_catalog(CODEX_HOME),
                "reset": asdict(reset) | {"send_at": reset.send_at} if reset else None,
                "resetError": reset_error, "codex": executable}
    if method == "new":
        cwd = args["cwd"]
        if not Path(cwd).is_dir():
            raise ValueError("Choose an existing working folder.")
        client = ProxyClient(executable)
        try:
            result = client.request("thread/start", {"cwd": cwd})
            return {"id": result["thread"]["id"], "cwd": cwd}
        finally:
            client.close()
    if method == "state":
        schedule_defaults.refresh(scheduler.tasks)
        return [describe(task) for task in (*scheduler.tasks, *gate.previews.values())]
    task_id = args.get("taskId")
    task = gate.previews.get(task_id) or next((t for t in scheduler.tasks if t.id == task_id), None)
    if not task and task_id:
        if method in {"timer", "send"}:
            raise ValueError("This schedule has already finished. Add a new call to schedule again.")
        return None
    if method in {"timer", "send", "edit"}:
        if method == "edit" and not task:
            return None
        return update_prompt(method, args, task, reset, reset_error)
    if not task:
        return None
    if method == "editing":
        gate.editing(scheduler, task.id, args.get("active"))
    elif method == "pause":
        if task.id in gate.previews:
            return describe(task)
        if is_weekly(task):
            if task.status in {"scheduled", "paused"}:
                task.status = "scheduled" if task.status == "paused" else "paused"
                task.due = None
                scheduler.save()
        else:
            scheduler.resume(task) if task.status == "paused" else scheduler.pause(task)
    elif method == "cancel":
        if gate.previews.pop(task.id, None) is not None:
            task.status = "cancelled"
        else:
            scheduler.cancel(task)
        gate.editing(scheduler, task.id, False)
    return asdict(task)

def read():
    for line in sys.stdin:
        try:
            requests.put(json.loads(line))
        except ValueError:
            continue
    requests.put(None)

def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    threading.Thread(target=read, daemon=True).start()
    threading.Thread(target=limits, daemon=True).start()
    while True:
        try:
            gate.tick(scheduler)
            request = requests.get(timeout=0.2)
        except queue.Empty:
            continue
        if request is None:
            break
        try:
            result = {"id": request["id"], "result": handle(request["method"], request.get("args", {}))}
        except Exception as error:
            result = {"id": request["id"], "error": str(error)}
        emit(result)


if __name__ == "__main__":
    main()
