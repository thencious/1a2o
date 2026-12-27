"""Read only user-visible turn text. Never resume, subscribe or run a thread."""
import json
import os
from pathlib import Path
import sys

from conversation_history import history_params


def visible_turn(turn):
    messages = []
    for item in turn.get("items", []):
        if item.get("type") == "agentMessage":
            role, text = "assistant", item.get("text")
        elif item.get("type") == "userMessage":
            role = "user"
            text = "\n".join(
                part.get("text", "") for part in item.get("content", [])
                if part.get("type") == "text"
            )
        else:
            continue
        if isinstance(text, str) and text.strip():
            messages.append({"role": role, "text": text})
    return {
        "id": turn["id"],
        "at": turn.get("completedAt") or turn.get("startedAt"),
        "messages": messages,
    }


def preview_row(client, thread):
    # Some older rollouts are readable but absent from the SQLite item index.
    try:
        page = client.request("thread/turns/list", history_params(thread, limit=1))
    except RuntimeError:
        return None
    if not page.get("data"):
        return None
    turn = page["data"][0]
    visible = visible_turn(turn)
    prompt = reply = ""
    for message in visible["messages"]:
        if message["role"] == "user":
            prompt, reply = message["text"][:640], ""
        else:
            reply = message["text"][:640]
    return {"id": thread, "prompt": prompt, "reply": reply, "status": turn.get("status"),
            "activity_ms": (visible.get("at") or 0) * 1000}


def read_pages(client, requests):
    result = []
    for request in requests:
        if request.get("preview"):
            result.append(preview_row(client, request["id"]))
            continue
        params = history_params(request["id"], request.get("cursor"))
        page = client.request("thread/turns/list", params)
        result.append({
            "turns": [visible_turn(turn) for turn in page["data"]],
            "cursor": page.get("nextCursor"),
        })
    return result


def main():
    sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
    from shared_codex import ProxyClient
    executable = os.environ.get("LOCAL_AGENTS_CODEX_PATH") or str(
        Path(os.environ["LOCALAPPDATA"]) / "Programs/OpenAI/Codex/bin/codex.exe"
    )
    client = ProxyClient(executable, timeout=8)
    try:
        print(json.dumps(read_pages(client, json.load(sys.stdin))))
    finally:
        client.close()


if __name__ == "__main__":
    main()
