"""Fetch only the public safetensors used by the local furniture experiment.

Use stdlib HTTP because the hub client's bulk downloader stalled on this
Windows environment. Verify the upstream LFS SHA-256 before publishing a file.
"""
import hashlib
import json
import logging
import os
from pathlib import Path
from urllib.request import urlopen

LOGGER = logging.getLogger(__name__)


def digest(path):
    result = hashlib.sha256()
    with Path(path).open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def prepare_models(root):
    for repo, folder in [
        ("tencent/Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv-turbo"),
        ("tencent/Hunyuan3D-2", "hunyuan3d-vae-v2-0-turbo"),
    ]:
        with urlopen(f"https://huggingface.co/api/models/{repo}/tree/main/{folder}", timeout=30) as response:
            entries = {row["path"].rsplit("/", 1)[-1]: row for row in json.load(response)}
        for name in ["config.yaml", "model.fp16.safetensors"]:
            info = entries[name]
            expected = info.get("lfs", {}).get("oid")
            if name.endswith("safetensors") and (not expected or len(expected) != 64):
                raise RuntimeError("공식 모델의 검증 정보를 확인하지 못했어요.")
            target = Path(root) / repo / folder / name
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists() and target.stat().st_size == info["size"] and (not expected or digest(target) == expected):
                continue
            temporary = target.with_suffix(target.suffix + ".download")
            total = 0
            checksum = hashlib.sha256()
            with urlopen(f"https://huggingface.co/{repo}/resolve/main/{folder}/{name}", timeout=60) as response, temporary.open("wb") as output:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    output.write(chunk); checksum.update(chunk); total += len(chunk)
                    if total > info["size"]:
                        raise RuntimeError("모델 파일 크기가 검증 정보와 달라요.")
                    if total % (256 * 1024 * 1024) == 0:
                        LOGGER.info("%s/%s: %d / %d MB", repo, name, total // 1048576, info["size"] // 1048576)
            if total != info["size"] or (expected and checksum.hexdigest() != expected):
                raise RuntimeError("모델 다운로드 검증에 실패했어요. 다시 시도해 주세요.")
            os.replace(temporary, target)
            LOGGER.info("Verified %s/%s", repo, name)
