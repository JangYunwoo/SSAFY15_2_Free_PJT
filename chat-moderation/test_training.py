"""Regression tests for dataset splits and trained-head reconstruction."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from build_dataset import build, lexicon, NORMAL


class DatasetTest(unittest.TestCase):
    def test_every_term_has_positive_training_and_disjoint_evaluation(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            manifest = build(root)
            train = [json.loads(s) for s in (root / 'train.jsonl').read_text(encoding='utf-8').splitlines()]
            evaluation = [json.loads(s) for s in (root / 'eval.jsonl').read_text(encoding='utf-8').splitlines()]
            labels = {r['state']['message']: r['expected']['abuse'] for r in train}
            for term in set().union(*lexicon().values()):
                self.assertIs(labels[term], True, term)
            for text in NORMAL:
                self.assertIs(labels[text], False, text)
            self.assertFalse(labels.keys() & {r['state']['message'] for r in evaluation})
            final_test = [json.loads(s) for s in (root / 'test.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertFalse(labels.keys() & {r['state']['message'] for r in final_test})
            self.assertFalse({r['state']['message'] for r in evaluation} & {r['state']['message'] for r in final_test})
            self.assertGreater(manifest['train']['positive'], 0)
            self.assertGreater(manifest['train']['negative'], 0)
            first = (root / 'train.jsonl').read_bytes()
            build(root)
            self.assertEqual(first, (root / 'train.jsonl').read_bytes())


class AdapterTest(unittest.TestCase):
    def test_reconstructs_head_without_changing_encoder_and_reuses_cache(self):
        import hashlib
        import torch
        from safetensors.torch import save_file, load_file
        from serve import prepare
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            base, adapter, cache = root / 'base', root / 'adapter', root / 'cache'
            base.mkdir(); adapter.mkdir()
            for child in ('encoder', 'tokenizer'):
                (base / child).mkdir()
                (base / child / 'config.json').write_text('{}')
            save_file({'encoder.weight': torch.tensor([1.0]), 'head.weight': torch.tensor([2.0])}, str(base / 'model.safetensors'))
            save_file({'head.weight': torch.tensor([3.0])}, str(adapter / 'head.safetensors'))
            manifest = {'head_sha256': hashlib.sha256((adapter / 'head.safetensors').read_bytes()).hexdigest(),
                        'base_model': 'fixture/base', 'base_revision': 'pinned', 'base_subfolder': 'base'}
            (adapter / 'manifest.json').write_text(json.dumps(manifest))
            for name in ('rl_agent_config.json', 'questions.json', 'train_report.json'):
                (adapter / name).write_text('{}')
            with patch('huggingface_hub.snapshot_download', return_value=str(root)) as download:
                output = prepare(adapter, cache)
                state = load_file(str(output / 'model.safetensors'))
                self.assertEqual(state['encoder.weight'].item(), 1.0)
                self.assertEqual(state['head.weight'].item(), 3.0)
                self.assertEqual(prepare(adapter, cache), output)
                download.assert_called_once()
            (adapter / 'head.safetensors').write_bytes(b'corrupted')
            with self.assertRaisesRegex(ValueError, 'checksum'):
                prepare(adapter, cache)

    def test_wrong_head_schema_is_rejected(self):
        import hashlib
        import torch
        from safetensors.torch import save_file
        from serve import prepare
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); base = root / 'base'; base.mkdir(); adapter = root / 'adapter'; adapter.mkdir()
            save_file({'encoder.weight': torch.tensor([1.0]), 'head.weight': torch.tensor([2.0])}, str(base / 'model.safetensors'))
            save_file({'other.weight': torch.tensor([3.0])}, str(adapter / 'head.safetensors'))
            (adapter / 'manifest.json').write_text(json.dumps({'head_sha256': hashlib.sha256((adapter / 'head.safetensors').read_bytes()).hexdigest(),
                    'base_model': 'fixture/base', 'base_revision': 'pinned', 'base_subfolder': 'base'}))
            with patch('huggingface_hub.snapshot_download', return_value=str(root)):
                with self.assertRaisesRegex(ValueError, 'does not match'):
                    prepare(adapter, root / 'cache')


if __name__ == '__main__':
    unittest.main()
