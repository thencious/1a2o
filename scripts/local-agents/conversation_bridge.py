"""Connect one 1a2o conversation pane to its thread on the shared Codex server."""
import json
from pathlib import Path
import os
import queue
import sys
import threading
import time
from conversation_input import turn_input
from conversation_artifacts import ThreadArtifacts
from conversation_history import history_params, detail_request, display_items, open_conversation, browse_conversation, MissingConversation

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")

sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
from shared_codex import ProxyClient


def emit(message):
    print(json.dumps(message, ensure_ascii=True), flush=True)


def read_browser(inbox):
    for line in sys.stdin:
        try:
            inbox.put(("browser", json.loads(line)))
        except ValueError:
            continue
    inbox.put(("closed", None))


def read_codex(client, inbox):
    try:
        while True:
            inbox.put(("codex", client.next_event(timeout=86400)))
    except Exception as error:
        inbox.put(("error", str(error)))


def run(thread_id, browsing=False):
    inbox = queue.Queue()
    threading.Thread(target=read_browser, args=(inbox,), daemon=True).start()
    client = ProxyClient(os.environ["LOCAL_AGENTS_CODEX_PATH"], timeout=15)
    try:
        scope = {"threadId": thread_id}
        load = browse_conversation if browsing else open_conversation
        resumed, history, fresh = load(client, thread_id)
        cwd = resumed.get("cwd") or resumed["thread"].get("cwd") or os.getenv("LOCAL_AGENTS_PANEL_CWD")
        artifacts = ThreadArtifacts(cwd, thread_id)
        def observe_turns(turns):
            for turn in turns:
                for item in turn.get("items", []):
                    artifacts.observe(item)
        observe_turns(history["data"])
        model, effort = resumed.get("model"), resumed.get("reasoningEffort")
        if not model or not effort:
            try:
                config = client.request("config/read", {"cwd": cwd} if cwd else {})["config"]
                model = model or config.get("model")
                effort = effort or config.get("model_reasoning_effort")
            except (RuntimeError, KeyError):
                pass
        emit({"type": "ready", "threadId": thread_id, "threadName": resumed["thread"].get("name"),
              "model": model, "effort": effort, "cwd": cwd, "turns": list(reversed(history["data"])),
              "cursor": history.get("nextCursor"), "status": resumed["thread"].get("status")})
        # The reader may send WebSocket pong frames while the writer sends RPCs.
        writer_lock = threading.Lock()
        write = client.write_all
        def ordered_write(payload):
            with writer_lock:
                write(payload)
        client.write_all = ordered_write
        threading.Thread(target=read_codex, args=(client, inbox), daemon=True).start()
        requests = {}
        chunks = []
        chunk_size = 0
        approvals = {}
        rejoin_at = None
        rejoin_attempts = 0
        catchup_at = None
        first_turn = None

        def submit(method, params, action, token=None):
            client.counter += 1
            requests[client.counter] = (action, token)
            client.send({"id": client.counter, "method": method, "params": params})

        while True:
            now = time.monotonic()
            if rejoin_at is not None and rejoin_at <= now:
                rejoin_at = None
                submit("thread/resume", {**scope, "excludeTurns": True}, "join")
            if catchup_at is not None and catchup_at <= now:
                catchup_at = None
                submit("thread/turns/list", history_params(thread_id), "catchup")
            deadlines = [when for when in (rejoin_at, catchup_at) if when is not None]
            try:
                source, message = inbox.get(timeout=max(0, min(deadlines) - now) if deadlines else None)
            except queue.Empty:
                continue
            if source == "closed":
                return
            if source == "error":
                raise RuntimeError(message)
            if not isinstance(message, dict):
                continue
            if source == "codex":
                params = message.get("params") or {}
                method = message.get("method", "")
                if not method:
                    action, token = requests.pop(message.get("id"), (None, None))
                    if action == "join":
                        if "error" not in message:
                            fresh = False
                            cwd = (message.get("result") or {}).get("cwd") or cwd
                            if cwd and not artifacts.cwd:
                                artifacts.cwd = Path(cwd).resolve()
                        elif rejoin_attempts < 16:
                            rejoin_attempts += 1
                            rejoin_at = time.monotonic() + 0.5
                    elif action == "catchup":
                        turn = next((turn for turn in (message.get("result") or {}).get("data", [])
                                     if turn.get("id") == first_turn), None)
                        if turn and turn.get("status") not in {"inProgress", None}:
                            observe_turns([turn])
                            emit({"type": "event", "event": {"method": "turn/completed", "params": {"turn": turn}}})
                            first_turn = None
                        elif first_turn:
                            catchup_at = time.monotonic() + 2
                    elif action:
                        if action == "quoteChat" and "error" not in message:
                            lines = []
                            for turn in reversed(message["result"].get("data", [])):
                                for item in turn.get("items", []):
                                    if item.get("type") == "agentMessage":
                                        lines.append("Codex: " + item.get("text", ""))
                                    if item.get("type") == "userMessage":
                                        lines.append("User: " + " ".join(p.get("text","") for p in item.get("content", [])))
                            message["result"] = {"text":"\n".join(lines)[-16000:]}
                        if action == "older":
                            observe_turns((message.get("result") or {}).get("data", []))
                        if action in ("turnItems", "savedOutput") and "result" in message:
                            message["result"] = display_items(message["result"], artifacts)
                        emit({"type": "result", "action": action, "token": token, "result": message.get("result"),
                              "error": (message.get("error") or {}).get("message")})
                        if action == "send" and fresh and "error" not in message:
                            first_turn = ((message.get("result") or {}).get("turn") or {}).get("id")
                            rejoin_at = time.monotonic()
                            if first_turn:
                                catchup_at = time.monotonic() + 1
                elif not browsing and params.get("threadId") == thread_id:
                    if method == "turn/completed":
                        observe_turns([params["turn"]])
                    if method == "item/completed":
                        artifacts.observe(params["item"])
                    if method == "turn/completed" and (params.get("turn") or {}).get("id") == first_turn:
                        first_turn = catchup_at = None
                    if method == "serverRequest/resolved":
                        approvals.pop(params.get("requestId"), None)
                    if "id" in message:
                        approvals[message["id"]] = (method,params)
                    emit({"type": "event", "event": message})
                continue

            if message.get("type") == "packet":
                chunk = message.get("data")
                if not isinstance(chunk, str) or len(chunk) > 64000:
                    raise ValueError("Invalid message fragment.")
                chunk_size += len(chunk)
                if chunk_size > 12 * 1024 * 1024:
                    raise ValueError("The message exceeds the attachment limit.")
                chunks.append(chunk)
                if not message.get("last"):
                    continue
                message = json.loads("".join(chunks))
                chunks, chunk_size = [], 0
            action = message.get("type")
            if browsing and action not in {
                "models", "older", "turnItems", "savedOutput", "savedImage", "artifact",
                "usage", "files", "chats", "skills", "plugins", "mcp", "quoteChat", "goals",
            }:
                emit({"type":"result", "action":action, "token":message.get("token"),
                      "error":"Reopen this conversation before changing it."})
                continue
            if action in ("artifact", "openArtifactFolder"):
                reply = {"type": "result", "action": action, "token": message.get("token")}
                try:
                    operation = artifacts.read if action == "artifact" else artifacts.open_folder
                    reply["result"] = operation(message.get("path"))
                except ValueError as error:
                    reply["error"] = str(error)
                except (OSError, TypeError, RuntimeError):
                    reply["error"] = "Could not access this conversation file."
                emit(reply)
                continue
            if action == "answer":
                request_id = message.get("requestId")
                method, original = approvals.get(request_id, (None, {})) if isinstance(request_id,(str,int)) else (None,{})
                if method in {"item/commandExecution/requestApproval", "item/fileChange/requestApproval"}:
                    decision = message.get("decision")
                    if decision not in ("accept", "decline"):
                        continue
                    result = {"decision": decision}
                elif method == "item/permissions/requestApproval":
                    decision = message.get("decision")
                    if decision not in ("accept","decline"):
                        continue
                    result = {"permissions":original.get("permissions",{}) if decision=="accept" else {}, "scope":"turn"}
                elif method == "mcpServer/elicitation/request":
                    decision = message.get("action")
                    if decision not in ("accept","decline","cancel"):
                        continue
                    result = {"action":decision}
                    if decision == "accept" and isinstance(message.get("content"),dict):
                        result["content"] = message["content"]
                elif method in {"item/tool/requestUserInput", "tool/requestUserInput"}:
                    answers = message.get("answers")
                    if not isinstance(answers, dict):
                        continue
                    result = {"answers": {key: {"answers": [value]} for key, value in answers.items()
                                          if isinstance(value, str)}}
                else:
                    continue
                client.send({"id": request_id, "result": result})
                approvals.pop(request_id, None)
                continue

            if action in ("send", "steer"):
                try:
                    params = {**scope, "input": turn_input(message, thread_id)}
                except (ValueError, OSError) as error:
                    emit({"type":"result","action":action,"token":message.get("token"),"error":str(error)})
                    continue
                if action == "send":
                    for key in ("model", "effort", "serviceTier"):
                        if isinstance(message.get(key), str) and message[key]:
                            params[key] = message[key]
                    if message.get("approvalPolicy") in ("on-request","untrusted"):
                        params["approvalPolicy"] = message["approvalPolicy"]
                    if message.get("mode") in ("plan", "default") and message.get("model"):
                        params["collaborationMode"] = {"mode":message["mode"],"settings":{"model":message["model"],"reasoning_effort":message.get("effort") or None,"developer_instructions":None}}
                method = "turn/start"
                if action == "steer":
                    if not isinstance(message.get("turnId"), str):
                        continue
                    params["expectedTurnId"] = message["turnId"]
                    method = "turn/steer"
            elif action == "voiceStart" and isinstance(message.get("sdp"), str):
                method, params = "thread/realtime/start", {**scope,"outputModality":"audio","transport":{"type":"webrtc","sdp":message["sdp"]}}
            elif action == "voiceStop":
                method, params = "thread/realtime/stop", scope
            elif action == "predict" and isinstance(message.get("turnId"), str):
                method, params = "thread/prediction/request", {**scope,"sourceTurnId":message["turnId"]}
            elif action == "plugins":
                method, params = "plugin/list", {"cwds":[cwd] if cwd else [],"marketplaceKinds":["local"]}
            elif action == "chats":
                method, params = "thread/list", {"limit":16,"searchTerm":str(message.get("query",""))[:150] or None}
            elif action == "quoteChat" and isinstance(message.get("id"),str):
                method, params = "thread/turns/list", history_params(message["id"], limit=8)
            elif action == "apps":
                method, params = "app/list", {**scope,"limit":100}
            elif action == "usage":
                method, params = "account/rateLimits/read", {}
            elif action == "rename":
                method, params = "thread/name/set", {**scope,"name":str(message.get("name",""))[:200]}
            elif action == "review":
                method, params = "review/start", {**scope,"target":{"type":"uncommittedChanges"}}
            elif action == "fork":
                method, params = "thread/fork", {**scope,"excludeTurns":True}
            elif action == "models":
                method, params = "model/list", {"limit":100}
            elif action == "skills":
                method, params = "skills/list", {"cwds":[cwd] if cwd else []}
            elif action == "files":
                if not cwd:
                    emit({"type":"result","action":action,"token":message.get("token"),"error":"No workspace directory is available."})
                    continue
                method, params = "fuzzyFileSearch", {"query":str(message.get("query",""))[:250],"roots":[cwd]}
            elif action == "goals":
                method, params = "thread/goal/get", scope
            elif action in ("pause","resume"):
                method, params = "thread/goal/set", {**scope,"status":"paused" if action=="pause" else "active","origin":"user"}
            elif action == "goal" and isinstance(message.get("objective"), str) and message["objective"].strip():
                method, params = "thread/goal/set", {**scope, "objective":message["objective"], "status":"active","origin":"user"}
            elif action == "compact":
                method, params = "thread/compact/start", scope
            elif action == "mcp":
                method, params = "mcpServerStatus/list", {"limit":100}
            elif action == "stop" and isinstance(message.get("turnId"), str):
                method, params = "turn/interrupt", {**scope, "turnId": message["turnId"]}
            elif action == "older" and isinstance(message.get("cursor"), str):
                method, params = "thread/turns/list", history_params(thread_id, message["cursor"])
            elif action in ("turnItems", "savedOutput", "savedImage"):
                try:
                    method, params = detail_request(thread_id, message)
                except ValueError as error:
                    emit({"type":"result","action":action,"token":message.get("token"),"error":str(error)})
                    continue
            else:
                continue
            submit(method, params, action, message.get("token"))
    finally:
        client.close()


if __name__ == "__main__":
    try:
        run(sys.argv[1], browsing="--history" in sys.argv[2:])
    except MissingConversation as error:
        emit({"type": "error", "code": "thread_missing", "error": str(error)})
    except Exception as error:
        emit({"type": "error", "error": str(error)})
