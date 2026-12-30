"""Offline speech for browsers without voices, such as Chromium on a Raspberry Pi."""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Optional

MAX_SPEECH_LENGTH = 120


def speech_engine() -> Optional[str]:
    for name in ("espeak-ng", "espeak", "say"):
        path = shutil.which(name)
        if path:
            return path
    return None


def _command(engine: str, output: Path) -> list[str]:
    # Text goes in on stdin so it can never be read as a command-line option.
    if Path(engine).name == "say":
        return [engine, "-o", str(output), "--file-format=WAVE", "--data-format=LEI16@22050", "-f", "-"]
    return [engine, "-v", "en-gb", "-s", "145", "-w", str(output), "--stdin"]


@lru_cache(maxsize=64)
def synthesise(text: str) -> Optional[bytes]:
    engine = speech_engine()
    if not engine:
        return None
    with tempfile.TemporaryDirectory() as folder:
        output = Path(folder) / "speech.wav"
        try:
            subprocess.run(
                _command(engine, output),
                input=text.encode("utf-8"),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=8,
                check=True,
            )
            return output.read_bytes()
        except (OSError, subprocess.SubprocessError):
            return None


def clean_speech(text: str) -> str:
    return " ".join("".join(ch if ch.isprintable() else " " for ch in text).split())[:MAX_SPEECH_LENGTH]
