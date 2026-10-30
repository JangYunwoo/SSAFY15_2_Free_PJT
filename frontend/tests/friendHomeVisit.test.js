import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const visit = engine.slice(engine.indexOf('    visitFriendHome(nickname) {'), engine.indexOf('    closePhone() {'));

// Value: protects=phone friend visit drops the player outside the friend's door like the taxi trip home; fails_when=the visit enters the interior directly or lands somewhere other than the door's return spot; why_new=no test covered visitFriendHome; seam=none; no_claim=live Three.js transition timing
test('폰에서 친구 집에 놀러 가면 집 안이 아니라 그 집 문 앞에 내린다', () => {
  assert.ok(visit.length > 0);
  assert.doesNotMatch(visit, /enterHome\(/);
  assert.match(visit, /const door = placedHomes\.doorOf\(h\.propertyId\)/);
  assert.match(visit, /const \[x, z\] = door\.ret;[\s\S]*player\.position\.set\(x, world\.groundY\(x, z\), z\)/);
  assert.match(visit, /yaw = door\.retYaw \|\| 0/);
  assert.match(visit, /travel: \{ kind: 'cab'/);
});

test('집 안 · 탈것 위에서는 친구 집으로 바로 가지 않는다', () => {
  assert.match(visit, /if \(mode === 'interior'\) \{ toast\(/);
  assert.match(visit, /if \(car\.driving \|\| ride\.riding \|\| taxi\.riding\) \{ toast\('내린 다음 놀러 갈 수 있어요'\); return; \}/);
});
