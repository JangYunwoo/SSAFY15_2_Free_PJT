import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// 해 그림자는 2프레임에 한 번(SHADOW_EVERY)이지만, 내가 움직이는 동안 격프레임이면
// 내 발밑 · 몸 그림자가 한 프레임씩 옛 자리에 남아 캐릭터가 지직거림 → 움직이면 매 프레임 갱신
// engine.js 는 브라우저 전용이라 코드로 확인
test('내가 움직이는 동안은 해 그림자를 매 프레임 갱신', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  function renderIsland() {'), src.indexOf('renderer.render(world.scene, camera);', src.indexOf('  function renderIsland() {')));
  assert.match(body, /const moved = mode === 'world' && !!player && player\.position\.distanceToSquared\(shadowAt\) > 1e-6;/);
  assert.match(body, /needsUpdate = sk !== shadowKey \|\| moved \|\| /);
  // 비교 기준은 지난 그림자를 그린 자리 (멈추면 한 번 더 그리고 다시 격프레임)
  assert.match(body, /if \(renderer\.shadowMap\.needsUpdate && player\) shadowAt\.copy\(player\.position\);/);
});
