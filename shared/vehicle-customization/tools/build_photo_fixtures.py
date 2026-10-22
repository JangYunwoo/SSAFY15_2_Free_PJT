"""사진 분석 golden fixtures (Phase 0, 통합 리드 도구).

    python shared/vehicle-customization/tools/build_photo_fixtures.py

실제 차 사진 대신 결정적으로 그린 합성 사진을 만든다. 차 옆모습(몸통·창·타이어·하이라이트·그림자)을
배경(하늘·도로) 위에 그리고, 각 사진의 기대 결과를 `fixtures/photo-cases.v1.json` 에 적는다.
기대 색은 CIELAB ΔE76 허용 오차로 비교한다 (worker 의 resize·JPEG 손실을 허용).
Pillow 만 쓴다. 같은 Pillow 로 다시 돌리면 같은 파일이 나온다 (seed 고정 노이즈).
"""

from __future__ import annotations

import json
import random
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "fixtures" / "photos"


def background(w: int, h: int, sky=(150, 190, 230), ground=(120, 120, 124)) -> Image.Image:
    img = Image.new("RGB", (w, h))
    px = img.load()
    horizon = int(h * 0.62)
    for y in range(h):
        if y < horizon:
            t = y / horizon
            c = tuple(int(sky[i] * (1 - 0.25 * t) + 255 * 0.25 * t) for i in range(3))
        else:
            t = (y - horizon) / (h - horizon)
            c = tuple(int(ground[i] * (1 - 0.2 * t)) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def car(draw: ImageDraw.ImageDraw, x0: int, y0: int, length: int, body, *, stripe=None, highlight=True) -> None:
    """옆에서 본 차. (x0, y0) 는 차체 왼쪽 위, length 는 전장(px)."""
    L, Hh = length, int(length * 0.28)
    shade = tuple(int(c * 0.55) for c in body)
    draw.rounded_rectangle([x0, y0, x0 + L, y0 + Hh], radius=int(Hh * 0.35), fill=body)
    draw.rounded_rectangle([x0 + int(L * 0.22), y0 - int(Hh * 0.55), x0 + int(L * 0.72), y0 + int(Hh * 0.1)],
                           radius=int(Hh * 0.3), fill=body)
    draw.polygon([(x0 + int(L * 0.28), y0 - int(Hh * 0.42)), (x0 + int(L * 0.46), y0 - int(Hh * 0.42)),
                  (x0 + int(L * 0.46), y0 + int(Hh * 0.02)), (x0 + int(L * 0.25), y0 + int(Hh * 0.02))], fill=(40, 52, 64))
    draw.polygon([(x0 + int(L * 0.49), y0 - int(Hh * 0.42)), (x0 + int(L * 0.64), y0 - int(Hh * 0.42)),
                  (x0 + int(L * 0.69), y0 + int(Hh * 0.02)), (x0 + int(L * 0.49), y0 + int(Hh * 0.02))], fill=(40, 52, 64))
    draw.rectangle([x0 + 6, y0 + int(Hh * 0.78), x0 + L - 6, y0 + Hh], fill=shade)  # 아래 그림자
    if stripe:
        draw.rectangle([x0 + 8, y0 + int(Hh * 0.40), x0 + L - 8, y0 + int(Hh * 0.55)], fill=stripe)
    if highlight:
        draw.rectangle([x0 + int(L * 0.08), y0 + int(Hh * 0.08), x0 + int(L * 0.9), y0 + int(Hh * 0.14)], fill=(250, 250, 250))
    r = int(Hh * 0.42)
    for cx in (x0 + int(L * 0.2), x0 + int(L * 0.8)):
        cy = y0 + Hh
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(22, 22, 24))
        draw.ellipse([cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2], fill=(170, 170, 175))


def noise(img: Image.Image, amount: int, seed: int) -> Image.Image:
    rnd = random.Random(seed)
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            n = rnd.randint(-amount, amount)
            px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
    return img


def scene(body, *, w=960, h=640, length=640, x0=None, y0=None, stripe=None, highlight=True, seed=1, bg=None) -> Image.Image:
    img = bg or background(w, h)
    d = ImageDraw.Draw(img)
    x0 = (w - length) // 2 if x0 is None else x0
    y0 = int(h * 0.5) if y0 is None else y0
    car(d, x0, y0, length, body, stripe=stripe, highlight=highlight)
    return noise(img, 4, seed)


def save(name: str, img: Image.Image, fmt: str, **kw) -> str:
    OUT.mkdir(parents=True, exist_ok=True)
    buf = BytesIO()
    img.save(buf, fmt, **kw)
    (OUT / name).write_bytes(buf.getvalue())
    return name


def gps_exif(orientation: int | None = None) -> bytes:
    ex = Image.Exif()
    if orientation:
        ex[274] = orientation
    ex[0x8825] = {1: "N", 2: (37.0, 33.0, 59.0), 3: "E", 4: (126.0, 58.0, 41.0)}  # GPSInfo (서울시청 근처)
    ex[0x010F] = "FixtureCam"
    return ex.tobytes()


RED, BLUE, GREEN, YELLOW = (198, 30, 50), (40, 90, 200), (40, 150, 70), (240, 200, 30)


def main() -> None:
    cases = []

    def case(file, expect, note, **extra):
        cases.append({"file": f"photos/{file}", "note": note, "expect": expect, **extra})

    case(save("red-car.jpg", scene(RED), "JPEG", quality=92), {"status": "COMPLETED", "bodyColor": "#C61E32", "maxDeltaE": 12}, "기본 빨간 차 (JPEG)")
    case(save("red-car.png", scene(RED, seed=2), "PNG"), {"status": "COMPLETED", "bodyColor": "#C61E32", "maxDeltaE": 12}, "PNG")
    case(save("red-car.webp", scene(RED, seed=3), "WEBP", quality=92), {"status": "COMPLETED", "bodyColor": "#C61E32", "maxDeltaE": 12}, "WebP")
    blue = scene(BLUE, seed=4)
    d = ImageDraw.Draw(blue)
    d.rectangle([200, 335, 760, 352], fill=(255, 255, 255))  # 강한 반사광
    d.rectangle([180, 470, 780, 500], fill=(10, 14, 30))      # 깊은 그림자
    case(save("blue-highlight-shadow.jpg", blue, "JPEG", quality=92),
         {"status": "COMPLETED", "bodyColor": "#285AC8", "maxDeltaE": 14, "notBodyColor": ["#FFFFFF", "#0A0E1E"]},
         "반사광·그림자에 대표색이 끌려가지 않음")
    orange_bg = background(960, 640, sky=(245, 120, 20), ground=(230, 110, 30))
    case(save("green-on-orange.jpg", scene(GREEN, length=560, bg=orange_bg, seed=5), "JPEG", quality=92),
         {"status": "COMPLETED", "bodyColor": "#28964A", "maxDeltaE": 14, "notBodyColor": ["#F57814"]}, "배경이 대표색으로 뽑히지 않음")
    case(save("yellow-stripe.png", scene(YELLOW, stripe=(20, 20, 20), seed=6), "PNG"),
         {"status": "COMPLETED", "bodyColor": "#F0C81E", "maxDeltaE": 14, "pattern": "stripe-01", "secondaryColor": "#141414", "secondaryMaxDeltaE": 18},
         "단순 가로 줄무늬")
    dark = scene(RED, seed=7).point(lambda v: int(v * 0.12))
    case(save("dark.jpg", dark, "JPEG", quality=92), {"status": "FAILED", "errorCode": "IMAGE_QUALITY_TOO_LOW", "reason": "dark", "retryable": False}, "어두운 사진")
    case(save("blurry.jpg", scene(RED, seed=8).filter(ImageFilter.GaussianBlur(14)), "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "IMAGE_QUALITY_TOO_LOW", "reason": "blur", "retryable": False}, "흐린 사진")
    case(save("small-car.jpg", scene(RED, length=150, x0=400, y0=420, seed=9), "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "VEHICLE_TOO_SMALL", "retryable": False}, "차가 너무 작음")
    two = background(1280, 640)
    dd = ImageDraw.Draw(two)
    car(dd, 60, 330, 520, RED)
    car(dd, 700, 330, 520, BLUE)
    case(save("two-cars.jpg", noise(two, 4, 10), "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "MULTIPLE_VEHICLES", "retryable": False}, "여러 주요 전경 객체")
    case(save("empty.jpg", noise(background(960, 640), 4, 11), "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "NO_VEHICLE_FOUND", "retryable": False}, "차가 없음")
    rotated = scene(RED, seed=12).transpose(Image.Transpose.ROTATE_90)  # 픽셀은 누워 있고 EXIF 6 이 세우라고 함
    case(save("exif-rotated.jpg", rotated, "JPEG", quality=92, exif=gps_exif(orientation=6)),
         {"status": "COMPLETED", "bodyColor": "#C61E32", "maxDeltaE": 12, "exifOrientationApplied": True, "gpsRemoved": True},
         "EXIF orientation 6 + GPS 메타데이터")
    case(save("tiny.png", scene(RED, w=200, h=150, length=120, seed=13), "PNG"),
         {"status": "REJECTED", "errorCode": "UNSUPPORTED_IMAGE", "reason": "too-small"}, "최소 해상도 미만")
    (OUT / "png-named-jpg.jpg").write_bytes((OUT / "red-car.png").read_bytes())
    case("png-named-jpg.jpg", {"status": "REJECTED", "errorCode": "UNSUPPORTED_IMAGE", "reason": "mime-mismatch", "declaredMime": "image/jpeg"},
         "선언 MIME 과 실제 포맷 불일치", declaredMime="image/jpeg")
    (OUT / "truncated.jpg").write_bytes((OUT / "red-car.jpg").read_bytes()[:4000])
    case("truncated.jpg", {"status": "REJECTED", "errorCode": "UNSUPPORTED_IMAGE", "reason": "corrupt"}, "손상된 파일")
    # 9단계: 가림 · 잘림
    case(save("cropped-car.jpg", scene(RED, length=700, x0=520, seed=14), "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "VEHICLE_OCCLUDED", "reason": "cropped", "retryable": False}, "차가 사진 오른쪽 밖으로 잘림")
    blocked = scene(BLUE, seed=15)
    blocked.paste(noise(background(960, 640), 4, 16).crop((440, 0, 520, 640)), (440, 0))  # 차 가운데를 배경 같은 기둥이 가림
    case(save("blocked-car.jpg", blocked, "JPEG", quality=92),
         {"status": "FAILED", "errorCode": "VEHICLE_OCCLUDED", "reason": "blocked", "retryable": False}, "앞을 가린 기둥에 차가 둘로 나뉨")
    doc = {
        "kind": "PhotoAnalysisGoldenCases",
        "description": "worker 사진 분석 기대 결과. bodyColor 는 sRGB → CIELAB(D65) ΔE76 <= maxDeltaE. REJECTED 는 입력 검사에서 거부(job FAILED, retryable=false)되는 경우. 생성: tools/build_photo_fixtures.py",
        "colorTolerance": "CIELAB ΔE76",
        "cases": cases,
    }
    (ROOT / "fixtures" / "photo-cases.v1.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(len(cases), "photo fixtures")


if __name__ == "__main__":
    main()
