import json
from pathlib import Path
from PIL import Image

source = Path(__file__).resolve().parents[1] / 'public' / 'textures' / 'casino'
target = source / 'runtime'
target.mkdir(exist_ok=True)
report = []
for path in sorted(source.glob('*.png')):
    with Image.open(path) as image:
        original_size = image.size
        image.thumbnail((768, 768), Image.Resampling.LANCZOS)
        output = target / (path.stem + '.webp')
        image.save(output, 'WEBP', quality=90, method=6)
        with Image.open(output) as encoded:
            assert encoded.size == image.size
            assert encoded.mode == image.mode
        report.append({'name': path.name, 'sourceSize': original_size, 'runtimeSize': image.size,
                       'sourceBytes': path.stat().st_size, 'runtimeBytes': output.stat().st_size})
assert len(report) > 0
print(json.dumps(report, indent=2))
