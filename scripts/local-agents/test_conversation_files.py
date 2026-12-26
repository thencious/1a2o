import base64
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from zipfile import ZipFile

from conversation_artifacts import ThreadArtifacts
from conversation_input import turn_input


class ConversationFilesTest(unittest.TestCase):
    def test_preview_requires_a_reference_from_this_thread_and_workspace(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            workspace = root / "project"
            workspace.mkdir()
            for path in [root / "private.txt", workspace / "unreferenced.txt", workspace / "report final.txt"]:
                path.write_text("sample", encoding="utf-8")
            scope = ThreadArtifacts(workspace)
            scope.observe({"type": "agentMessage", "text": "[Report](<report final.txt>) [Other](../private.txt)"})
            result = scope.read("report final.txt")
            self.assertEqual(base64.b64decode(result["data"]), b"sample")
            for path in ["../private.txt", "unreferenced.txt"]:
                with self.assertRaises(ValueError):
                    scope.read(path)

    def test_folder_is_derived_from_the_same_registered_file_as_the_preview(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            workspace = root / "project"
            folder = workspace / "exports & drafts"
            folder.mkdir(parents=True)
            file = folder / "mist on hills.png"
            file.write_bytes(b"image")
            (folder / "private.png").write_bytes(b"other")
            (root / "outside.png").write_bytes(b"other")
            scope = ThreadArtifacts(workspace)
            scope.observe({"type": "agentMessage", "text": "![result](<exports & drafts/mist on hills.png>) ![](../outside.png)"})
            reference = "exports%20%26%20drafts/mist%20on%20hills.png"
            self.assertEqual(scope.read(reference)["name"], file.name)
            with patch("conversation_artifacts.sys.platform", "win32"), patch("conversation_artifacts.subprocess.Popen") as launch:
                scope.open_folder(reference)
                self.assertEqual(launch.call_args.args[0], ["explorer.exe", "/select,", str(file.resolve())])
                file.unlink()
                for invalid in (reference, "../outside.png", str(folder), "exports & drafts/private.png", "https://test/a.png", None):
                    with self.assertRaises(ValueError):
                        scope.open_folder(invalid)
                self.assertEqual(launch.call_count, 1)

    def test_wrapped_terminal_and_chat_links_reveal_the_same_model_without_read_access(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            model = root / "CAD models" / "washer - wider slots.stl"
            model.parent.mkdir()
            model.touch()
            scope = ThreadArtifacts(root)
            ref = model.as_posix()
            scope.observe({"type": "agentMessage", "text": f"[Open the modified STL](<{ref}>)"})
            for label in [ref, "CAD\nmodels/washer - wi\nder slots.stl"]:
                self.assertEqual(scope.reveal_path(label), model)
            with self.assertRaises(ValueError):
                scope.read(ref)
            with self.assertRaises(ValueError):
                scope.reveal_path("other.stl")
            scope.observe({"type": "agentMessage", "text":"[Other](<CAD models/washer - widerslots.stl>)"})
            with self.assertRaises(ValueError):
                scope.reveal_path("CAD models/washer - wider\nslots.stl")

    def test_generated_media_keeps_folder_access_without_decoding_the_inline_result(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            root = home / ".codex" / "generated_images"
            root.mkdir(parents=True)
            generated = root / "chart.png"
            with generated.open("wb") as stream:
                stream.truncate(16 * 1024 * 1024 + 1)
            scope = ThreadArtifacts(home / "project")
            with patch("conversation_artifacts.Path.home", return_value=home):
                scope.observe({"type":"imageGeneration", "result":"inline", "savedPath":str(generated)})
            with self.assertRaisesRegex(ValueError, "16 MiB"):
                scope.read(str(generated))
            with patch("conversation_artifacts.sys.platform", "win32"), patch("conversation_artifacts.subprocess.Popen") as launch:
                scope.open_folder(str(generated))
                self.assertEqual(launch.call_args.args[0], ["explorer.exe", "/select,", str(generated.resolve())])

    def test_local_media_attachments_are_scoped_to_their_conversation(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict("os.environ", {"LOCALAPPDATA":temp}):
            original = {"files":[{"name":"sample movie.mp4", "mime":"video/mp4", "data":"YQ=="}]}
            parts = turn_input(original, "one")
            path = parts[0]["text"].removeprefix("Attached file: ")
            selected = ThreadArtifacts(Path(temp) / "workspace", "one")
            other = ThreadArtifacts(Path(temp) / "workspace", "two")
            for scope in (selected, other):
                scope.observe({"type":"userMessage", "content":parts})
            self.assertEqual(selected.read(path)["data"], "YQ==")
            with self.assertRaises(ValueError):
                other.open_folder(path)

    def test_media_links_and_tool_attachments_share_the_preview_scope(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            scope = ThreadArtifacts(root)
            for name in ("sound.wav","demo.webm","inline.svg","other.avif"):
                (root / name).write_bytes(b"sample")
            scope.observe({"type":"mcpToolCall","result":{"content":[{"type":"audio","path":"sound.wav"}]}})
            scope.observe({"type":"userMessage","content":[{"type":"localVideo","path":"demo.webm"}]})
            scope.observe({"type":"agentMessage","text":"[Chart](inline.svg) ![Other](other.avif)"})
            for name in ("sound.wav","demo.webm","inline.svg","other.avif"):
                self.assertEqual(scope.read(name)["name"],name)
                self.assertEqual(scope.resolve_file(name).parent,root.resolve())

    def test_accepts_media_titles_and_numbered_exports(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "chart (2).svg"
            path.write_bytes(b"svg")
            scope = ThreadArtifacts(temp)
            scope.observe({"type":"agentMessage","text":'![Chart](chart%20(2).svg "Updated")'})
            self.assertEqual(scope.resolve_file("chart%20(2).svg"), path.resolve())

    def test_office_preview_preserves_the_original_file(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "sample.xlsx"
            with ZipFile(path, "w") as workbook:
                workbook.writestr("xl/worksheets/sheet1.xml", '<worksheet><sheetData><row><c r="B2"><v>42</v></c></row></sheetData></worksheet>')
            scope = ThreadArtifacts(temp)
            scope.observe({"type": "agentMessage", "text": "[Sheet](sample.xlsx)"})
            result = scope.read("sample.xlsx")
            self.assertEqual(result["preview"], "B2 42")
            self.assertEqual(base64.b64decode(result["data"]), path.read_bytes())

    def test_native_image_audio_and_skill_inputs_preserve_their_types(self):
        files = [
            {"name": "photo.png", "mime": "image/png", "data": "YQ=="},
            {"name": "sound.wav", "mime": "audio/wav", "data": "Yg=="},
            {"name": "diagram", "kind": "skill", "path": "/skills/diagram"},
        ]
        inputs = turn_input({"text": "Look at these", "files": files}, "sample-thread")
        self.assertEqual([part["type"] for part in inputs], ["text", "image", "audio", "skill"])
        self.assertEqual(inputs[1]["url"], "data:image/png;base64,YQ==")
        self.assertEqual(inputs[3]["path"], "/skills/diagram")

    def test_invalid_attachment_is_reported_before_submission(self):
        with self.assertRaises(ValueError):
            turn_input({"files": [{"name": "bad.jpg", "mime": "image/jpeg", "data": "invalid!"}]}, "sample")


if __name__ == "__main__":
    unittest.main()
