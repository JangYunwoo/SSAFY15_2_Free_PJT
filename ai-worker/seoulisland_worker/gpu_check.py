"""`python -m seoulisland_worker.gpu_check`: can this venv see a CUDA GPU?

The local Spring backend runs this before it launches the worker, so a team
member without a usable NVIDIA GPU learns it at server start rather than when
their first car silently never generates. It must stay cheap and side-effect
free: import torch, ask CUDA, print one line, exit.

Output is a single tab-separated line on stdout that the backend parses:

    GPU_OK\t<device name>\t<torch version>\t<cuda version>
    GPU_FAIL\t<code>\t<detail>

The exit status mirrors it (0 on success) so a human running the module by
hand gets the same answer from `$?`.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass
from types import ModuleType
from typing import Callable

#: Failure codes the backend maps to a fix-it message. Keep in sync with
#: `LocalWorkerPreflight` in the backend.
TORCH_MISSING = "TORCH_MISSING"
CPU_ONLY_TORCH = "CPU_ONLY_TORCH"
CUDA_UNAVAILABLE = "CUDA_UNAVAILABLE"
GPU_NAME_UNAVAILABLE = "GPU_NAME_UNAVAILABLE"

EXIT_CODES = {
    TORCH_MISSING: 3,
    CPU_ONLY_TORCH: 4,
    CUDA_UNAVAILABLE: 5,
    GPU_NAME_UNAVAILABLE: 6,
}


@dataclass(frozen=True)
class GpuStatus:
    ok: bool
    code: str = ""
    detail: str = ""
    device: str = ""
    torch_version: str = ""
    cuda_version: str = ""

    def render(self) -> str:
        if self.ok:
            return "\t".join(("GPU_OK", self.device, self.torch_version, self.cuda_version))
        return "\t".join(("GPU_FAIL", self.code, _one_line(self.detail)))

    @property
    def exit_code(self) -> int:
        return 0 if self.ok else EXIT_CODES.get(self.code, 1)


def _one_line(text: str) -> str:
    return " ".join(str(text).split())


def _import_torch() -> ModuleType:
    import torch

    return torch


def probe(import_torch: Callable[[], ModuleType] | None = None) -> GpuStatus:
    try:
        torch = (import_torch or _import_torch)()
    except Exception as error:  # ImportError, or a broken DLL on Windows
        return GpuStatus(False, TORCH_MISSING, f"{type(error).__name__}: {error}")

    torch_version = str(getattr(torch, "__version__", "unknown"))
    cuda_version = getattr(getattr(torch, "version", None), "cuda", None)
    if not cuda_version:
        return GpuStatus(False, CPU_ONLY_TORCH, f"torch {torch_version} was built without CUDA")

    try:
        available = bool(torch.cuda.is_available())
    except Exception as error:
        return GpuStatus(False, CUDA_UNAVAILABLE, f"{type(error).__name__}: {error}")
    if not available:
        return GpuStatus(
            False,
            CUDA_UNAVAILABLE,
            f"torch.cuda.is_available() == False (torch {torch_version}, CUDA {cuda_version})",
        )

    try:
        device = str(torch.cuda.get_device_name(0)).strip()
    except Exception as error:
        return GpuStatus(False, GPU_NAME_UNAVAILABLE, f"{type(error).__name__}: {error}")
    if not device:
        return GpuStatus(False, GPU_NAME_UNAVAILABLE, "torch.cuda.get_device_name(0) returned nothing")

    return GpuStatus(True, device=device, torch_version=torch_version, cuda_version=str(cuda_version))


def main() -> int:
    status = probe()
    print(status.render(), flush=True)
    return status.exit_code


if __name__ == "__main__":
    sys.exit(main())
