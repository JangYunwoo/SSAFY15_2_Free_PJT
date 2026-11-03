import test from 'node:test';
import assert from 'node:assert/strict';
import { treeGeometry } from '../src/game/city.js';
import {
  FLOWER_DETAIL_DISTANCE,
  TREE_DETAIL_DISTANCE,
  selectWorldDetailGeometry,
} from '../src/game/worldDetail.js';

const triangles = (geometry) => (geometry.index?.count ?? geometry.attributes.position.count) / 3;

test('distant world detail starts earlier while preserving the near geometry', () => {
  const near = { name: 'near' };
  const far = { name: 'far' };

  assert.equal(TREE_DETAIL_DISTANCE, 36);
  assert.equal(FLOWER_DETAIL_DISTANCE, 24);
  assert.equal(selectWorldDetailGeometry([near, far], TREE_DETAIL_DISTANCE - 0.01), near);
  assert.equal(selectWorldDetailGeometry([near, far], TREE_DETAIL_DISTANCE), far);
  assert.equal(selectWorldDetailGeometry([near, far], FLOWER_DETAIL_DISTANCE - 0.01, FLOWER_DETAIL_DISTANCE), near);
  assert.equal(selectWorldDetailGeometry([near, far], FLOWER_DETAIL_DISTANCE, FLOWER_DETAIL_DISTANCE), far);
});

test('near tree geometry remains more detailed than distant geometry', () => {
  for (const kind of ['round', 'maple', 'ginkgo', 'autumn', 'pine', 'poplar', 'palm']) {
    assert.ok(triangles(treeGeometry(kind)) > triangles(treeGeometry(kind, true)), kind);
  }
});

test('distant tree geometry stays within the triangle reduction budget', () => {
  const minimumReduction = {
    round: 0.7,
    maple: 0.77,
    ginkgo: 0.7,
    autumn: 0.7,
    pine: 0.71,
    poplar: 0.72,
    palm: 0.4,
  };

  for (const [kind, minimum] of Object.entries(minimumReduction)) {
    const reduction = 1 - triangles(treeGeometry(kind, true)) / triangles(treeGeometry(kind));
    assert.ok(reduction >= minimum, `${kind}: ${(reduction * 100).toFixed(1)}% reduction`);
  }
});
