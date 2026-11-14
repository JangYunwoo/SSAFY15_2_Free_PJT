"""CPU/contract tests only. No real model initialization or inference."""
import io
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import conftest  # noqa: F401
import numpy as np
from PIL import Image, ImageDraw
from seoulisland_worker.game_input import canvas, GameInputCorrector, CorrectionUnavailable, VERSION
from seoulisland_worker.game_input_runner import GameInputRunner
from seoulisland_worker.config import WorkerConfig
from seoulisland_worker.loop import WorkerLoop
from seoulisland_worker.normalize import normalize_vehicle
from seoulisland_worker.providers import GeneratedMesh
from seoulisland_worker.vehicle_views import require_game_views, ViewMismatch
import trimesh


def drawing():
    image = Image.new('RGBA', (400, 200), (0, 0, 0, 0))
    ImageDraw.Draw(image).rectangle((100, 50, 300, 150), fill=(20, 80, 210, 255))
    return image


class GameInputTest(unittest.TestCase):
    def test_correction_queue_always_yields_a_generation_claim_opportunity(self):
        backend = Mock(); backend.claim.return_value = None
        loop = WorkerLoop(WorkerConfig(photo_analysis_enabled=False), provider=Mock(), backend=backend, sleep=lambda _:None)
        loop._game_input = Mock()
        loop._game_input.poll.return_value = True
        self.assertEqual(loop.run(max_polls=2),1)
        self.assertEqual(loop._game_input.poll.call_count,1)
        self.assertEqual(backend.claim.call_count,1)
    def test_freeform_multiview_has_no_car_ratio_or_colour_agreement_gate(self):
        front = Image.new('RGBA', (200, 400), (0, 0, 0, 0))
        side = Image.new('RGBA', (400, 200), (0, 0, 0, 0))
        ImageDraw.Draw(front).rectangle((80, 10, 120, 390), fill='blue')
        ImageDraw.Draw(side).rectangle((10, 80, 390, 120), fill='red')
        report = require_game_views({'FRONT':front,'RIGHT':side}).as_metadata()
        self.assertTrue(report['passed'])
        self.assertFalse(report['automotiveRatiosApplied'])
        self.assertEqual(report['semanticIdentity'],'NOT_VERIFIED')
        self.assertTrue(require_game_views({'FRONT':Image.new('RGB',(100,100),'blue')}).passed)
        white = Image.new('RGBA',(200,200),(0,0,0,0))
        ImageDraw.Draw(white).ellipse((30,30,170,170),fill='white')
        self.assertTrue(require_game_views({'FRONT':white}).passed)
        self.assertEqual(canvas(white).size,(768,768))
        with self.assertRaises(ViewMismatch):
            require_game_views({'FRONT':front,'RIGHT':Image.new('RGB',(100,100),'white')})
    def test_freeform_asymmetry_and_ratios_do_not_trigger_car_template_replacement(self):
        loop = WorkerLoop(WorkerConfig(photo_analysis_enabled=False), provider=Mock(), backend=Mock())
        # Tall, broad, asymmetric fixture is allowed to remain a model. It must
        # still pass ordinary file/bounds checks downstream; no visual verdict.
        mesh = trimesh.creation.box(extents=(3, 4, 2))
        mesh.vertices[0] += [.3, .2, 0]
        job = SimpleNamespace(generation_mode='GAME_DESIGN', vehicle_template=None)
        original = GeneratedMesh(mesh)
        result, info = loop._choose_body(job, original, None, single_view=True)
        self.assertIs(result, original)
        self.assertFalse(info['fallbackUsed'])
        self.assertEqual(info['qualityGate']['skipped'], 'free-form-game-design')
        normalized, size = loop._normalize_game(job, mesh)
        source = np.ptp(mesh.vertices, axis=0)
        actual = np.ptp(normalized.vertices, axis=0)
        self.assertTrue(np.allclose(actual / source, np.full(3, actual[2]/source[2])))
        self.assertAlmostEqual(normalized.bounds[0, 1], 0)

    def test_thin_freeform_is_never_widened_to_car_width(self):
        mesh = trimesh.creation.box(extents=(.1, 1, 4.3))
        result, _ = normalize_vehicle(mesh, 4.3, preserve_proportions=True)
        self.assertAlmostEqual(np.ptp(result.vertices,axis=0)[0], .1)
        legacy, _ = normalize_vehicle(mesh, 4.3)
        self.assertGreater(np.ptp(legacy.vertices,axis=0)[0], .1)

    def test_letterbox_preserves_colour_transparency_and_aspect(self):
        result = canvas(drawing())
        self.assertEqual(result.size, (768, 768))
        self.assertEqual(result.getpixel((0, 0)), (255, 255, 255))
        self.assertEqual(result.getpixel((384, 384)), (20, 80, 210))
        mask = np.asarray(result)[..., 0] < 100
        ys, xs = np.where(mask)
        self.assertAlmostEqual((xs.max()-xs.min()) / (ys.max()-ys.min()), 2, delta=.04)

    def test_empty_or_invalid_input_rejected_before_model(self):
        for image in [Image.new('RGB', (100, 100), 'white'), Image.new('RGB', (4, 4), 'red')]:
            with self.assertRaises(ValueError): canvas(image)

    def test_missing_weights_fail_closed_without_import_or_download(self):
        with tempfile.TemporaryDirectory() as root:
            model = GameInputCorrector(root, root)
            with self.assertRaises(CorrectionUnavailable): model.load()
            self.assertIsNone(model.pipeline)
            with self.assertRaises(CorrectionUnavailable): model.correct(drawing())

    def test_real_pipeline_contract_with_injected_model_is_labelled_generative(self):
        model = GameInputCorrector('', '')
        calls = []
        def pipeline(**kwargs):
            calls.append(kwargs)
            return SimpleNamespace(images=[kwargs['image']])
        model.pipeline = pipeline
        torch = SimpleNamespace(Generator=lambda *_: SimpleNamespace(manual_seed=lambda seed: seed))
        cv2 = SimpleNamespace(COLOR_RGB2GRAY=0, cvtColor=lambda arr, _: arr[..., 0],
                              Canny=lambda arr, *_: np.zeros_like(arr))
        with patch.dict('sys.modules', {'torch': torch, 'cv2': cv2}):
            png, meta = model.correct(drawing())
        self.assertEqual(Image.open(io.BytesIO(png)).size, (768, 768))
        self.assertEqual(meta['version'], VERSION)
        self.assertFalse(meta['visualQualityVerified'])
        self.assertEqual(calls[0]['strength'], .3)
        self.assertEqual(calls[0]['control_image'].size, (768, 768))

    def test_worker_does_not_advertise_failed_initialization(self):
        runner = GameInputRunner(WorkerConfig())
        runner.model.load = Mock(side_effect=RuntimeError('not installed'))
        runner.client = Mock()
        runner.load()
        self.assertFalse(runner.poll())
        runner.client._post.assert_not_called()

    def test_correction_only_boot_never_loads_shape_provider_and_fails_closed(self):
        import seoulisland_worker.__main__ as entry
        environment = {'WORKER_ID':'fixture', 'WORKER_SECRET':'fixture-secret',
                       'GAME_INPUT_ONLY':'true', 'HUNYUAN_REPO':''}
        runner = Mock(ready=False)
        with patch.dict('os.environ', environment, clear=True), \
             patch('seoulisland_worker.game_input_runner.GameInputRunner', return_value=runner), \
             patch.object(entry, 'WorkerLoop') as shape, patch.object(entry, 'configure_logging'):
            self.assertEqual(entry.main(), 2)
        shape.assert_not_called()
        runner.client._post.assert_not_called()

    def test_download_hash_and_chosen_input_reach_model_and_fenced_completion(self):
        runner = GameInputRunner(WorkerConfig())
        runner.ready = True
        runner.client = Mock()
        runner.client._post.side_effect = [(200, {'jobId':'one', 'leaseToken':'token', 'downloadUrl':'https://storage.invalid/key', 'checksum':'digest', 'mimeType':'image/png'}), (200, None)]
        buf=io.BytesIO(); drawing().save(buf,format='PNG')
        runner.model.correct = Mock(return_value=(b'actual-inferred-png', {}))
        with patch('seoulisland_worker.game_input_runner.download', return_value=buf.getvalue()) as download:
            self.assertTrue(runner.poll())
        self.assertEqual(download.call_args.kwargs['expected_sha256'], 'digest')
        payload=runner.client._post.call_args_list[-1].args[1]
        self.assertEqual(payload['leaseToken'], 'token')
        self.assertFalse(payload['failed'])
        self.assertEqual(payload['png'], 'YWN0dWFsLWluZmVycmVkLXBuZw==')


if __name__ == '__main__': unittest.main()
