from unittest import TestCase
from unittest.mock import Mock
from conversation_history import browse_conversation, open_conversation, MissingConversation, terminal_conversation


class ConversationSessionTests(TestCase):
    def test_browse_only_reads_the_selected_saved_thread(self):
        client = Mock()
        client.request.side_effect = [{"thread": {"id": "a"}}, {"data": [{"id": "turn"}]}]
        _, page, fresh = browse_conversation(client, "a")
        self.assertEqual(page["data"], [{"id": "turn"}])
        self.assertFalse(fresh)
        self.assertEqual([c.args[0] for c in client.request.call_args_list], ["thread/read", "thread/turns/list"])
        self.assertTrue(all(c.args[1]["threadId"] == "a" for c in client.request.call_args_list))

    def test_browse_cannot_fall_back_to_the_wrong_thread(self):
        client = Mock()
        client.request.return_value = {"thread": {"id": "b"}}
        with self.assertRaises(MissingConversation):
            browse_conversation(client, "a")
        self.assertEqual(client.request.call_count, 1)

    def test_existing_conversation_keeps_saved_turns(self):
        client = Mock()
        client.request.side_effect = [{"thread": {"id": "a"}}, {"data": [{"id": "turn"}]}]
        resumed, history, fresh = open_conversation(client, "a")
        self.assertEqual(resumed["thread"]["id"], "a")
        self.assertEqual(history["data"][0]["id"], "turn")
        self.assertFalse(fresh)

    def test_unpersisted_thread_uses_its_own_loaded_session(self):
        client = Mock()
        client.request.side_effect = [RuntimeError("no rollout found for thread id a"),
                                      {"thread": {"id": "a", "status": {"type": "idle"}}}]
        resumed, history, fresh = open_conversation(client, "a")
        self.assertEqual(resumed["thread"]["id"], "a")
        self.assertEqual(history["data"], [])
        self.assertTrue(fresh)

    def test_late_rollout_on_history_request_keeps_attached_conversation(self):
        client = Mock()
        client.request.side_effect = [{"thread": {"id": "a"}}, RuntimeError("no rollout found for thread id a")]
        _, history, fresh = open_conversation(client, "a")
        self.assertEqual(history["data"], [])
        self.assertTrue(fresh)

    def test_a_discarded_session_never_falls_back_to_another_thread(self):
        client = Mock()
        client.request.side_effect = [RuntimeError("no rollout found for thread id a"),
                                      RuntimeError("thread not loaded: a"),
                                      {"data": ["b"], "nextCursor": None}]
        with self.assertRaises(MissingConversation):
            open_conversation(client, "a")
        self.assertTrue(all(c.args[0] != "thread/start" for c in client.request.call_args_list))

    def test_older_daemon_checks_all_loaded_pages(self):
        client = Mock()
        client.request.side_effect = [RuntimeError("no rollout found for thread id a"),
                                      RuntimeError("thread not loaded: a"),
                                      {"data": ["b"], "nextCursor": "next"}, {"data": ["a"]}]
        _, _, fresh = open_conversation(client, "a")
        self.assertTrue(fresh)
        self.assertEqual(client.request.call_args.args[1]["cursor"], "next")

    def test_failure_reading_history_is_not_silenced(self):
        client = Mock()
        client.request.side_effect = [{"thread": {"id": "a"}}, RuntimeError("unavailable")]
        with self.assertRaisesRegex(RuntimeError, "unavailable"):
            open_conversation(client, "a")


    def test_never_guess_between_matching_title_prefixes(self):
        client = Mock()
        client.request.return_value = {"data": ["prefix-a", "prefix-b"]}
        self.assertIsNone(terminal_conversation(client,"prefix-"))
        client.request.assert_called_once()

    def test_resolve_short_title_using_exact_name_from_loaded_thread(self):
        client = Mock()
        client.request.side_effect = [
            {"data": ["other"], "nextCursor": "next"},
            {"data": ["prefix-1"]},
            {"thread":{"id": "prefix-1", "status":{"type":"idle"}, "name":"Launch checklist", "preview":"Old"}},
        ]
        self.assertEqual(terminal_conversation(client,"prefix-"),
                         {"id":"prefix-1","title":"Launch checklist","cwd":None,"saved":False})
