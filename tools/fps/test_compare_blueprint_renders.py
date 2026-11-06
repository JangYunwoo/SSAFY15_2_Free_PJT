import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

spec=importlib.util.spec_from_file_location('blueprint_comparison',Path(__file__).with_name('compare_blueprint_renders.py'))
comparison=importlib.util.module_from_spec(spec);spec.loader.exec_module(comparison)


class ArtifactComparisonTest(unittest.TestCase):
    def setUp(self):
        self.original_root,self.original_output=comparison.ROOT,comparison.OUTPUT
        self.temp=tempfile.TemporaryDirectory(prefix='blueprint-comparison-',dir=self.original_root/'.audit')
        self.root=Path(self.temp.name).resolve()
        assert self.root.is_relative_to(self.original_root.resolve())
        comparison.ROOT=self.root;comparison.OUTPUT=self.root/'output'
        (self.root/'assets/fps').mkdir(parents=True);comparison.OUTPUT.mkdir()
        source=np.full((80,120,3),(250,247,239),dtype=np.uint8);source[20:60,20:80]=[70,140,70]
        cv2.imwrite(str(self.root/'reference.png'),source)
        self.design={'reference':'reference.png','primaryPanel':{'rectPx':[0,0,120,80]},'registration':{'originPx':[0,40],'unitsPerPixel':[1,1]},'renderCameras':{'side':{'pixelProjectionBasis':[[0,0],[1,0],[0,1]],'resolution':[120,80]}},'buildReport':{'renderProof':{'cosmetic-side':'render.png'}}}

    def tearDown(self):
        comparison.ROOT=self.original_root;comparison.OUTPUT=self.original_output
        self.temp.cleanup()

    def write(self,shift=0):
        model=np.zeros((80,120,4),dtype=np.uint8);model[20:60,20+shift:80+shift]=[70,140,70,255]
        cv2.imwrite(str(self.root/'render.png'),model)
        (self.root/'assets/fps/dongle-fixture-design-v1.json').write_text(json.dumps(self.design),encoding='utf-8')

    def test_identical_and_shifted_silhouettes_have_known_overlap(self):
        self.write();self.assertEqual(comparison.compare('fixture')['cosmeticSideIoU'],1)
        self.write(10);self.assertAlmostEqual(comparison.compare('fixture')['cosmeticSideIoU'],5/7)

    def test_piecewise_identity_calibration_preserves_overlap(self):
        self.design['registration']['lowerUnitsPerPixel']=1
        self.write();self.assertEqual(comparison.compare('fixture')['cosmeticSideIoU'],1)

    def test_rgb_proof_and_empty_reference_are_rejected(self):
        self.write();cv2.imwrite(str(self.root/'render.png'),np.zeros((80,120,3),dtype=np.uint8))
        with self.assertRaisesRegex(ValueError,'RGBA'):comparison.compare('fixture')
        cv2.imwrite(str(self.root/'reference.png'),np.full((80,120,3),255,dtype=np.uint8))
        with self.assertRaisesRegex(ValueError,'empty'):comparison.compare('fixture')


if __name__=='__main__':unittest.main(verbosity=2)
