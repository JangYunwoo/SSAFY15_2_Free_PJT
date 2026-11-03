import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// 해 그림자는 2프레임에 한 번(SHADOW_EVERY)이지만, 내가 움직이는 동안 격프레임이면
// 내 발밑 · 몸 그림자가 한 프레임씩 옛 자리에 남아 캐릭터가 지직거림 → 움직이면 매 프레임 갱신
// engine.js 는 브라우저 전용이라 코드로 확인
test('이동 중 섬 그림자 갱신을 제한한다', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  function renderIsland() {'), src.indexOf('renderer.render(world.scene, camera);', src.indexOf('  function renderIsland() {')));
  assert.match(src, /const SHADOW_EVERY = 4;/);
  assert.doesNotMatch(body, /const moved = mode === 'world'/);
  assert.match(body, /needsUpdate = sk !== shadowKey \|\| train \|\| /);
  // 플레이어의 미세 이동을 별도 강제 갱신 조건으로 쓰지 않는다.
  assert.doesNotMatch(body, /shadowAt/);
});
