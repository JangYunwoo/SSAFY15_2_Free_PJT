"""Entry point: `python -m seoulisland_worker`.

Settings come from the environment only — there are no command-line options,
because the worker runs as a service and a service is configured by its unit
file, not by an operator's shell history.
"""

from __future__ import annotations

import logging
import os
import sys

from .config import ConfigError, WorkerConfig
from .loop import WorkerLoop
from .vehicle_image.contract import ContractUnavailable


def configure_logging() -> None:
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        stream=sys.stdout,
    )


def main() -> int:
    configure_logging()
    logger = logging.getLogger("seoulisland_worker")
    try:
        config = WorkerConfig.from_env()
    except ConfigError as error:
        logger.error("configuration error: %s", error)
        return 2

    # Safe: WorkerConfig.__repr__ masks the secret.
    logger.info("starting with %s", config)
    if config.game_input_only:
        from .game_input_runner import GameInputRunner
        import time
        runner = GameInputRunner(config)
        runner.load()
        if not runner.ready:
            return 2
        try:
            while True:
                try:
                    runner.poll()
                except Exception:
                    logger.warning("correction service connection unavailable")
                time.sleep(config.poll_interval_seconds)
        except KeyboardInterrupt:
            return 0
    try:
        loop = WorkerLoop(config)
    except ContractUnavailable as error:
        # PHOTO_ANALYSIS_ENABLED needs shared/vehicle-customization; refuse to
        # start rather than claim analysis jobs the worker cannot validate.
        logger.error("photo analysis contract unavailable: %s", error)
        return 2
    loop.install_signal_handlers()
    try:
        loop.run()
    except KeyboardInterrupt:  # pragma: no cover - interactive only
        logger.info("interrupted")
    except Exception:
        logger.exception("worker crashed")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
