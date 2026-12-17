"""Run an inference-only turn on the same Codex server as the Agents workspace."""
import json
import os
import sys
import time

sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
from shared_codex import ProxyClient

sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")


def emit(data):
    print(json.dumps(data, ensure_ascii=True), flush=True)


def run():
    payload = json.load(sys.stdin)
    client = ProxyClient(os.environ["LOCAL_AGENTS_CODEX_PATH"], timeout=15)
    scope = None
    turn_id = None
    try:
        config = client.request("config/read").get("config", {})
        flags = ["shell_tool", "unified_exec", "apps", "plugins", "computer_use", "multi_agent_v2"]
        overrides = {"features." + flag: False for flag in flags}
        overrides.update({"mcp_servers." + name + ".enabled": False for name in (config.get("mcp_servers") or {})})
        overrides["web_search"] = "disabled"
        started = client.request("thread/start", {
            "cwd": os.getcwd(), "environments": [], "selectedCapabilityRoots": [],
            "sandbox": "read-only", "approvalPolicy": "never", "useSearchMcp": False,
            "config": overrides,
            "baseInstructions": "You are a text inference engine for 1a2o. Use only the supplied input. Do not use tools, read files, or carry out actions outside the response.",
        })
        thread = started["thread"]
        scope = {"threadId": thread["id"]}
        client.request("thread/name/set", {**scope, "name": payload["title"]})
        turn = client.request("turn/start", {
            **scope, "environments": [], "input": [{"type": "text", "text": payload["prompt"], "text_elements": []}],
            "outputSchema": {
                "type": "object", "additionalProperties": False,
                "required": ["content", "tool_calls"], "properties": {
                    "content": {"type": ["string", "null"]},
                    "tool_calls": {"type": "array", "items": {
                        "type": "object", "additionalProperties": False,
                        "required": ["name", "arguments"], "properties": {
                            "name": {"type": "string"}, "arguments": {"type": "string"}
                        }
                    }}
                }
            }
        })["turn"]
        turn_id = turn["id"]
        emit({"type": "thread.started", "thread_id": thread["id"], "model": started.get("model")})
        end = time.monotonic() + 160
        answer = None
        while time.monotonic() < end:
            event = client.next_event(timeout=max(1, end-time.monotonic()))
            p = event.get("params") or {}
            if p.get("threadId") != thread["id"]:
                continue
            if event.get("method") == "thread/tokenUsage/updated" and p.get("turnId") == turn_id:
                usage = (p.get("tokenUsage") or {}).get("total") or {}
                emit({"type": "usage", "input": usage.get("inputTokens"), "output": usage.get("outputTokens"),
                      "total": usage.get("totalTokens"), "cached": usage.get("cachedInputTokens"),
                      "reasoning": usage.get("reasoningOutputTokens")})
            if event.get("method") == "item/completed" and p.get("turnId") == turn_id:
                item = p.get("item", {})
                if item.get("type") == "agentMessage":
                    answer = item.get("text")
            if event.get("method") == "turn/completed" and p["turn"]["id"] == turn_id:
                turn_id = None
                if p["turn"].get("status") != "completed" or not answer:
                    raise RuntimeError("Agent did not complete the request.")
                emit({"type": "item.completed", "item": {"type": "agent_message", "text": answer}})
                return
        raise TimeoutError()
    finally:
        if scope and turn_id:
            try:
                client.request("turn/interrupt", {**scope, "turnId": turn_id})
            except Exception:
                pass
        client.close()


if __name__ == "__main__":
    run()
