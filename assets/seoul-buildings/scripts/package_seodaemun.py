"""Package the validated Seodaemun exterior with editable sources and previews."""
import json, zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
report=json.loads((ROOT/'reports/validation.json').read_text())
record=next(r for r in report['assets'] if r['file']=='seodaemun_prison.glb')
assert record['status']=='PASS'
files=['sources/seodaemun_prison.blend','exports/seodaemun_prison.glb','exports/seodaemun_prison.json',
       'renders/seodaemun_prison_hero.png','renders/seodaemun_prison_rear.png','renders/seodaemun_prison_viewer.png',
       'docs/SEODAEMUN_README.md','docs/SEODAEMUN_QA.md','scripts/build_seodaemun.py','scripts/build_assets.py',
       'scripts/package_seodaemun.py']
out=ROOT/'packages/seodaemun-prison-kit.zip'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for rel in files:
        assert (ROOT/rel).is_file(),rel
        z.write(ROOT/rel,rel)
    z.writestr('reports/seodaemun-validation.json',json.dumps(record,indent=2))
with zipfile.ZipFile(out) as z:assert z.testzip() is None
print(json.dumps({'zip':str(out),'bytes':out.stat().st_size,'files':len(files)+1}))
