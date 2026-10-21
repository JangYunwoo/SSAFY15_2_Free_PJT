"""Assemble the independently usable Dongnimmun asset package."""
import json
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
report=json.loads((ROOT/'reports'/'validation.json').read_text())
record=next(r for r in report['assets'] if r['file']=='dongnimmun_gate.glb')
assert record['status']=='PASS'
files=['sources/dongnimmun_gate.blend','exports/dongnimmun_gate.glb','exports/dongnimmun_gate.json',
       'renders/dongnimmun_gate_hero.png','renders/dongnimmun_gate_rear.png','renders/dongnimmun_gate_viewer.png',
       'docs/DONGNIMMUN_README.md','docs/DONGNIMMUN_QA.md','scripts/build_dongnimmun.py','scripts/build_assets.py',
       'scripts/package_dongnimmun.py']
out=ROOT/'packages'/'dongnimmun-gate-kit.zip'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for rel in files:
        assert (ROOT/rel).is_file(),rel
        archive.write(ROOT/rel,rel)
    archive.writestr('reports/dongnimmun-validation.json',json.dumps(record,indent=2))
with zipfile.ZipFile(out) as archive:assert archive.testzip() is None
print(json.dumps({'zip':str(out),'bytes':out.stat().st_size,'files':len(files)+1}))
