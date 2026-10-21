"""Actual GPU smoke test; requires start-furniture-test.ps1 in another terminal."""
import argparse
import base64
import io
import json
import time
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw

parser = argparse.ArgumentParser()
parser.add_argument("--image", type=Path)
args = parser.parse_args()
if args.image:
    image = Image.open(args.image).convert("RGBA")
else:
    image = Image.new("RGBA", (512, 512), "white")
    draw = ImageDraw.Draw(image)
    for rectangle in [(140, 285, 168, 430), (330, 285, 358, 430), (180, 240, 205, 380), (365, 240, 390, 380)]:
        draw.rectangle(rectangle, fill="#986948")
    draw.rectangle((140, 100, 360, 255), fill="#70b9a2")
    draw.polygon([(140, 250), (330, 250), (390, 290), (170, 310), (140, 290)], fill="#70b9a2")
buffer = io.BytesIO(); image.save(buffer, format="PNG")
body = json.dumps({"category": "chair", "image": "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()}).encode()
base = "http://127.0.0.1:8091"
with urlopen(Request(base + "/furniture-test/jobs", data=body, headers={"Content-Type": "application/json"}), timeout=15) as response:
    job = json.load(response)
print("Job:", job["jobId"], flush=True)
deadline = time.monotonic() + 1800
last = None
while time.monotonic() < deadline:
    with urlopen(base + "/furniture-test/jobs/" + job["jobId"], timeout=15) as response:
        result = json.load(response)
    status = (result["status"], result.get("progressPercent"))
    if status != last:
        print(json.dumps(result, ensure_ascii=False), flush=True); last = status
    if result["status"] == "FAILED":
        raise SystemExit("생성 실패: " + result.get("errorMessage", "unknown"))
    if result["status"] == "SUCCEEDED":
        import trimesh
        destination = Path(__file__).parent / ".furniture-test-output" / "smoke-result.glb"
        with urlopen(base + result["artifact"]["modelUrl"], timeout=30) as response:
            destination.write_bytes(response.read())
        model = trimesh.load(destination, force="mesh")
        assert len(model.faces) > 0
        assert abs(model.bounds[0, 1]) < 1e-4
        print("GLB verified:", len(model.faces), "faces", destination.resolve(), flush=True)
        break
    time.sleep(2)
else:
    raise SystemExit("모델 준비·생성이 30분을 넘었어요. 테스트 서버 로그를 확인해 주세요.")
