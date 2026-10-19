"""Put the worker package on `sys.path` for both unittest and pytest.

`python -m unittest discover -s tests` inserts `tests/` — not the project root
— into `sys.path`, so the package would not be importable. Each test module
imports this one first; pytest picks it up automatically under its usual name.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Without a handler, `logging`'s last-resort writer dumps every WARNING the
# failure-path tests deliberately provoke onto stderr. `assertLogs` swaps this
# out while it is active, so log assertions still work.
logging.getLogger("seoulisland_worker").addHandler(logging.NullHandler())
