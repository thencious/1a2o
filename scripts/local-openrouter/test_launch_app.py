import unittest
from unittest.mock import patch, Mock
import launch_app


class StartupTests(unittest.TestCase):
    @patch.object(launch_app, "HTTPConnection")
    def test_local_health_check_does_not_follow_redirects_or_accept_other_apps(self, connection):
        server = connection.return_value
        response = server.getresponse.return_value
        response.getheader.return_value = "1a2o"
        for status, body in [(302, b'{"status":"ok"}'), (200, b"HTML"), (200, b'{"ok":true}'), (200, b'{"status":true}')]:
            response.status = status
            response.read.return_value = body
            self.assertFalse(launch_app.application_ready())
        response.read.return_value = b'{"status":"ok"}'
        self.assertTrue(launch_app.application_ready())
        response.getheader.return_value = "other"
        self.assertFalse(launch_app.application_ready())
        connection.assert_called_with("127.0.0.1", 3000, timeout=0.25)
        self.assertTrue(all(c.args == ("GET", "/api/health") for c in server.request.call_args_list))
        self.assertEqual(server.close.call_count, 6)

    @patch.object(launch_app, "HTTPConnection")
    def test_legacy_rollback_also_needs_the_original_identity_check(self, connection):
        server = connection.return_value
        health = Mock(status=200)
        health.read.return_value = b'{"status":"ok"}'
        health.getheader.return_value = None
        for body, expected in [(b'{"ok":true}', True), (b'{"ok":1}', False)]:
            legacy = Mock(status=200)
            legacy.read.return_value = body
            server.getresponse.side_effect = [health, legacy]
            self.assertIs(launch_app.application_ready(), expected)
            server.request.assert_called_with("GET", "/api/auth/ok")

    @patch.object(launch_app, "activate_app", return_value=False)
    @patch.object(launch_app, "open_app")
    @patch.object(launch_app, "start_services")
    @patch.object(launch_app, "application_ready", return_value=True)
    def test_ready_ui_opens_without_waiting_for_background_workers(self, ready, start, open_app, activate):
        launch_app.main([])
        start.assert_called_once_with(wait=False)
        open_app.assert_called_once_with([])

    @patch.object(launch_app, "activate_app", return_value=False)
    @patch.object(launch_app, "show_startup_window")
    @patch.object(launch_app, "open_app")
    @patch.object(launch_app, "start_services")
    @patch.object(launch_app, "application_ready", return_value=False)
    def test_cold_start_displays_window_before_waiting_for_services(self, ready, start, open_app, window, activate):
        order = []
        start.side_effect = lambda **kwargs: order.append(("start", kwargs["wait"]))
        open_app.side_effect = lambda arguments: order.append(("open", arguments))
        launch_app.main(["mailto:person@example.com"])
        start.assert_not_called()
        open_app.assert_not_called()
        begin, finish = window.call_args.args
        begin()
        finish()
        self.assertEqual(order, [("start", True), ("open", ["mailto:person@example.com"])])

    @patch.object(launch_app, "application_ready")
    @patch.object(launch_app, "show_startup_window")
    @patch.object(launch_app, "start_services")
    @patch.object(launch_app, "activate_app", return_value=True)
    def test_existing_window_is_focused_without_waiting_for_health_checks(self, activate, start, window, ready):
        self.assertTrue(launch_app.main([]))
        start.assert_called_once_with(wait=False)
        window.assert_not_called()
        ready.assert_not_called()

    @patch.object(launch_app, "activate_app", return_value=True)
    @patch.object(launch_app.subprocess, "run", return_value=Mock(returncode=0))
    def test_browser_handoff_does_not_wait_for_services_a_second_time(self, run, activate):
        launch_app.open_app(["mailto:person@example.com"])
        command = run.call_args.args[0]
        self.assertIn("--services-ready", command)
        self.assertIn("mailto:person@example.com", command)

    @patch.object(launch_app, "open_app")
    @patch.object(launch_app, "start_services")
    def test_background_startup_never_opens_a_window(self, start, open_app):
        launch_app.main(["--services-only"])
        start.assert_called_once_with(wait=True)
        open_app.assert_not_called()


if __name__ == "__main__":
    unittest.main()
