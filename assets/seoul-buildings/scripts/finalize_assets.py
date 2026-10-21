"""Finish existing editable scenes without rebuilding thousands of components."""
import bpy
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("building_kit", Path(__file__).with_name("build_assets.py"))
kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kit)
args = sys.argv[sys.argv.index("--")+1:]
kit.ASSET = args[0]
bpy.ops.wm.open_mainfile(filepath=str(ROOT / "sources" / (kit.ASSET+".blend")))
kit.M = {mat.name.removeprefix("MAT-"): mat for mat in bpy.data.materials}
if "bronze" not in kit.M:
    kit.material("bronze", (.39, .25, .12), .4, 1)
if "SERVICE_DETAILS" not in bpy.data.collections:
    kit.rear_details()
if kit.ASSET == "bank_of_korea":
    for obj in bpy.context.scene.objects:
        for mod in obj.modifiers:
            if mod.type == "BEVEL":
                mod.segments = 1
kit.render(kit.ASSET+"_hero")
kit.export_asset()
kit.render(kit.ASSET+"_rear", back=True, draft=True)
