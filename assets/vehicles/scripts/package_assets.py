"""Package only final deliverables and verify their ZIP contents."""
from pathlib import Path
import json
import zipfile
import hashlib

ROOT=Path(__file__).resolve().parents[1]
repo=ROOT.parents[1]
report=json.loads((ROOT/'reports'/'validation.json').read_text())
glb=ROOT/'exports'/'compact_hatchback.glb'
assert report['status']=='PASS'
assert hashlib.sha256(glb.read_bytes()).hexdigest()==report['sha256']
files=[ROOT/'README.md',ROOT/'DESIGN.md',ROOT/'viewer.html',ROOT/'serve.mjs',
       ROOT/'sources'/'compact_hatchback.blend',glb,ROOT/'exports'/'compact_hatchback.json',
       ROOT/'reports'/'validation.json',ROOT/'reports'/'QA.md',
       ROOT.parent/'seoul-buildings'/'scripts'/'build_assets.py']
files+=list((ROOT/'scripts').glob('*.py'))
files+=[ROOT/'renders'/f'compact_hatchback_{v}.png' for v in ['hero','rear','side','lights','viewer']]
output=ROOT/'packages'/'compact-hatchback-kit.zip'
output.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for f in files:
        assert f.is_file(),f
        archive.write(f,f.relative_to(repo).as_posix())
with zipfile.ZipFile(output) as archive:
    assert archive.testzip() is None
    assert len(archive.namelist())==len(files)
print(json.dumps({'package':str(output),'files':len(files),'bytes':output.stat().st_size,'glb_sha256':report['sha256']}))
