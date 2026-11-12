import assert from 'node:assert/strict';
import test from 'node:test';
import { filmingCommand } from '../src/game/filmingControls.js';

test('저장 지점 선택 후 UI 토글, 재생, 강제 종료에 쓰는 키만 처리한다', () => {
  const ready = { enabled: true, mode: 'world', editing: false, playing: false, hidden: false };
  assert.equal(filmingCommand(ready, 'KeyU'), 'toggle-ui');
  assert.equal(filmingCommand(ready, 'F9'), 'block');
  assert.equal(filmingCommand({ ...ready, hidden: true }, 'F9'), 'start');
  assert.equal(filmingCommand(ready, 'Escape'), null);
  const playing = { ...ready, playing: true, hidden: true };
  assert.equal(filmingCommand(playing, 'KeyU'), 'toggle-ui');
  assert.equal(filmingCommand(playing, 'F9'), 'block');
  assert.equal(filmingCommand(playing, 'KeyW'), 'block');
  assert.equal(filmingCommand(playing, 'Escape'), 'stop');
});

test('촬영 키는 일반 플레이 영역과 텍스트 입력에서 동작하지 않는다', () => {
  for (const state of [
    { enabled: false, mode: 'world', editing: false, playing: false },
    { enabled: true, mode: 'interior', editing: false, playing: false },
    { enabled: true, mode: 'world', editing: true, playing: false },
  ]) assert.equal(filmingCommand(state, 'F9'), null);
});
