import unittest
from unittest.mock import Mock, patch

from action_bridge import run


class FakeCodex:
    def __init__(self, account="chatgpt", provider=None):
        self.calls = []
        self.account = account
        self.provider = provider
        self.closed = False
        self.isolated = True
        self.events = iter([
            {"method": "item/completed", "params": {
                "threadId": "foreign", "turnId": "turn", "item": {"type": "agentMessage", "text": "wrong"}
            }},
            {"method": "item/completed", "params": {
                "threadId": "t", "turnId": "turn", "item": {"type": "agentMessage", "text": "answer"}
            }},
            {"method": "turn/completed", "params": {
                "threadId": "t", "turn": {"id": "turn", "status": "completed"}
            }},
        ])

    def request(self, method, params=None):
        self.calls.append((method, params))
        if method == "config/read":
            return {"config": {"model": "selected", "model_provider": self.provider}}
        if method == "account/read":
            return {"account": {"type": self.account, "email": "private@example.org"} if self.account else None}
        if method == "thread/start":
            return {"model": "selected", "thread": {"id": "t", "ephemeral": params.get("ephemeral")},
                    "isolatedDynamicTools": self.isolated}
        if method == "turn/start":
            return {"turn": {"id": "turn"}}
        return {}

    def next_event(self, timeout):
        return next(self.events)

    def close(self):
        self.closed = True


class ActionTests(unittest.TestCase):
    @patch("action_bridge.emit")
    def test_probe_does_not_send_a_prompt_or_expose_account_details(self, emit):
        client = FakeCodex()
        run(client, {"op": "status"})
        emit.assert_called_once_with({"model": "selected"})
        self.assertNotIn("thread/start", dict(client.calls))
        self.assertTrue(client.closed)

    @patch("action_bridge.emit")
    def test_never_uses_a_key_or_custom_endpoint_implicitly(self, emit):
        for client in [FakeCodex(None), FakeCodex("apiKey"), FakeCodex(provider="custom")]:
            run(client, {"op": "status"})
            emit.assert_called_with(None)
            with self.assertRaises(RuntimeError):
                run(client, {"ephemeral": True, "prompt": "sample"})
            self.assertNotIn("thread/start", dict(client.calls))

    @patch("action_bridge.emit")
    def test_background_session_is_temporary_and_isolated(self, emit):
        client = FakeCodex()
        run(client, {"ephemeral": True, "prompt": "sample"})
        calls = dict(client.calls)
        self.assertTrue(calls["thread/start"]["ephemeral"])
        self.assertTrue(calls["thread/start"]["isolatedDynamicTools"])
        self.assertEqual(calls["thread/start"]["sandbox"], "read-only")
        self.assertEqual(calls["turn/start"]["environments"], [])
        self.assertNotIn("thread/name/set", calls)
        self.assertEqual(calls["thread/unsubscribe"], {"threadId": "t"})
        self.assertEqual(emit.call_args.args[0]["item"]["text"], "answer")
        self.assertTrue(client.closed)

    def test_no_data_is_submitted_without_confirmed_isolation(self):
        client = FakeCodex()
        client.isolated = False
        with self.assertRaises(RuntimeError):
            run(client, {"ephemeral": True, "prompt": "sample"})
        self.assertNotIn("turn/start", dict(client.calls))
        self.assertIn("thread/unsubscribe", dict(client.calls))
        self.assertTrue(client.closed)

    @patch("action_bridge.emit")
    def test_explicit_agent_still_names_a_persistent_panel(self, _):
        client = FakeCodex()
        run(client, {"ephemeral": False, "prompt": "sample", "title": "Example"})
        calls = dict(client.calls)
        self.assertFalse(calls["thread/start"].get("ephemeral"))
        self.assertEqual(calls["thread/name/set"]["name"], "Example")
        self.assertNotIn("thread/unsubscribe", calls)

    @patch("action_bridge.emit")
    def test_cancels_an_incomplete_turn(self, _):
        client = FakeCodex()
        client.next_event = Mock(side_effect=TimeoutError)
        with self.assertRaises(TimeoutError):
            run(client, {"ephemeral": True, "prompt": "sample"})
        self.assertEqual([method for method, _ in client.calls][-2:], ["turn/interrupt", "thread/unsubscribe"])
        self.assertTrue(client.closed)
