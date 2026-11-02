#!/usr/bin/env python3
"""Build lossless WebP alternatives for the battle environment runtime glTFs."""

import argparse
import json
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1] / "public" / "battle-assets"


def runtime_files():
    layout = json.loads((ROOT / "exports/arena_layout.json").read_text(encoding="utf-8"))
    kit = json.loads((ROOT / layout["environment"]["kit"]).read_text(encoding="utf-8"))
    return [ROOT / model["runtimeFile"] for model in kit["models"].values()]


def convert(check=False):
    pngs = set()
    webps = set()
    verified = set()
    for gltf_path in runtime_files():
        data = json.loads(gltf_path.read_text(encoding="utf-8"))
        images = data.get("images", [])
        by_uri = {image.get("uri"): index for index, image in enumerate(images)}
        alternatives = {}
        for index, image in list(enumerate(images)):
            uri = image.get("uri", "")
            if not uri.lower().endswith(".png"):
                continue
            webp_uri = uri[:-4] + ".webp"
            source = (gltf_path.parent / uri).resolve()
            target = (gltf_path.parent / webp_uri).resolve()
            pngs.add(source)
            webps.add(target)
            if target not in verified:
                if not check:
                    with Image.open(source) as bitmap:
                        bitmap.save(target, "WEBP", lossless=True, method=6, exact=True)
                if not target.is_file():
                    raise FileNotFoundError(target)
                with Image.open(source) as original, Image.open(target) as compressed:
                    if original.convert("RGBA").tobytes() != compressed.convert("RGBA").tobytes():
                        raise ValueError(f"lossless verification failed: {target}")
                verified.add(target)
            webp_index = by_uri.get(webp_uri)
            if webp_index is None:
                webp_index = len(images)
                images.append({**image, "mimeType": "image/webp", "uri": webp_uri})
                by_uri[webp_uri] = webp_index
            alternatives[index] = webp_index
        for texture in data.get("textures", []):
            webp_index = alternatives.get(texture.get("source"))
            if webp_index is not None:
                texture.setdefault("extensions", {})["EXT_texture_webp"] = {"source": webp_index}
        if alternatives:
            used = data.setdefault("extensionsUsed", [])
            if "EXT_texture_webp" not in used:
                used.append("EXT_texture_webp")
        if not check:
            gltf_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    png_bytes = sum(path.stat().st_size for path in pngs)
    webp_bytes = sum(path.stat().st_size for path in webps)
    if webp_bytes >= png_bytes:
        raise ValueError("WebP alternatives did not reduce delivery size")
    print(json.dumps({"pngBytes": png_bytes, "webpBytes": webp_bytes, "savedBytes": png_bytes - webp_bytes, "files": len(webps)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    convert(parser.parse_args().check)
