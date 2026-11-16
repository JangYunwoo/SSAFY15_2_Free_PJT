#!/usr/bin/env python3
"""그림 모드 미리 만든 차 (1116) — assets/agent-cars/3d 의 보기용 GLB(바퀴 포함)를 서버 리소스로 옮긴다.

python scripts/build-vehicle-presets.py [원본 폴더]
  원본: <폴더>/0X_*.preview.glb (바퀴 붙은 것: 바닥 y=0 이라 서버 GLB 검사를 통과) + renders/0X_*_q34.png
  결과: backend/src/main/resources/vehicle-presets/{id}.glb · {id}.png · catalog.json

GLB 는 장면 extras 만 바꾼다 (메시 · 재질 그대로):
  seoulislandVehicle = { wheels:'embedded', body:'preset', preset:id, paintSlots:[...], chassis }
  paintSlots = 재질 이름 중 칠할 수 있는 부위 (body 는 paint.primary, 나머지는 paint.parts)
"""
from __future__ import annotations

import json
import shutil
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "backend/src/main/resources/vehicle-presets"
SLOTS = ("body", "secondary", "trim", "light-head", "light-tail")  # 유리 · 바퀴는 칠하지 않음


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f"{path.name}: GLB 2.0 이 아님")
    json_len, json_type = struct.unpack_from("<II", data, 12)
    assert json_type == 0x4E4F534A
    doc = json.loads(data[20:20 + json_len])
    rest = data[20 + json_len:]
    return doc, rest


def write_glb(path: Path, doc: dict, rest: bytes) -> bytes:
    body = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    body += b" " * (-len(body) % 4)
    chunk = struct.pack("<II", len(body), 0x4E4F534A) + body
    out = struct.pack("<III", 0x46546C67, 2, 12 + len(chunk) + len(rest)) + chunk + rest
    path.write_bytes(out)
    return out


def measure(doc: dict) -> dict:
    lo, hi, tris = [1e9] * 3, [-1e9] * 3, 0
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            acc = doc["accessors"][prim["attributes"]["POSITION"]]
            lo = [min(a, b) for a, b in zip(lo, acc["min"])]
            hi = [max(a, b) for a, b in zip(hi, acc["max"])]
            count = doc["accessors"][prim["indices"]]["count"] if "indices" in prim else acc["count"]
            tris += count // 3
    return {"polygonCount": tris, "widthM": round(hi[0] - lo[0], 3), "heightM": round(hi[1] - lo[1], 3),
            "lengthM": round(hi[2] - lo[2], 3), "minY": lo[1]}


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets/agent-cars/3d"
    previews = sorted(src.glob("0*_*.preview.glb"))
    if not previews:
        raise SystemExit(f"{src}: 0X_*.preview.glb 가 없음")
    OUT.mkdir(parents=True, exist_ok=True)
    catalog = []
    for path in previews:
        preset = path.name[: -len(".preview.glb")]
        doc, rest = read_glb(path)
        if any(k in node for node in doc["nodes"] for k in ("matrix", "rotation", "scale", "translation", "children")):
            raise SystemExit(f"{preset}: 노드 변환이 있으면 안 됨")
        materials = [m.get("name") for m in doc["materials"]]
        slots = [s for s in SLOTS if s in materials]
        if "body" not in slots:
            raise SystemExit(f"{preset}: body 재질이 없음")
        scene = doc["scenes"][doc.get("scene", 0)]
        old = (scene.get("extras") or {}).get("seoulislandVehicle") or {}
        scene["extras"] = {"seoulislandVehicle": {"wheels": "embedded", "body": "preset", "preset": preset,
                                                  "paintSlots": slots, "chassis": old.get("chassis")}}
        doc.setdefault("asset", {})["generator"] = "seoulisland vehicle-presets"
        written = write_glb(OUT / f"{preset}.glb", doc, rest)
        m = measure(doc)
        if abs(m.pop("minY")) > 0.02:
            raise SystemExit(f"{preset}: 바닥이 y=0 이 아님")
        thumb = src / "renders" / f"{preset}_q34.png"
        if thumb.is_file():
            shutil.copyfile(thumb, OUT / f"{preset}.png")
        catalog.append({"id": preset, "glb": f"{preset}.glb", "thumbnail": f"{preset}.png" if thumb.is_file() else None,
                        "fileSizeBytes": len(written), "paintSlots": slots, **m})
        print(preset, m, len(written), slots)
    (OUT / "catalog.json").write_text(json.dumps({"schemaVersion": 1, "presets": catalog}, ensure_ascii=False, indent=1) + "\n",
                                      encoding="utf-8")


if __name__ == "__main__":
    main()
