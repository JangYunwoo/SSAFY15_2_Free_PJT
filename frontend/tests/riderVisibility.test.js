import test from 'node:test';
import assert from 'node:assert/strict';
import { prefs } from '../src/game/prefs.js';
import { ui } from '../src/game/ui.js';
import { HIDE_RIDER, riderShown, toggleRider } from '../src/game/riderVisibility.js';
import { readFileSync } from 'node:fs';

test('차에 탄 내 캐릭터: 기본은 보이고, 토글하면 숨김 · 다시 보임 (prefs 에 저장, 1102)', () => {
  prefs.replace({});
  assert.equal(riderShown(), true);
  assert.equal(toggleRider(), false);
  assert.equal(prefs.get(HIDE_RIDER), true);
  assert.equal(ui.get().riderShown, false);
  assert.equal(riderShown(), false);
  assert.equal(toggleRider(), true);
  assert.equal(prefs.get(HIDE_RIDER), undefined);
  assert.equal(riderShown(), true);
});

test('운전 · 동승 중 player.visible 은 사람 보이기 설정을 따른다 (뚜껑 있는 차는 늘 숨김 · riderRoof)', () => {
  const src = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.equal((src.match(/player\.visible = riderShown\(\) && !roofedBody\(/g) || []).length, 2);
});
