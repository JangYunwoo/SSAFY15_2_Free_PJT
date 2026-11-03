import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/game/worldSeaFishing.js', import.meta.url), 'utf8');

test('while sea fishing, the E chip floats above the fishing hint instead of touching it', () => {
  // 안내 높이를 CSS 변수로 알려 줌 (메시지 · 힘 막대 · 연타 칸 · 잡은 물고기 카드에 따라 바뀜)
  assert.match(js, /ResizeObserver[\s\S]*--sea-fishing-h/);
  // E 칩: 안내 아래 끝(11vh · .sea-fishing-hud bottom 11%) + 안내 높이 위로, #hud zoom 배율로 나눔
  const rule = /body:has\(\.sea-fishing-hud:not\(\[hidden\]\)\) #hud #prompt \{ bottom: ([^;]+); \}/.exec(css);
  assert.ok(rule, '낚시 중 E 칩 규칙');
  assert.match(rule[1], /11vh \+ var\(--sea-fishing-h/);
  assert.match(rule[1], /\/ var\(--hud-scale/);
  assert.match(css, /\.sea-fishing-hud \{[^}]*bottom: 11%/, '안내 아래 끝이 11% 그대로여야 계산이 맞음');
});
