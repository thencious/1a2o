"""Prepare the Signal linked-device runtime in the application's tools directory."""
import hashlib
import os
from pathlib import Path
import shutil
import tarfile
import tempfile
import urllib.request
import zipfile

from install import TOOLS

ROOT = TOOLS / "signal-runtime"
JAVA = ROOT / "jdk-25.0.5.1+2-jre" / "bin" / "java.exe"
CLI = ROOT / "signal-cli-0.14.10" / "lib"
PACKAGES = (
    ("https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_windows_hotspot_25.0.5.1_2.zip",
     "3260a1b9899f30ac80d737daafc053042c525249f52d066101fbf81d78d73f25", JAVA),
    ("https://github.com/AsamK/signal-cli/releases/download/v0.14.10/signal-cli-0.14.10.tar.gz",
     "706a57d9faae7525cf732936efdabf210146e3c83f9e8ae7e4e62f5946121c33", CLI / "signal-cli-0.14.10.jar"),
)


def prepare_signal():
    ROOT.mkdir(parents=True, exist_ok=True)
    for url, digest, executable in PACKAGES:
        if executable.is_file():
            continue
        with tempfile.TemporaryDirectory(dir=ROOT) as stage:
            archive = Path(stage) / "package"
            with urllib.request.urlopen(url, timeout=120) as source, archive.open("wb") as target:
                shutil.copyfileobj(source, target)
            with archive.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                    raise ValueError("Signal runtime integrity check failed.")
            if url.endswith(".zip"):
                with zipfile.ZipFile(archive) as source:
                    source.extractall(stage)
            else:
                with tarfile.open(archive) as source:
                    source.extractall(stage, filter="data")
            folder = executable.relative_to(ROOT).parts[0]
            os.replace(Path(stage) / folder, ROOT / folder)
    if not JAVA.is_file() or not CLI.is_dir():
        raise ValueError("The Signal runtime could not be prepared.")


def environment():
    return {**os.environ, "ONE_A_TWO_O_SIGNAL_JAVA": str(JAVA),
            "ONE_A_TWO_O_SIGNAL_LIBRARY": str(CLI / "*")}
