import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutMinimapLabels } from '../src/game/minimapLabels.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

// Value: protects=큰 지도에서 운전면허시험장 이름이 겹치는 구 이름(우선 2)보다 먼저 자리를 잡아 보임; fails_when=강조 설정이 빠지거나 우선순위가 구 이름 아래로 내려감; why_new=1104 지도에 운전면허시험장 표시 요청; seam=label layout + source contract; no_claim=캔버스 그림
test('운전면허시험장: 지도 이름표가 짧고 구 이름보다 먼저 보임', () => {
  const landmarks = src('../src/game/landmarks.js');
  assert.match(landmarks, /license: Object\.freeze\(\{ mapLabel: '운전면허시험장', mapPriority: 3 \}\)/);
  assert.match(src('../src/game/engine.js'), /label\(l\.mapLabel \|\| l\.name, x, y - 6 \* labelUnit, '#6b4f2e', strong \? \{ priority: l\.mapPriority \} : \{\}\)/);
  const box = { left: 10, right: 90, top: 10, bottom: 24 };
  const shown = layoutMinimapLabels([
    { txt: '도봉구', priority: 2, bounds: box },
    { txt: '운전면허시험장', priority: 3, bounds: { ...box, left: 20 } },
  ], 200, 200);
  assert.deepEqual(shown.map((l) => l.txt), ['운전면허시험장']);
});
