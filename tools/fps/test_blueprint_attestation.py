"""Run with Blender --background --threads 1 --python-exit-code 1 --python this_file."""
import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('blueprint_builder', Path(__file__).with_name('build_blueprint_assets.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
REPOSITORY = builder.ROOT


class ExistingBuildAttestationTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='fps-provenance-test-', dir=REPOSITORY / '.audit')
        self.addCleanup(self.temporary.cleanup)
        builder.ROOT = Path(self.temporary.name)
        self.addCleanup(setattr, builder, 'ROOT', REPOSITORY)
        self.recipe = 'assets/fps/dongle-rifle-design-v1.json'
        self.design = json.loads((REPOSITORY / self.recipe).read_text(encoding='utf-8'))
        self.paths = [self.recipe, 'assets/fps/blueprint-inventory.json', self.design['sourceGlb'], self.design['reference'], self.design['glb'], self.design['blend'], *self.design['buildReport']['renderProof'].values()]
        for path in self.paths:
            target = builder.ROOT / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(REPOSITORY / path, target)

    def reject_without_rewriting_artifacts(self, message):
        (builder.ROOT / self.recipe).write_text(json.dumps(self.design), encoding='utf-8')
        before = {path: builder.digest(builder.ROOT / path) for path in self.paths}
        with self.assertRaisesRegex(AssertionError, message):
            builder.build('rifle', False, verify_existing=True)
        self.assertEqual({path: builder.digest(builder.ROOT / path) for path in self.paths}, before)

    def test_changed_registration_cannot_attest_existing_geometry(self):
        self.design['registration']['unitsPerPixel'][0] *= 10
        self.reject_without_rewriting_artifacts('regenerated GLB differs')

    def test_reference_png_cannot_substitute_for_render_proofs(self):
        self.design['buildReport']['renderProof'] = {view: self.design['reference'] for view in self.design['buildReport']['renderProof']}
        self.reject_without_rewriting_artifacts('existing proof paths changed')

    def test_modified_proof_bytes_require_rendering_again(self):
        path = builder.ROOT / self.design['buildReport']['renderProof']['side']
        path.write_bytes(path.read_bytes() + b'changed')
        self.reject_without_rewriting_artifacts('existing proof bytes changed')

    def test_modified_editable_blend_cannot_be_overwritten_by_attestation(self):
        path = builder.ROOT / self.design['blend']
        path.write_bytes(path.read_bytes() + b'changed')
        self.reject_without_rewriting_artifacts('existing blend changed')


if __name__ == '__main__':
    unittest.main(argv=['test_blueprint_attestation'])
