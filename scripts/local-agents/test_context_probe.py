import unittest
from unittest.mock import Mock

from context_probe import read_pages, visible_turn


class ContextProbeTests(unittest.TestCase):
    def test_turns_include_only_visible_chat_text(self):
        got = visible_turn({
            "id": "turn",
            "startedAt": 4,
            "completedAt": 7,
            "items": [
                {"type": "userMessage", "content": [
                    {"type": "text", "text": "Look at the chart"},
                    {"type": "localImage", "path": "private-file"},
                ]},
                {"type": "commandExecution", "aggregatedOutput": "private-output"},
                {"type": "reasoning", "text": "private-data"},
                {"type": "agentMessage", "text": "The target was met."},
            ],
        })
        self.assertEqual(got, {
            "id": "turn", "at": 7,
            "messages": [
                {"role": "user", "text": "Look at the chart"},
                {"role": "assistant", "text": "The target was met."},
            ],
        })

    def test_cursor_paging_does_not_open_a_panel(self):
        client = Mock()
        client.request.return_value = {"data": [], "nextCursor": "more"}
        self.assertEqual(
            read_pages(client, [{"id": "thread", "cursor": "page"}]),
            [{"turns": [], "cursor": "more"}],
        )
        client.request.assert_called_once()
        method, args = client.request.call_args.args
        self.assertEqual(method, "thread/turns/list")
        self.assertEqual(args["threadId"], "thread")
        self.assertEqual(args["cursor"], "page")
        self.assertEqual(args["sortDirection"], "desc")
        self.assertTrue(args["deferImages"])


if __name__ == "__main__":
    unittest.main()
