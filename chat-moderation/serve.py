"""Reconstruct the frozen-encoder fine tune, then run the official Laya HTTP server."""
import hashlib
import json
import os
import shutil
from pathlib import Path


def prepare(adapter, cache):
    from huggingface_hub import snapshot_download
    from safetensors.torch import load_file, save_file
    adapter, cache = Path(adapter), Path(cache)
    manifest = json.loads((adapter / 'manifest.json').read_text(encoding='utf-8'))
    digest = hashlib.sha256((adapter / 'head.safetensors').read_bytes()).hexdigest()
    if digest != manifest['head_sha256']:
        raise ValueError('Moderation head checksum mismatch')
    output = cache / digest
    if (output / '.complete').exists():
        return output
    base = Path(snapshot_download(manifest['base_model'], revision=manifest['base_revision'],
                allow_patterns=[manifest['base_subfolder'] + '/' + n for n in
                    ('model.safetensors', 'rl_agent_config.json', 'encoder/*', 'tokenizer/*')])) / manifest['base_subfolder']
    state = load_file(str(base / 'model.safetensors'))
    head = load_file(str(adapter / 'head.safetensors'))
    expected = {k for k in state if not k.startswith('encoder.')}
    if head.keys() != expected or any(head[k].shape != state[k].shape for k in head):
        raise ValueError('Moderation head does not match the pinned base checkpoint')
    state.update(head)
    output.mkdir(parents=True, exist_ok=True)
    save_file(state, str(output / 'model.safetensors'))
    for folder in ('encoder', 'tokenizer'):
        shutil.copytree(base / folder, output / folder, dirs_exist_ok=True)
    for name in ('rl_agent_config.json', 'questions.json', 'train_report.json', 'manifest.json'):
        shutil.copyfile(adapter / name, output / name)
    (output / '.complete').write_text(digest, encoding='utf-8')
    return output


if __name__ == '__main__':
    model = prepare(Path(__file__).parent / 'adapter', os.environ.get('LAYA_ADAPTER_CACHE', str(Path.home() / '.cache/huggingface/seoulisland-chat')))
    extra = json.loads(os.environ.get('LAYA_EXTRA_MODELS', '{}'))
    extra['seoulisland-chat'] = str(model)
    os.environ['LAYA_EXTRA_MODELS'] = json.dumps(extra)
    os.environ['LAYA_MODELS'] = 'seoulisland-chat'
    os.environ['LAYA_DEFAULT_MODEL'] = 'seoulisland-chat'
    print('Serving trained chat head ' + model.name, flush=True)
    # Keep server signals and exit codes intact in Docker.
    os.execvp('laya-serve', ['laya-serve'])
