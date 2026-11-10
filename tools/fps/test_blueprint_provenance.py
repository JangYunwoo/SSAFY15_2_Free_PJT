import copy
import unittest

from blueprint_provenance import build_input_sha, canonical_bytes, expected_proof_paths


class BlueprintProvenanceTest(unittest.TestCase):
    def test_canonical_bytes_match_node_vector(self):
        expected = '7b73313a61643ff800000000000073363aed959ceab8805b643ff0000000000000643e7ad7f29abcaf48640000000000000000746e73323ac3a95d7d'
        self.assertEqual(canonical_bytes({'한글': [1, 1e-7, -0., True, None, 'é'], 'a': 1.5}).hex(), expected)
        self.assertEqual(canonical_bytes({'a': 1.5, '한글': [1., .0000001, 0, True, None, 'é']}).hex(), expected)
        with self.assertRaises(ValueError):
            canonical_bytes(float('nan'))

    def test_producer_fields_do_not_invalidate_authoring_inputs(self):
        design = {'materials': {'jade': {'color': [0, .3, .2]}}, 'partrecipes': {'shell': {'owner': 'body'}}, 'registration': {'unitsPerPixel': [.001, .002]}}
        expected = build_input_sha(design, 'source')
        changed = copy.deepcopy(design)
        changed.update(buildReport={}, renderCameras={}, fitReport={}, masks={}, retiredNodes=[])
        changed['partrecipes']['shell'].update(originalNodeIndex=1, originalMeshSlot=2, localFrame='derived', motionOwners=['weapon'], animationOwner='weapon', visibilityOwner='weapon')
        self.assertEqual(build_input_sha(changed, 'source'), expected)
        changed['registration']['unitsPerPixel'][0] *= 10
        self.assertNotEqual(build_input_sha(changed, 'source'), expected)
        self.assertNotEqual(build_input_sha(design, 'other source'), expected)

    def test_proofs_are_owned_by_id_and_original_clip(self):
        paths = expected_proof_paths('rifle', ['Reload'])
        self.assertEqual(len(paths), 9)
        self.assertEqual(paths['Reload-1.0'], '.audit/fps-blueprint-pilot-rifle-reload-1.0.png')
        self.assertEqual(expected_proof_paths('bow', ['Draw', 'Reload'])['Draw-0.5'], '.audit/fps-blueprint-pilot-bow-draw-0.5.png')
        with self.assertRaises(StopIteration):
            expected_proof_paths('rifle', ['Idle'])


if __name__ == '__main__':
    unittest.main()
