"""Verify the actual exported GLBs, including re-import into Blender."""
import bpy
import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
records = []
for path in sorted((ROOT / "exports").glob("*.glb")):
    data = path.read_bytes()
    magic, version, size = struct.unpack_from("<III", data)
    assert magic == 0x46546C67 and version == 2 and size == len(data), path
    length, kind = struct.unpack_from("<II", data, 12)
    assert kind == 0x4E4F534A
    doc = json.loads(data[20:20+length])
    assert not doc.get("animations")
    assert not doc.get("cameras")
    assert all("uri" not in image for image in doc.get("images", [])), "External texture dependency"
    assert all("uri" not in buffer for buffer in doc.get("buffers", []))
    if path.stem == "modern_white_villa":
        glazing = [m for m in doc["materials"] if "villa-glass" in m.get("name", "")]
        assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
        assert 0 < glazing[0]["pbrMetallicRoughness"]["baseColorFactor"][3] < 1
    if path.stem == "urban_corner_clinic":
        for material_name in ("clinic-glass", "balcony-glass"):
            glazing = [m for m in doc["materials"] if material_name in m.get("name", "")]
            assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
            assert 0 < glazing[0]["pbrMetallicRoughness"]["baseColorFactor"][3] < 1
    if path.stem == "aeki_furniture_store":
        assert not doc.get("images"), "AEKI asset must not contain photo textures"
        assert all("IKEA" not in n.get("name", "").upper() for n in doc.get("nodes", []))
        glazing = [m for m in doc["materials"] if "aeki-glass" in m.get("name", "")]
        assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
    if path.stem == "vovol_car_showroom":
        assert not doc.get("images"), "VOVOL must not contain source-photo textures"
        assert all("VOLVO" not in n.get("name", "").upper() for n in doc.get("nodes", []))
        glazing = [m for m in doc["materials"] if "vovol-glass" in m.get("name", "")]
        assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
        panels = [m for m in doc["materials"] if "vovol-panel-" in m.get("name", "")]
        assert len(panels) == 3 and all(max(m.get("emissiveFactor",[0])) > 0 for m in panels)
    if path.stem == "crimson_casino":
        assert not doc.get("images"), "Casino should not contain photo textures"
        for material_name in ("casino-neon", "casino-bulb"):
            emissive = [m for m in doc["materials"] if material_name in m.get("name", "")]
            assert len(emissive) == 1 and max(emissive[0].get("emissiveFactor", [0])) > 0
        glazing = [m for m in doc["materials"] if "casino-glass" in m.get("name", "")]
        assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
    if path.stem in {"yi_sun_sin_statue", "king_sejong_statue"}:
        assert not doc.get("images"), "Statues use authored geometry and PBR materials"
        node_names = [n.get("name", "") for n in doc.get("nodes", [])]
        for group in ("FIGURE", "PEDESTAL", "BRANDING"):
            assert any(group in name for name in node_names), (path.name, group)
    if path.stem == "noryangjin_market_interior":
        assert not doc.get("images"), "Interior must be self-contained authored geometry"
        glazing = [m for m in doc["materials"] if "tank-glass" in m.get("name", "")]
        assert len(glazing) == 1 and glazing[0].get("alphaMode") == "BLEND"
        navigation = json.loads(path.with_suffix(".navigation.json").read_text(encoding="utf-8"))
        assert len(navigation["interaction_points"]) == 12
        assert len(navigation["colliders"]) > 20
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    assert meshes, "No mesh"
    assert all(math.isfinite(c) for o in meshes for v in o.data.vertices for c in v.co)
    tris = 0
    zero_area = 0
    for obj in meshes:
        obj.data.calc_loop_triangles()
        tris += len(obj.data.loop_triangles)
        zero_area += sum(t.area < 1e-10 for t in obj.data.loop_triangles)
        assert all(abs(s-1) < 1e-5 for s in obj.scale)
    expected = json.loads(path.with_suffix(".json").read_text())
    assert tris == expected["triangles"], (tris, expected["triangles"])
    assert zero_area == 0, (path.name, zero_area)
    if path.stem == "dongnimmun_gate":
        from mathutils import Vector
        assert len(doc.get("images", [])) == 5, "Granite textures must be embedded"
        for group in ("ARCH_STRUCTURE", "BALUSTRADE", "FORECOURT_PILLARS", "INSCRIPTIONS", "SITE"):
            assert any(group in n.get("name", "") for n in doc.get("nodes", [])), group
        deps=bpy.context.evaluated_depsgraph_get()
        for x,z in [(x,z) for x in (-2.6,0,2.6) for z in (1,4,7)]+[(0,9.7)]:
            hit,*_=bpy.context.scene.ray_cast(deps,Vector((x,-11,z)),Vector((0,1,0)),distance=20)
            assert not hit,("Arch passage blocked",x,z)
        for x in (-4.6,4.6):
            hit,*_=bpy.context.scene.ray_cast(deps,Vector((x,-3,5)),Vector((0,1,0)),distance=6)
            assert hit,"Pier geometry missing"
    records.append({"file": path.name, "status": "PASS", "bytes": len(data),
                    "triangles_after_import": tris, "meshes": len(meshes),
                    "embedded_images": len(doc.get("images", [])),
                    "materials": len(doc.get("materials", [])),
                    "zero_area_triangles": zero_area,
                    "geometry_finite": True, "standalone": True})
expected_ids = {"bank_of_korea", "starbucks_curve_dt", "starbucks_timber_dt",
                "starbucks_garden_dt", "modern_white_villa", "urban_corner_clinic", "aeki_furniture_store",
                "vovol_car_showroom", "crimson_casino", "noryangjin_fish_market", "noryangjin_market_interior",
                "yi_sun_sin_statue", "king_sejong_statue", "dongnimmun_gate"}
assert {Path(r["file"]).stem for r in records} == expected_ids, "Missing or unexpected asset"
report = {"blender_version": bpy.app.version_string,
          "checks": "GLB2 header, local embedded resources, Blender reimport, triangle count, finite geometry, unit scale, nonzero triangles",
          "assets": records}
(ROOT / "reports").mkdir(parents=True, exist_ok=True)
(ROOT / "reports" / "validation.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print("VALIDATION_OK", json.dumps(report))
