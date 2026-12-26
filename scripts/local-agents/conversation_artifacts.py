"""Expose previews of files referenced by the current conversation."""
import base64
import mimetypes
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote
from io import BytesIO
from zipfile import ZipFile, BadZipFile
from xml.etree import ElementTree

from conversation_input import attachment_directory

MEDIA = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".svg",
    ".mp3", ".wav", ".ogg", ".oga", ".m4a", ".aac", ".flac", ".opus",
    ".mp4", ".webm", ".mov", ".m4v", ".ogv",
    ".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".md", ".txt", ".html",
}
SOURCE_TYPES = {".ts",".tsx",".js",".jsx",".py",".rs",".go",".java",".cpp",".c",".h",".css",".json",".toml",".yaml",".yml",".tex"}
MARKDOWN_LINK = re.compile(
    r'\]\(\s*(?:<([^>]+)>|((?:[^()\s]|\([^()]*\))+))'
    r"""(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)"""
)


class ThreadArtifacts:
    def __init__(self, cwd, thread_id=None):
        self.cwd = Path(cwd).resolve() if cwd else None
        self.attachments = attachment_directory(thread_id) if thread_id else None
        self.allowed = {}

    def observe(self, item):
        kind = item.get("type")
        if kind in ("agentMessage", "plan") or item.get("review"):
            for match in MARKDOWN_LINK.finditer(item.get("text") or item.get("review") or ""):
                self.register(match.group(1) or match.group(2))
        if kind in ("imageView", "imageGeneration"):
            self.register(item.get("savedPath") or item.get("path"), generated=kind == "imageGeneration")
        result = item.get("result")
        parts = item.get("content") if kind == "userMessage" else (
            result.get("content") if isinstance(result, dict) else None
        )
        for part in parts or []:
            if not isinstance(part, dict):
                continue
            if part.get("type") in ("localImage", "localAudio", "localVideo", "image", "audio", "video"):
                self.register(part.get("path") or part.get("url"))
            elif kind == "userMessage" and part.get("type") == "text":
                text = part.get("text", "")
                if isinstance(text, str) and text.startswith("Attached file: "):
                    self.register(text.removeprefix("Attached file: "), attachment=True)

    def register(self, raw, generated=False, attachment=False):
        if not isinstance(raw, str) or not raw or raw.startswith(("data:", "https:", "http:")):
            return
        raw = unquote(raw)
        if not raw or raw.startswith(("//", "\\\\")) or "://" in raw:
            return
        target = re.sub(r"(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$", "", raw)
        path = Path(target[1:] if re.match(r"^/[A-Za-z]:/", target) else target)
        # A link can be revealed without granting access to its contents.
        if not re.fullmatch(r"\.[a-zA-Z0-9]{1,16}", path.suffix):
            return
        if not path.is_absolute():
            if not self.cwd:
                return
            path = self.cwd / path
        try:
            path = path.resolve()
        except (ValueError, OSError):
            return
        if not (
            (self.cwd and path.is_relative_to(self.cwd))
            or (generated and path.is_relative_to(Path.home() / ".codex" / "generated_images"))
            or (attachment and self.attachments and path.is_relative_to(self.attachments))
        ):
            return
        self.allowed[raw] = path

    def resolve_file(self, raw):
        if not isinstance(raw, str):
            raise ValueError("Missing conversation file.")
        path = self.allowed.get(raw) or self.allowed.get(unquote(raw))
        if not path or path.resolve() != path:
            raise ValueError("This file is outside this conversation's preview scope.")
        if not path.is_file():
            raise ValueError("The conversation file is no longer available.")
        return path

    def reveal_path(self, raw):
        if not isinstance(raw, str) or not self.cwd or unquote(raw) in self.allowed:
            return self.resolve_file(raw)
        # Codex prints workspace-relative paths. It wraps both between words and
        # mid-word, so compare only with known references and reject ambiguity.
        def display_key(value):
            return "".join(value.replace("\\", "/").split())
        key = display_key(unquote(raw))
        matches = {
            path: reference for reference, path in self.allowed.items()
            if path.is_relative_to(self.cwd) and key in (
                display_key(path.relative_to(self.cwd).as_posix()),
                display_key(path.as_posix()),
                display_key(reference),
            )
        }
        if len(matches) != 1:
            raise ValueError("No unique matching file in this conversation.")
        return self.resolve_file(next(iter(matches.values())))

    def open_folder(self, raw):
        path = self.reveal_path(raw)
        if sys.platform == "win32":
            command = ["explorer.exe", "/select,", str(path)]
        elif sys.platform == "darwin":
            command = ["open", "-R", str(path)]
        else:
            command = ["xdg-open", str(path.parent)]
        subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def read(self, raw):
        path = self.resolve_file(raw)
        if path.suffix.lower() not in MEDIA | SOURCE_TYPES:
            raise ValueError("Open this file in its folder instead.")
        with path.open("rb") as stream:
            data = stream.read(16 * 1024 * 1024 + 1)
        if len(data) > 16 * 1024 * 1024:
            raise ValueError("This file exceeds the 16 MiB inline preview limit.")
        preview = None
        if path.suffix.lower() in SOURCE_TYPES:
            lines = data[:2_000_000].decode("utf-8",errors="replace").splitlines()
            match = re.search(r"(?:#L|:)(\d+)(?::\d+|-L?\d+)?$",raw)
            start = max(0,int(match.group(1))-6) if match else 0
            preview = "\n".join(f"{index+1:>4}  {line}" for index,line in enumerate(lines[start:start+100],start))
        if path.suffix.lower() in {".docx", ".pptx", ".xlsx"}:
            try:
                preview = office_preview(data, path.suffix.lower())
            except (ValueError, KeyError, OSError, BadZipFile, ElementTree.ParseError):
                pass
        return {"preview":preview,"name":path.name,"mime":mimetypes.guess_type(path.name)[0] or "application/octet-stream",
                "data":base64.b64encode(data).decode("ascii")}


def office_preview(data, extension):
    """Bound the XML expanded for a quick text preview. Preserve the original download."""
    with ZipFile(BytesIO(data)) as archive:
        budget = 4 * 1024 * 1024
        def xml(name):
            nonlocal budget
            info = archive.getinfo(name)
            if info.file_size > budget:
                raise ValueError("Preview exceeds expansion budget.")
            budget -= info.file_size
            return ElementTree.fromstring(archive.read(info))
        if extension == ".docx":
            doc = xml("word/document.xml")
            return "\n".join("".join(p.itertext()).strip() for p in doc.iterfind(".//{*}p"))[:30000]
        if extension == ".pptx":
            slides = [s for s in archive.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml",s)]
            slides.sort(key=lambda s:int(re.search(r"(\d+)\.xml",s).group(1)))
            return "\n\n".join("Slide " + str(i+1) + "\n" + "\n".join(n.text or "" for n in xml(slide).iterfind(".//{*}t")) for i,slide in enumerate(slides[:12]))[:30000]
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ["".join(item.itertext()) for item in xml("xl/sharedStrings.xml")]
        sheet = xml("xl/worksheets/sheet1.xml")
        rows = []
        for row in sheet.iterfind(".//{*}row"):
            cells = []
            for cell in row.findall("{*}c")[:32]:
                value = cell.findtext("{*}v") or "".join(t.text or "" for t in cell.iterfind(".//{*}t"))
                if cell.get("t") == "s" and value.isdecimal() and int(value) < len(strings):
                    value = strings[int(value)]
                cells.append(cell.get("r","") + " " + value)
            rows.append("   ".join(cells))
            if len(rows) == 100: break
        return "\n".join(rows)[:30000]
