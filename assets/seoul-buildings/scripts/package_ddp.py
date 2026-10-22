"""Package the validated DDP exterior."""
import json, zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
report=json.loads((ROOT/'reports/validation.json').read_text())
record=next(r for r in report['assets'] if r['file']=='ddp.glb')
assert record['status']=='PASS'
files=['sources/ddp.blend','exports/ddp.glb','exports/ddp.json',
       'renders/ddp_hero.png','renders/ddp_rear.png','renders/ddp_street.png','renders/ddp_viewer.png',
       'docs/DDP_README.md','docs/DDP_QA.md','scripts/build_ddp.py','scripts/build_assets.py','scripts/package_ddp.py']
out=ROOT/'packages/ddp-kit.zip'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for rel in files:
        assert (ROOT/rel).is_file(),rel
        z.write(ROOT/rel,rel)
    z.writestr('reports/ddp-validation.json',json.dumps(record,indent=2))
with zipfile.ZipFile(out) as z:assert z.testzip() is None
print(json.dumps({'zip':str(out),'bytes':out.stat().st_size,'files':len(files)+1}))
