import unittest
from unittest.mock import Mock

from conversation_history import detail_request, display_items, history_params


class ConversationHistoryTests(unittest.TestCase):
    def test_scrollback_and_opening_a_chat_keep_images_and_tool_logs_out_of_the_first_frame(self):
        for cursor in [None, "previous"]:
            params = history_params("conversation", cursor)
            self.assertEqual(params["itemsView"], "summary")
            self.assertTrue(params["deferImages"])
            self.assertEqual(params.get("cursor"), cursor)
            self.assertEqual(params["sortDirection"], "desc")

    def test_activity_remains_pageable_and_expanding_output_stays_in_its_panel(self):
        method, params = detail_request("local", {
            "type": "turnItems", "turnId": "turn", "threadId": "other", "cursor": "earlier",
        })
        self.assertEqual(method, "thread/items/list")
        self.assertEqual(params["threadId"], "local")
        self.assertEqual(params["cursor"], "earlier")
        self.assertTrue(params["deferOutput"]["commandExecution"])
        self.assertTrue(params["deferOutput"]["mcpToolCall"])
        artifacts = Mock()
        page = display_items({"data": [{
            "item": {"id": "shell", "type": "commandExecution", "command": "demo", "commandActions": ["demo"]},
            "turnId": "turn", "outputDeferred": True,
        }], "nextCursor": "previous"}, artifacts)
        item = page["data"][0]
        self.assertEqual(item["command"], "demo")
        self.assertNotIn("commandActions", item)
        self.assertEqual(page["nextCursor"], "previous")
        artifacts.observe.assert_called_once_with(item)
        method, params = detail_request("local", {
            "type": "savedOutput", **item["outputRef"], "threadId": "other",
        })
        self.assertEqual(method, "thread/items/read")
        self.assertEqual(params["threadId"], "local")
        self.assertEqual(params["turnId"], "turn")
        self.assertEqual(params["itemIds"], ["shell"])

    def test_image_read_only_requests_one_image_from_the_panel(self):
        ref = {
            "type": "savedImage", "threadId": "other", "turnId": "t", "itemId": "i",
            "index": 0, "sourceKey": "s",
        }
        method, params = detail_request("local", ref)
        self.assertEqual(method, "thread/image/read")
        self.assertEqual(params, {
            "threadId": "local", "turnId": "t", "itemId": "i", "index": 0, "sourceKey": "s",
        })
        for invalid in [None, -1, "0", True]:
            with self.assertRaises(ValueError):
                detail_request("local", {**ref, "index": invalid})
