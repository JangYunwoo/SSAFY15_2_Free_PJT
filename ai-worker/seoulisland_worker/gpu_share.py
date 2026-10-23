"""Share one GPU with the NPC relay (`npc-relay/relay.py`) on the same PC.

While Hunyuan runs, `busy()` keeps a marker file fresh in the temp directory and
asks the local Ollama to drop its loaded models. The relay sees the marker,
stops taking NPC answers and hands any it already claimed back to the server,
so another PC answers instead. When the shape is done the marker goes away and
the relay picks up again (Ollama reloads its model on the next answer, ~5-10 s).

Best effort only: no Ollama, no relay or an unwritable temp dir never fails a
job. `GPU_SHARE=false` turns it off. The file name and the 60 s staleness rule
are shared with `npc-relay/relay.py` — change both together.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
from typing import Iterator

log = logging.getLogger(__name__)

MARKER = Path(tempfile.gettempdir()) / "seoulisland-gpu-busy"
TOUCH_SECONDS = 10  # the relay treats a marker older than 60 s as left over from a crash
OLLAMA_TIMEOUT = 3


def enabled() -> bool:
    return os.environ.get("GPU_SHARE", "true").strip().lower() not in ("0", "false", "no")


def ollama_url() -> str:
    return os.environ.get("NPC_RELAY_OLLAMA", "http://127.0.0.1:11434").rstrip("/")


def unload_ollama(base: str | None = None) -> list[str]:
    """Ask Ollama to drop every loaded model now (keep_alive 0). Returns the names it was asked to drop"""
    base = base or ollama_url()
    try:
        with urllib.request.urlopen(f"{base}/api/ps", timeout=OLLAMA_TIMEOUT) as res:
            models = [m["name"] for m in json.loads(res.read() or b"{}").get("models", [])]
    except (OSError, ValueError, KeyError):
        return []  # Ollama is not running here
    for name in models:
        body = json.dumps({"model": name, "keep_alive": 0}).encode("utf-8")
        req = urllib.request.Request(f"{base}/api/generate", data=body, method="POST",
                                     headers={"Content-Type": "application/json"})
        try:
            urllib.request.urlopen(req, timeout=OLLAMA_TIMEOUT).close()
        except OSError as error:
            log.warning("event=gpu_share_unload_failed model=%s error=%s", name, type(error).__name__)
    return models


@contextlib.contextmanager
def busy(marker: Path = MARKER) -> Iterator[None]:
    """Mark the GPU as taken by 3D generation for the duration of the block"""
    if not enabled():
        yield
        return
    stop = threading.Event()
    try:
        marker.write_text(json.dumps({"pid": os.getpid(), "since": time.time()}), encoding="utf-8")
    except OSError as error:
        log.warning("event=gpu_share_marker_failed error=%s", type(error).__name__)
        yield
        return

    def touch() -> None:
        while not stop.wait(TOUCH_SECONDS):
            with contextlib.suppress(OSError):
                os.utime(marker)

    threading.Thread(target=touch, daemon=True, name="gpu-share").start()
    dropped = unload_ollama()
    if dropped:
        log.info("event=gpu_share_unloaded models=%s", ",".join(dropped))
    try:
        yield
    finally:
        stop.set()
        with contextlib.suppress(OSError):
            marker.unlink()
