"""Read-only handoff file delivery check. Does not run the application or its tests."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys

handoff = Path(__file__).resolve().parents[1]
root = Path(__file__).resolve().parents[4]
manifest = json.loads((handoff / 'artifact-manifest.json').read_text(encoding='utf-8-sig'))
errors = []
for item in manifest['files']:
    path = (root / item['path']).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        errors.append(item['path'] + ': missing or outside checkout')
        continue
    data = path.read_bytes()
    if item['mode'] == 'sha256-lf':
        data = data.replace(b'\r\n', b'\n')
    if hashlib.sha256(data).hexdigest() != item['sha256']:
        errors.append(item['path'] + ': content differs')
if errors:
    print('\n'.join(errors))
    sys.exit(1)
head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
print(f"Delivery files verified: {len(manifest['files'])}; checkout HEAD: {head}")
print('Presence/content verification only; no application, tests, CI, or deployment verification.')
