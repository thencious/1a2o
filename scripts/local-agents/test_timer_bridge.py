import ast
import json
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

@dataclass
class FakeTask:
    id: str = ''
    default_timer: bool = False
    default_due: float | None = None
    delay: str = ''
    cwd: str = ''
    status: str = 'draft'
    message: str = ''
    due: float | None = None
    model: str = ''
    effort: str = 'Default'
    delivery_id: str = ''

class TimerTests(unittest.TestCase):
    def setUp(self):
        source = ast.parse(Path(__file__).with_name('timer_bridge.py').read_text(encoding='utf-8'))
        nodes = [node for node in source.body if isinstance(node, ast.FunctionDef)
                 and node.name in {'handle', 'set_timing', 'save_prompt', 'update_prompt', 'describe'}]
        self.starts = []
        self.scheduler = SimpleNamespace(tasks=[], start=lambda task, **options: self.starts.append(options), save=lambda: None)
        scope = {'scheduler': self.scheduler, 'time': SimpleNamespace(time=lambda: 1000), 'parse_delay': lambda value: sum(int(part) * factor for part, factor in zip(value.split(':'), [3600, 60])), 'Task': FakeTask, 'Path': Path, 'asdict': __import__('dataclasses').asdict, 'default_delay': lambda due, now: '1:00'}
        self.run_command = Mock()
        self.select_reset = Mock(return_value=None)
        scope.update(limit_snapshot=({}, ''), scheduler_reset=self.select_reset,
                     gate=SimpleNamespace(previews={}), is_weekly=lambda task: isinstance(task.delay,dict))
        scope.update(executable='codex', subprocess=SimpleNamespace(run=self.run_command, DEVNULL=-3), json=json)
        exec(compile(ast.Module(body=nodes, type_ignores=[]), '<timer-handler>', 'exec'), scope)
        self.handle = scope['handle']

    def test_default_schedule_uses_absolute_reset_deadline(self):
        self.select_reset.return_value = SimpleNamespace(send_at=604860)
        task = self.handle("timer", {"cwd": str(Path.cwd())})
        self.assertTrue(task["default_timer"])
        self.assertEqual(task["default_due"], 604860)
        self.assertEqual(self.starts, [])
        self.assertEqual(self.scheduler.tasks, [])
        self.handle("edit", {"taskId": task["id"], "message": "Go"})
        self.assertEqual(self.starts, [{"deadline": 604860}])

    def test_zero_delay_never_enqueues_an_immediate_send(self):
        with self.assertRaisesRegex(ValueError, 'future delay'):
            self.handle('timer', {'delay': '0:00'})
        self.assertEqual(self.scheduler.tasks, [])
        self.assertEqual(self.starts, [])

    def test_past_absolute_time_never_starts(self):
        with self.assertRaisesRegex(ValueError, 'future schedule'):
            self.handle('timer', {'due': 999})
        self.assertEqual(self.starts, [])

    def test_absolute_future_call_preserves_deadline(self):
        preview = self.handle('timer', {'due': 8200, 'cwd': str(Path.cwd())})
        self.assertEqual(self.starts, [])
        self.handle("edit", {"taskId": preview["id"], "message": "Go"})
        self.assertEqual(self.starts, [{'deadline': 8200}])
        self.assertFalse(self.scheduler.tasks[0].default_timer)

    def test_connect_uses_managed_daemon_start(self):
        self.run_command.return_value = SimpleNamespace(returncode=0, stdout='{"status":"started","backend":"pid"}')
        self.assertTrue(self.handle('ensure_server', {}))
        self.assertEqual(self.run_command.call_args.args[0], ['codex', 'app-server', 'daemon', 'start'])

    def test_connect_reports_a_server_outside_daemon_management(self):
        self.run_command.return_value = SimpleNamespace(returncode=0, stdout='{"status":"alreadyRunning"}')
        with self.assertRaisesRegex(RuntimeError, 'outside daemon management'):
            self.handle('ensure_server', {})

    def test_connect_accepts_current_managed_daemon_response(self):
        self.run_command.return_value = SimpleNamespace(
            returncode=0,
            stdout=json.dumps({
                "status": "alreadyRunning",
                "managedCodexPath": "codex.exe",
                "socketPath": "app-server-control.sock",
                "appServerVersion": "0.177.4",
            }),
        )
        self.assertTrue(self.handle('ensure_server', {}))

if __name__ == '__main__':
    unittest.main()
