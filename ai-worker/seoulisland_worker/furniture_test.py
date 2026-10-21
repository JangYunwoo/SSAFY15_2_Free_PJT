"""Local-only furniture image-to-GLB experiment using the existing Hunyuan provider.

Run from ai-worker: python -m seoulisland_worker.furniture_test
This service never changes player inventories or calls the vehicle job API.
"""
from __future__ import annotations

import base64
import binascii
import io
import json
import logging
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

MAX_BODY = 4 * 1024 * 1024
SIZES = {"chair": 0.8, "table": 1.4, "sofa": 2.2, "cabinet": 1.2, "other": 1.2}


def decode_input(body):
    from PIL import Image, UnidentifiedImageError
    category = body.get("category")
    if category not in SIZES:
        raise ValueError("가구 종류를 선택해 주세요.")
    image = body.get("image", "")
    if not isinstance(image, str) or not image.startswith("data:image/png;base64,"):
        raise ValueError("PNG 그림이 필요해요.")
    try:
        data = base64.b64decode(image.split(",", 1)[1], validate=True)
        with Image.open(io.BytesIO(data)) as source:
            if source.format != "PNG" or max(source.size) > 2048 or min(source.size) < 16:
                raise ValueError("그림은 16~2048픽셀 PNG여야 해요.")
            result = source.convert("RGBA")
    except (binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ValueError("그림 파일을 읽지 못했어요.") from error
    return category, result


def normalize_furniture(mesh, category):
    import numpy as np
    from .normalize import assert_conventions
    result = mesh.copy()
    if len(result.vertices) == 0 or len(result.faces) == 0 or not np.isfinite(result.vertices).all():
        raise ValueError("생성된 가구 모양이 올바르지 않아요.")
    low, high = result.bounds
    spans = high - low
    if min(spans) <= 1e-6:
        raise ValueError("입체 형태를 만들지 못했어요. 다른 각도의 그림으로 시도해 주세요.")
    # Furniture uses its longest horizontal edge, rather than a car's Z length.
    result.apply_scale(SIZES[category] / max(spans[0], spans[2]))
    low, high = result.bounds
    result.apply_translation([-(low[0] + high[0]) / 2, -low[1], -(low[2] + high[2]) / 2])
    if assert_conventions(result):
        raise ValueError("가구의 크기와 바닥 위치 검증에 실패했어요.")
    return result


class FurnitureJobs:
    def __init__(self, output, provider_factory=None):
        self.output = Path(output)
        self.output.mkdir(parents=True, exist_ok=True)
        self.jobs = {}
        self.lock = threading.Lock()
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.provider = None
        self.provider_factory = provider_factory or self._hunyuan

    @staticmethod
    def _hunyuan():
        from .config import WorkerConfig
        from .providers.hunyuan import HunyuanProvider
        repo = os.environ.get("HUNYUAN_REPO", "")
        if not repo or not Path(repo).is_dir():
            raise RuntimeError("HUNYUAN_REPO에 Hunyuan3D-2 설치 폴더를 설정해 주세요.")
        try:
            import torch
            import trimesh
            import scipy
        except ImportError as error:
            raise RuntimeError("AI 실행 패키지가 없어요. ai-worker의 GPU 설치 안내를 확인해 주세요.") from error
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA GPU를 사용할 수 없어요.")
        provider = HunyuanProvider(WorkerConfig(hunyuan_repo=repo, low_vram=True))
        provider._prepare_environment()
        # Upstream snapshot_download fetches both CKPT and safetensors (~9 GB).
        # Only the fp16 safetensors actually loaded by this provider are needed.
        from .furniture_models import prepare_models
        model_root = Path(os.environ["HY3DGEN_MODELS"])
        prepare_models(model_root)
        provider.load()
        return provider

    def submit(self, category, image):
        with self.lock:
            if any(j["status"] in {"QUEUED", "RUNNING"} for j in self.jobs.values()):
                raise RuntimeError("가구를 생성하고 있어요. 완료된 뒤 다시 시도해 주세요.")
            if len(self.jobs) >= 20:
                raise RuntimeError("테스트는 실행당 20개까지 가능해요. 결과를 내려받은 뒤 테스트 서버를 재시작해 주세요.")
            job_id = str(uuid.uuid4())
            self.jobs[job_id] = {"jobId": job_id, "status": "QUEUED", "progressPercent": 0}
        self.pool.submit(self._run, job_id, category, image)
        return self.get(job_id)

    def get(self, job_id):
        with self.lock:
            return dict(self.jobs[job_id])

    def update(self, job_id, **values):
        with self.lock:
            self.jobs[job_id].update(values)

    def _run(self, job_id, category, image):
        try:
            from .providers import GenerationParams
            self.update(job_id, status="RUNNING", progressPercent=5)
            if self.provider is None:
                self.provider = self.provider_factory()
            self.update(job_id, progressPercent=15)
            generated = self.provider.generate({"FRONT": image}, GenerationParams())
            mesh = normalize_furniture(generated.mesh, category)
            if generated.vertex_colors is not None:
                from .photo_colors import export_color_glb
                glb = export_color_glb(mesh, generated.vertex_colors)
            else:
                glb = mesh.export(file_type="glb")
            (self.output / f"{job_id}.glb").write_bytes(glb)
            self.update(job_id, status="SUCCEEDED", progressPercent=100,
                        artifact={"modelUrl": f"/furniture-test/models/{job_id}.glb"},
                        dimensions={"width": float(mesh.extents[0]), "height": float(mesh.extents[1]), "depth": float(mesh.extents[2])})
        except Exception as error:
            message = str(error) if isinstance(error, (ValueError, RuntimeError)) else "AI 생성 중 오류가 발생했어요. 테스트 서버 로그를 확인해 주세요."
            self.update(job_id, status="FAILED", errorMessage=message, progressPercent=0)
            import logging
            logging.exception("Furniture generation failed")


def handler_for(jobs):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            logging.getLogger(__name__).debug(format, *args)

        def reply(self, status, data):
            payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_POST(self):
            # Requests come through Vite's same-origin proxy. Reject browser
            # cross-site submissions; this deliberately has no public CORS API.
            origin = self.headers.get("Origin")
            if origin and urlsplit(origin).hostname not in {"localhost", "127.0.0.1", "::1"}:
                return self.reply(403, {"message": "로컬 테스트에서만 사용할 수 있어요."})
            if self.path != "/furniture-test/jobs":
                return self.reply(404, {"message": "찾을 수 없어요."})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > MAX_BODY:
                    return self.reply(413, {"message": "그림 크기가 너무 커요."})
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError("잘못된 요청이에요.")
                category, image = decode_input(body)
                self.reply(202, jobs.submit(category, image))
            except (ValueError, TypeError) as error:
                self.reply(400, {"message": str(error)})
            except RuntimeError as error:
                self.reply(409, {"message": str(error)})

        def do_GET(self):
            path = urlsplit(self.path).path
            if path == "/furniture-test/health":
                return self.reply(200, {"service": "hunyuan-furniture-test", "scope": "preview-only"})
            if path.startswith("/furniture-test/jobs/"):
                try:
                    return self.reply(200, jobs.get(path.rsplit("/", 1)[1]))
                except KeyError:
                    return self.reply(404, {"message": "작업을 찾을 수 없어요. 테스트 서버가 재시작됐을 수 있어요."})
            if path.startswith("/furniture-test/models/"):
                name = path.rsplit("/", 1)[1]
                try:
                    job_id = str(uuid.UUID(name.removesuffix(".glb")))
                    if name != f"{job_id}.glb" or jobs.get(job_id)["status"] != "SUCCEEDED":
                        raise ValueError()
                    data = (jobs.output / name).read_bytes()
                except (ValueError, KeyError, OSError):
                    return self.reply(404, {"message": "모델을 찾을 수 없어요."})
                self.send_response(200)
                self.send_header("Content-Type", "model/gltf-binary")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            self.reply(404, {"message": "찾을 수 없어요."})
    return Handler


if __name__ == "__main__":
    import logging
    logging.basicConfig(level=logging.INFO)
    jobs = FurnitureJobs(Path(__file__).resolve().parents[1] / ".furniture-test-output")
    server = ThreadingHTTPServer(("127.0.0.1", 8091), handler_for(jobs))
    server.daemon_threads = True
    print("Furniture test: http://127.0.0.1:8091 (preview/download only)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        jobs.pool.shutdown(wait=False, cancel_futures=True)
