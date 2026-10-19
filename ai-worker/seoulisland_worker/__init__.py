"""Seoul Island AI worker: turns vehicle photographs into platform-ready GLBs.

A client, not a server. It polls the Spring backend's `/internal/v1` queue,
runs a generation provider on the local GPU, normalises the result into the
platform's coordinate conventions, and reports back.
"""

__version__ = "0.1.0"
