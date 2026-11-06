import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class BoreOverlapTest(unittest.TestCase):
    def test_overlapping_round_exteriors_do_not_share_a_surface(self):
        dmr = json.loads((ROOT / 'assets/fps/dongle-dmr-design-v1.json').read_text(encoding='utf8'))['partrecipes']
        self.assertNotEqual(dmr['open bamboo optic 1']['radii'], dmr['open bamboo optic 2']['radii'])
        pairs = {
            'carbine': ('stock cutout', 'stock upper'),
            'sniper': ('thumbhole wood loop', 'upper walnut neck'),
        }
        for identifier, names in pairs.items():
            with self.subTest(weapon=identifier):
                recipe = json.loads((ROOT / f'assets/fps/dongle-{identifier}-design-v1.json').read_text(encoding='utf8'))['partrecipes']
                ring, stock = (recipe[name] for name in names)
                for side in (-1, 1):
                    ring_cap = ring.get('x', 0) + side * ring['depth'] / 2
                    stock_cap = stock.get('x', 0) + side * stock['depth'] / 2
                    self.assertNotAlmostEqual(ring_cap, stock_cap, places=6)

    def test_overlapping_rings_do_not_share_inner_surfaces(self):
        cases = {
            'dmr': [
                ['open jade thumbhole stock', 'warm inner stock liner'],
                [f'open bamboo optic {i}' for i in range(3)] + ['continuous hollow viewing tube'],
            ],
            'sniper': [[f'hollow stepped optic {i}' for i in range(5)] + ['continuous hollow optic neck']],
        }
        for identifier, groups in cases.items():
            recipe = json.loads((ROOT / f'assets/fps/dongle-{identifier}-design-v1.json').read_text(encoding='utf8'))['partrecipes']
            for group in groups:
                with self.subTest(weapon=identifier, parts=group):
                    inner = [tuple(recipe[name]['innerRadii']) for name in group]
                    self.assertEqual(len(inner), len(set(inner)), 'overlapping ring bores must not be coincident')


if __name__ == '__main__':
    unittest.main()
