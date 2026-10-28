"""Train a Laya policy head, then refine harmless short-message discrimination."""
import argparse
import hashlib
import json
from pathlib import Path
from laya.train import TrainConfig, finetune, resolve_checkpoint_dir
from safetensors.torch import load_file, save_file
from build_dataset import build, ROOT


def train(stage='all'):
    output = ROOT / '.runtime/model'
    data = ROOT / '.runtime/data'
    base = Path(resolve_checkpoint_dir('multilingual'))
    stages = ['policy', 'hard-negatives'] if stage == 'all' else [stage]
    history = []
    for current in stages:
        hard = current == 'hard-negatives'
        if hard and not (output / 'model.safetensors').exists():
            raise FileNotFoundError('Run --stage policy before --stage hard-negatives')
        manifest = build(include_hard_negatives=hard)
        config = TrainConfig(epochs=2 if hard else 5, micro_batch=64 if hard else 24, grad_accum=1,
                             loss='soft-ce', freeze_encoder=True, head_lr=0.0001 if hard else 0.0003,
                             min_lr=0.00001, max_len=256, head_max_len=192, seed=20261028,
                             calib_frac=0.15, calib_max=400, log_every=50,
                             eval_data=str(data / 'eval.jsonl'))
        result = finetune(str(data / 'train.jsonl'), str(output if hard else base), str(output), config, device='cuda')
        history.append({'stage': current, 'epoch_loss': result['epoch_loss']})
    state = load_file(str(output / 'model.safetensors'))
    head = {k: v for k, v in state.items() if not k.startswith('encoder.')}
    artifact = ROOT / 'adapter'
    artifact.mkdir(exist_ok=True)
    save_file(head, str(artifact / 'head.safetensors'))
    for name in ('rl_agent_config.json', 'questions.json', 'train_report.json'):
        (artifact / name).write_bytes((output / name).read_bytes())
    metadata = {'base_model': 'convaiinnovations/laya', 'base_revision': base.parent.name,
                'base_subfolder': base.name, 'laya_version': '0.4.15', 'encoder_frozen': True,
                'head_parameters': sum(t.numel() for t in head.values()),
                'head_sha256': hashlib.sha256((artifact / 'head.safetensors').read_bytes()).hexdigest(),
                'dataset': manifest, 'stages': history}
    (artifact / 'manifest.json').write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding='utf-8')
    print(json.dumps(metadata, indent=2, ensure_ascii=False), flush=True)
    return metadata


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--stage', choices=['all', 'policy', 'hard-negatives'], default='all')
    train(parser.parse_args().stage)
