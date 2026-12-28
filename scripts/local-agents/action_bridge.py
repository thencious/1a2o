"""Run an inference-only turn on the same Codex server as the Agents workspace."""
import json
import os
from pathlib import Path
import sys
import time


def emit(data):
    print(json.dumps(data, ensure_ascii=True), flush=True)


def subscription(client, config):
    # Neither a custom provider nor an API key should incur charges by default.
    if config.get("model_provider") not in (None, "openai"):
        return None
    account = client.request("account/read", {"refreshToken": False}).get("account")
    if not account or account.get("type") != "chatgpt":
        return None
    return {"model": config.get("model")}


def run(client, payload):
    ephemeral = payload.get("ephemeral") is True
    scope = None
    turn_id = None
    try:
        config = client.request("config/read").get("config", {})
        if payload.get("op") == "status":
            emit(subscription(client, config))
            return
        if ephemeral and not subscription(client, config):
            raise RuntimeError("Connect Codex with ChatGPT first.")
        flags = ["shell_tool", "unified_exec", "apps", "plugins", "computer_use", "multi_agent_v2"]
        overrides = {"features." + flag: False for flag in flags}
        overrides.update({"mcp_servers." + name + ".enabled": False for name in (config.get("mcp_servers") or {})})
        overrides["web_search"] = "disabled"
        params = {
            "cwd": os.getcwd(), "environments": [], "selectedCapabilityRoots": [],
            "sandbox": "read-only", "approvalPolicy": "never", "useSearchMcp": False,
            "config": overrides,
            "baseInstructions": "You are a text inference engine for 1a2o. Use only the supplied input. Do not use tools, read files, or carry out actions outside the response.",
        }
        if ephemeral:
            params.update(
                ephemeral=True, isolatedDynamicTools=True, modelProvider="openai",
                developerInstructions="",
            )
        started = client.request("thread/start", params)
        thread = started["thread"]
        scope = {"threadId": thread["id"]}
        if ephemeral:
            if not thread.get("ephemeral") or not started.get("isolatedDynamicTools"):
                raise RuntimeError("This Codex version cannot isolate a temporary request.")
        else:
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
        if scope and ephemeral:
            try:
                client.request("thread/unsubscribe", scope)
            except Exception:
                pass
        client.close()


if __name__ == "__main__":
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    sys.path.insert(0, os.environ["LOCAL_AGENTS_TIMER_ROOT"])
    from shared_codex import ProxyClient

    executable = os.environ.get("LOCAL_AGENTS_CODEX_PATH") or str(
        Path(os.environ["LOCALAPPDATA"]) / "Programs/OpenAI/Codex/bin/codex.exe"
    )
    run(ProxyClient(executable, timeout=15), json.load(sys.stdin))
