import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / '.audit/fps-blueprint-fit'


def compare(identifier):
    design = json.loads((ROOT / f'assets/fps/dongle-{identifier}-design-v1.json').read_text())
    source = cv2.imread(str(ROOT / design['reference']))
    hsv = cv2.cvtColor(source, cv2.COLOR_BGR2HSV)
    mask = ((hsv[:, :, 1] > 59) & (hsv[:, :, 2] < 254)).astype(np.uint8) * 255
    x, y, width, height = map(int, design['primaryPanel']['rectPx'])
    crop = np.zeros_like(mask); crop[y:y + height, x:x + width] = 255
    mask = cv2.bitwise_and(mask, crop)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    if count < 2:
        raise ValueError(f'{identifier} empty independent reference mask')
    largest = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    mask = (labels == largest).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    cv2.imwrite(str(OUTPUT / f'{identifier}-reference-mask.png'), mask)
    basis = np.array(design['renderCameras']['side']['pixelProjectionBasis'])
    matrix = np.column_stack([basis[1] - basis[0], basis[2] - basis[0], basis[0]]).astype(np.float32)
    resolution = tuple(design['renderCameras']['side']['resolution'])
    expected = cv2.warpAffine(mask, matrix, resolution, flags=cv2.INTER_NEAREST) > 0
    registered = cv2.warpAffine(source, matrix, resolution, borderValue=(248, 245, 235))
    if 'lowerUnitsPerPixel' in design['registration']:
        split = int(design['registration']['originPx'][1])
        lower = matrix.copy()
        ratio = design['registration']['lowerUnitsPerPixel'] / design['registration']['unitsPerPixel'][1]
        lower[:, 1] *= ratio
        lower[:, 2] += (matrix[:, 1] - lower[:, 1]) * split
        upper_mask = mask.copy(); upper_mask[split:, :] = 0
        lower_mask = mask.copy(); lower_mask[:split, :] = 0
        expected = (cv2.warpAffine(upper_mask, matrix, resolution, flags=cv2.INTER_NEAREST) | cv2.warpAffine(lower_mask, lower, resolution, flags=cv2.INTER_NEAREST)) > 0
    model = cv2.imread(str(ROOT / design['buildReport']['renderProof']['cosmetic-side']), cv2.IMREAD_UNCHANGED)
    if model is None or model.shape[2] != 4:
        raise ValueError(f'{identifier} missing RGBA GLB proof')
    actual = model[:, :, 3] > 127
    union = np.count_nonzero(actual | expected)
    intersection = np.count_nonzero(actual & expected)
    expected_edges = cv2.Canny(expected.astype(np.uint8) * 255, 100, 200) > 0
    actual_edges = cv2.Canny(actual.astype(np.uint8) * 255, 100, 200) > 0
    distance = cv2.distanceTransform((~actual_edges).astype(np.uint8), cv2.DIST_L2, 3)
    residuals = distance[expected_edges]
    rgb = cv2.cvtColor(model[:, :, :3], cv2.COLOR_BGR2RGB)
    alpha = model[:, :, 3:4] / 255
    model_rgb = (rgb * alpha + np.full_like(rgb, 245) * (1 - alpha)).astype(np.uint8)
    overlay = np.full((*actual.shape, 3), 245, dtype=np.uint8)
    overlay[expected] = [70, 170, 190]; overlay[actual] = [224, 141, 74]; overlay[expected & actual] = [95, 133, 103]
    sheet = Image.new('RGB', (1800, 660), (248, 245, 235))
    sheet.paste(Image.fromarray(cv2.cvtColor(registered, cv2.COLOR_BGR2RGB)), (0, 40))
    sheet.paste(Image.fromarray(model_rgb), (900, 40))
    draw = ImageDraw.Draw(sheet)
    draw.text((20, 12), f'{identifier} | registered generated reference', fill=(30, 45, 35))
    draw.text((920, 12), 'actual published GLB | retained motion geometry hidden for cosmetic comparison', fill=(30, 45, 35))
    sheet.save(OUTPUT / f'{identifier}-comparison.png')
    Image.fromarray(overlay).save(OUTPUT / f'{identifier}-overlay.png')
    return {'id': identifier, 'cosmeticSideIoU': intersection / union if union else 0, 'boundaryMeanPixels': float(residuals.mean()), 'boundaryP95Pixels': float(np.percentile(residuals, 95)), 'comparison': str((OUTPUT / f'{identifier}-comparison.png').relative_to(ROOT)).replace('\\', '/'), 'limitations': 'Independent HSV foreground threshold 59 and largest component may omit pale highlights, rope or disconnected parts. Orthographic pixel registration uses actual renderer camera, including optional original reference frame. Secondary-view dimensional parity is not claimed.'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--ids', required=True); args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True, parents=True)
    ids = [r['id'] for r in json.loads((ROOT / 'assets/fps/blueprint-inventory.json').read_text())['records']] if args.ids == 'all' else args.ids.split(',')
    results = [compare(identifier) for identifier in ids]
    (OUTPUT / ('all-report.json' if args.ids == 'all' else 'last-report.json')).write_text(json.dumps({'schema': 1, 'results': results}, indent=2) + '\n')
    for result in results:
        print(f'{result["id"]}: IoU={result["cosmeticSideIoU"]:.3f}, mean boundary={result["boundaryMeanPixels"]:.2f}px, p95={result["boundaryP95Pixels"]:.2f}px')
