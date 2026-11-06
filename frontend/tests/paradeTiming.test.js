import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// Value: protects=퍼레이드에서 대장 시범 뒤 내 차례까지 3박을 쉬며 3·2·1 을 보여 주고, 미니게임 중엔 "○○님이 놀러 왔어요" 알림이 동작 칸을 가리지 않음; fails_when=쉬는 박이 1박으로 돌아가거나 입장 알림이 미니게임 중에도 뜸; why_new=1104 이태원 축제 버그 신고; seam=source contract; no_claim=실제 박자 화면
test('퍼레이드: 시범 → 내 차례 사이 3박 쉬고 세어 줌, 미니게임 중엔 입장 · 퇴장 알림 안 띄움', () => {
  const parade = src('../src/game/minigames/parade.js');
  assert.match(parade, /export const REST_BEATS = 3;/);
  assert.match(parade, /this\.respStart = this\.callStart \+ n \+ REST_BEATS;/);
  assert.match(parade, /i18n\.t\('miniParadePhaseSoon', \{ count: restLeft \}\)/);
  const engine = src('../src/game/engine.js');
  assert.match(engine, /new PeopleToasts\(\(text\) => \{ if \(mode !== 'mini'\) toast\(text\); \}\)/);
});
