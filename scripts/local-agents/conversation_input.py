"""Convert explicit composer attachments to Codex user inputs."""
import base64
import hashlib
import os
import re
from tempfile import NamedTemporaryFile
from pathlib import Path

MAX_BYTES = 8 * 1024 * 1024
IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}

def attachment_directory(thread_id):
    root = Path(os.getenv("LOCALAPPDATA") or Path.home())
    return root / "1a2o" / "agent-attachments" / hashlib.sha256(thread_id.encode()).hexdigest()


def turn_input(message, thread_id):
    text = message.get("text", "")
    if not isinstance(text, str) or len(text) > 32000:
        raise ValueError("The message exceeds 32,000 characters.")
    parts = [{"type": "text", "text": text}] if text.strip() else []
    files = message.get("files", [])
    if not isinstance(files, list) or len(files) > 16:
        raise ValueError("Attach up to 16 files per message.")
    total = 0
    for file in files:
        if not isinstance(file, dict):
            raise ValueError("Invalid attachment.")
        name = file.get("name")
        if not isinstance(name, str) or not name or len(name) > 512:
            raise ValueError("Invalid attachment name.")
        if file.get("kind") == "chat" and isinstance(file.get("excerpt"), str):
            parts.append({"type":"text","text":f"Referenced conversation ({name}):\n" + file["excerpt"][:16000]})
            continue
        if file.get("kind") in ("skill","mention") and isinstance(file.get("path"), str):
            parts.append({"type":file["kind"],"name":name,"path":file["path"]})
            continue
        if file.get("kind") == "path" and isinstance(file.get("path"), str):
            parts.append({"type":"text","text":file["path"]})
            continue
        encoded = file.get("data")
        if not isinstance(encoded, str) or len(encoded) > (MAX_BYTES * 4 // 3 + 8):
            raise ValueError("Attachments exceed 8 MiB.")
        data = base64.b64decode(encoded, validate=True)
        total += len(data)
        if total > MAX_BYTES:
            raise ValueError("Attachments exceed 8 MiB.")
        mime = file.get("mime")
        if mime in {"audio/wav","audio/mpeg","audio/mp4","audio/ogg","audio/webm","audio/flac"}:
            parts.append({"type":"audio","url":f"data:{mime};base64,{encoded}"})
        elif mime in IMAGE_TYPES:
            parts.append({"type":"image","url":f"data:{mime};base64,{encoded}"})
        else:
            folder = attachment_directory(thread_id) / hashlib.sha256(data).hexdigest()
            folder.mkdir(parents=True, exist_ok=True)
            safe_name = re.sub(r'[^\w. -]', '_', name)[:120].rstrip(" .")
            path = folder / ("attachment-" + safe_name)
            if not path.is_file():
                with NamedTemporaryFile(dir=folder, delete=False) as temp:
                    temp.write(data)
                os.replace(temp.name, path)
            parts.append({"type":"text","text":f"Attached file: {path}"})
    if not parts:
        raise ValueError("Enter a message or add an attachment.")
    return parts
