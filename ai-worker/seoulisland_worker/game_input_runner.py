"""One correction at a time, on the existing worker's GPU execution thread."""
import base64
import logging
import time

from .backend import BackendClient
from .game_input import GameInputCorrector, VERSION
from .inputs import prepare_image
from .storage import download
from . import gpu_share

LOGGER = logging.getLogger(__name__)


class GameInputRunner:
    def __init__(self, config):
        self.config = config
        self.client = BackendClient(config)
        self.model = GameInputCorrector(config.game_input_sdxl_path, config.game_input_controlnet_path)
        self.ready = False

    def load(self):
        self.ready = False
        try:
            self.model.load()
            self.ready = True
        except Exception:
            # Error text can include local paths or model metadata. A separate
            # unavailable capability must not disable the generation provider.
            LOGGER.warning("game input correction unavailable: initialization failed")

    def poll(self):
        if not self.ready:
            return False
        _, job = self.client._post("/vehicle-input/claim", {"version": VERSION}, with_lease=False)
        if not job or not job.get("jobId"):
            return False
        started = time.monotonic()

        def checkpoint():
            if time.monotonic() - started > 150:
                raise TimeoutError("correction deadline")

        payload = {"leaseToken": job["leaseToken"], "failed": True}
        try:
            data = download(job["downloadUrl"], max_bytes=self.config.max_input_bytes,
                            expected_sha256=job["checksum"], timeout=self.config.http_timeout_seconds)
            image = prepare_image(data, job["mimeType"]).image
            with gpu_share.busy():
                png, _ = self.model.correct(image, checkpoint=checkpoint)
            if len(png) > 3_000_000:
                raise ValueError("correction output too large")
            payload = {"leaseToken": job["leaseToken"], "failed": False,
                       "png": base64.b64encode(png).decode("ascii")}
        except Exception:
            LOGGER.warning("game input correction failed")
        self.client._post(f"/vehicle-input/{job['jobId']}/complete", payload, with_lease=False)
        return True
