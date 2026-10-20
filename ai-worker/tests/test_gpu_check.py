"""The pre-launch CUDA probe the local backend runs before starting the worker."""

from __future__ import annotations

import io
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest import mock

import conftest  # noqa: F401  (puts the worker package on sys.path)

from seoulisland_worker import gpu_check


def fake_torch(*, cuda="12.1", available=True, name="NVIDIA GeForce RTX 4060", name_error=None):
    def get_device_name(index):
        if name_error is not None:
            raise name_error
        return name

    return SimpleNamespace(
        __version__="2.3.1+cu121",
        version=SimpleNamespace(cuda=cuda),
        cuda=SimpleNamespace(is_available=lambda: available, get_device_name=get_device_name),
    )


class GpuCheckTests(unittest.TestCase):
    def test_reports_the_device_name_when_cuda_is_usable(self):
        status = gpu_check.probe(lambda: fake_torch())
        self.assertTrue(status.ok)
        self.assertEqual(status.exit_code, 0)
        self.assertEqual(status.render(), "GPU_OK\tNVIDIA GeForce RTX 4060\t2.3.1+cu121\t12.1")

    def test_missing_torch_is_its_own_failure(self):
        def broken():
            raise ImportError("No module named 'torch'")

        status = gpu_check.probe(broken)
        self.assertFalse(status.ok)
        self.assertEqual(status.code, gpu_check.TORCH_MISSING)
        self.assertNotEqual(status.exit_code, 0)

    def test_cpu_only_torch_build_is_distinguished_from_a_missing_gpu(self):
        status = gpu_check.probe(lambda: fake_torch(cuda=None))
        self.assertEqual(status.code, gpu_check.CPU_ONLY_TORCH)

    def test_no_cuda_device_fails(self):
        status = gpu_check.probe(lambda: fake_torch(available=False))
        self.assertEqual(status.code, gpu_check.CUDA_UNAVAILABLE)
        self.assertIn("is_available() == False", status.detail)

    def test_unreadable_device_name_fails(self):
        status = gpu_check.probe(lambda: fake_torch(name_error=RuntimeError("CUDA error: unknown")))
        self.assertEqual(status.code, gpu_check.GPU_NAME_UNAVAILABLE)

        status = gpu_check.probe(lambda: fake_torch(name="  "))
        self.assertEqual(status.code, gpu_check.GPU_NAME_UNAVAILABLE)

    def test_failure_detail_stays_on_one_line(self):
        def broken():
            raise OSError("DLL load failed\nwhile importing torch")

        line = gpu_check.probe(broken).render()
        self.assertNotIn("\n", line)
        self.assertEqual(line.split("\t")[:2], ["GPU_FAIL", gpu_check.TORCH_MISSING])

    def test_main_prints_one_line_and_returns_the_exit_code(self):
        out = io.StringIO()
        with mock.patch.object(gpu_check, "_import_torch", lambda: fake_torch(available=False)):
            with redirect_stdout(out):
                code = gpu_check.main()
        self.assertEqual(code, gpu_check.EXIT_CODES[gpu_check.CUDA_UNAVAILABLE])
        self.assertTrue(out.getvalue().startswith("GPU_FAIL\tCUDA_UNAVAILABLE\t"))
        self.assertEqual(out.getvalue().count("\n"), 1)


if __name__ == "__main__":
    unittest.main()
