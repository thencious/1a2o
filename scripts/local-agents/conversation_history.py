"""Page saved Codex history without putting full transcripts on the live socket."""


from pathlib import Path


def history_params(thread_id, cursor=None, limit=12):
    # Full turns can exceed the proxy's 16 MiB message limit even on a short page.
    # Keep the initial transcript, scrollback, catch-up and quoting on the same path.
    return {
        "threadId": thread_id, "limit": limit, "sortDirection": "desc",
        "itemsView": "summary", "deferImages": True,
        **({"cursor": cursor} if cursor else {}),
    }


def loaded_threads(client):
    cursor = None
    while True:
        page = client.request("thread/loaded/list", {"limit": 100, **({"cursor": cursor} if cursor else {})})
        yield from page["data"]
        if not page.get("nextCursor") or page["nextCursor"] == cursor:
            return
        cursor = page["nextCursor"]


def terminal_conversation(client, prefix):
    # The terminal title is a hint, never authorization to switch to an
    # arbitrary saved chat. Match exactly one live session in this daemon.
    matches = [tid for tid in loaded_threads(client) if tid.startswith(prefix)]
    if len(matches) != 1:
        return None
    thread_id = matches[0]
    result = client.request("thread/read", {"threadId": thread_id, "includeTurns": False})
    thread = result["thread"]
    if thread.get("id") != thread_id or thread.get("status", {}).get("type") == "notLoaded":
        return None
    path = thread.get("path")
    return {"id": thread_id, "cwd": thread.get("cwd"), "saved": bool(path and Path(path).is_file()),
            "title": thread.get("name") or (thread.get("preview") or "").split("\n")[0][:150]}


class MissingConversation(RuntimeError):
    """The CLI has left an empty session or the saved thread was removed."""


def browse_conversation(client, thread_id):
    """Read the same paginated transcript without attaching a live session."""
    saved = client.request("thread/read", {"threadId": thread_id, "includeTurns": False})
    if saved["thread"].get("id") != thread_id:
        raise MissingConversation("The selected conversation is no longer available.")
    return saved, client.request("thread/turns/list", history_params(thread_id)), False


def open_conversation(client, thread_id):
    scope = {"threadId": thread_id}
    resumed = None
    try:
        resumed = client.request("thread/resume", {**scope, "excludeTurns": True})
        history = client.request("thread/turns/list", history_params(thread_id))
        return resumed, history, False
    except RuntimeError as error:
        if "no rollout found" not in str(error).lower():
            raise

    # A valid CLI session has no rollout until Codex persists its first turn.
    # Look up this exact ID, even if many other terminals are running.
    if resumed is None:
        try:
            resumed = client.request("thread/read", {**scope, "includeTurns": False})
        except RuntimeError as error:
            if not any(code in str(error).lower() for code in ("not loaded", "no rollout", "not found")):
                raise
        if not resumed or resumed["thread"].get("status", {}).get("type") == "notLoaded":
            if thread_id not in loaded_threads(client):
                raise MissingConversation("This conversation is no longer loaded. Check the CLI or choose a saved conversation.")
            resumed = {"thread": {"id": thread_id, "status": {"type": "idle"}}}
    return resumed, {"data": []}, True


def detail_request(thread_id, message):
    # Only the panel determines the thread. Never accept an arbitrary RPC or a
    # second thread ID from a saved attachment reference.
    turn = message.get("turnId")
    if not isinstance(turn, str) or not turn:
        raise ValueError("Missing conversation turn.")
    scope = {"threadId": thread_id, "turnId": turn}
    if message["type"] == "turnItems":
        cursor = message.get("cursor")
        return "thread/items/list", {
            **scope, "limit": 24, "sortDirection": "desc", "deferImages": True,
            "deferOutput": {"commandExecution": True, "mcpToolCall": True},
            **({"cursor": cursor} if isinstance(cursor, str) else {}),
        }
    item = message.get("itemId")
    if not isinstance(item, str) or not item:
        raise ValueError("Missing conversation item.")
    if message["type"] == "savedOutput":
        return "thread/items/read", {**scope, "itemIds": [item], "deferImages": True}
    index = message.get("index")
    if message["type"] != "savedImage" or type(index) is not int or index < 0:
        raise ValueError("Invalid saved image.")
    source = message.get("sourceKey")
    return "thread/image/read", {
        **scope, "itemId": item, "index": index,
        **({"sourceKey": source} if isinstance(source, str) else {}),
    }


def display_items(page, artifacts):
    items = []
    for entry in page["data"]:
        item = entry["item"]
        # commandActions repeats the full script and is not used by the editor.
        item.pop("commandActions", None)
        if entry.get("outputDeferred"):
            item["outputRef"] = {"turnId": entry["turnId"], "itemId": item["id"]}
        artifacts.observe(item)
        items.append(item)
    return {"data": items, "nextCursor": page.get("nextCursor")}
