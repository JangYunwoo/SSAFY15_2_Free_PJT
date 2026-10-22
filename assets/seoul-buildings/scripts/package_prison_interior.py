"""Package the interior only after geometry and route validation."""
import json,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];name='seodaemun_prison_interior'
report=json.loads((ROOT/'reports/validation.json').read_text());record=next(r for r in report['assets'] if r['file']==name+'.glb')
route=json.loads((ROOT/'reports/prison-interior-navigation.json').read_text())
assert record['status']==route['status']=='PASS'
files=[f'sources/{name}.blend',f'exports/{name}.glb',f'exports/{name}.json',f'exports/{name}.navigation.json']
files += [f'renders/{name}_{suffix}.png' for suffix in ('hero','overview','upper','exhibit','viewer')]
files += ['docs/PRISON_INTERIOR_README.md','docs/PRISON_INTERIOR_QA.md','scripts/build_prison_interior.py','scripts/build_assets.py','scripts/package_prison_interior.py','reports/prison-interior-navigation.json']
out=ROOT/'packages/seodaemun-prison-interior-kit.zip'
out.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for rel in files:
        assert (ROOT/rel).is_file(),rel
        z.write(ROOT/rel,rel)
    z.writestr('reports/interior-validation.json',json.dumps(record,indent=2))
with zipfile.ZipFile(out) as z:assert z.testzip() is None
print(json.dumps({'zip':str(out),'bytes':out.stat().st_size,'files':len(files)+1}))
