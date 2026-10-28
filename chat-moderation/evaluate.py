"""Measure the actual 0.9 moderation threshold on the reserved synthetic messages."""
import json
import math
import sys
from pathlib import Path
import torch
from laya.common import temp_bucket
from laya.train import load_checkpoint, read_data, items_from_rows, calibration_records
from build_dataset import ROOT


def evaluate(model_path):
    model, tok, cfg = load_checkpoint(str(model_path))
    device = torch.device('cuda')
    model.to(device).eval()
    split = sys.argv[1] if len(sys.argv) > 1 else 'eval'
    rows = read_data(str(ROOT / '.runtime/data' / (split + '.jsonl')))
    items, skipped = items_from_rows(tok, rows, cfg['max_len'], cfg['head_max_len'])
    if skipped:
        raise ValueError(skipped)
    records = calibration_records(model, tok, items, device, cfg['max_len'], cfg['head_max_len'])
    counts = dict(tp=0, tn=0, fp=0, fn=0)
    errors = []
    predictions = []
    for row, (qt, logits, target, k) in zip(rows, records):
        scale = cfg.get('temperature_by_options', {}).get(temp_bucket(qt, k), cfg['temperature'][qt])
        z = max(-700, min(700, float(logits[0] - logits[1]) / scale))
        probability = 1 / (1 + math.exp(z))
        actual, expected = probability >= 0.9, bool(row['expected']['abuse'])
        predictions.append({'text': row['state']['message'], 'expected': expected, 'probability': probability})
        counts[('t' if actual == expected else 'f') + ('p' if actual else 'n')] += 1
        if actual != expected:
            errors.append({'text': row['state']['message'], 'expected': expected, 'probability': probability})
    result = {'threshold': 0.9, 'items': len(records), **counts, 'errors': errors,
              'predictions': predictions,
              'precision': counts['tp']/max(1, counts['tp']+counts['fp']),
              'recall': counts['tp']/max(1, counts['tp']+counts['fn'])}
    output = ROOT / 'adapter' / (split + '-threshold-evaluation.json')
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k:v for k,v in result.items() if k not in ('errors', 'predictions')}, indent=2), flush=True)
    print('Errors:', errors[:15], flush=True)


if __name__ == '__main__':
    evaluate(ROOT / '.runtime/model')
