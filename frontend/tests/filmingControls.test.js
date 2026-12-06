import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { filmingCommand, nextFilmingPanel } from '../src/game/filmingControls.js';
import { ui } from '../src/game/ui.js';

test('F2 패널은 숨김에서 시작해 촬영, 성능, 숨김 순으로 순환한다', () => {
  assert.equal(ui.get().filming.panel, 'none');
  let panel = ui.get().filming.panel;
  for (const expected of ['filming', 'performance', 'none', 'filming']) {
    panel = nextFilmingPanel(panel);
    assert.equal(panel, expected);
  }
});

test('저장 지점 선택 후 UI 토글, 재생, 강제 종료에 쓰는 키만 처리한다', () => {
  const ready = { enabled: true, mode: 'world', editing: false, playing: false, hidden: false };
  assert.equal(filmingCommand(ready, 'F2'), 'toggle-panel');
  assert.equal(filmingCommand(ready, 'KeyU'), 'toggle-ui');
  assert.equal(filmingCommand(ready, 'F4'), 'toggle-recording');
  assert.equal(filmingCommand(ready, 'F9'), 'block');
  assert.equal(filmingCommand({ ...ready, hidden: true }, 'F9'), 'start');
  assert.equal(filmingCommand(ready, 'Escape'), null);
  const playing = { ...ready, playing: true, hidden: true };
  assert.equal(filmingCommand(playing, 'F2'), 'toggle-panel');
  assert.equal(filmingCommand(playing, 'KeyU'), 'toggle-ui');
  assert.equal(filmingCommand(playing, 'F4'), 'toggle-recording');
  assert.equal(filmingCommand(playing, 'F9'), 'block');
  assert.equal(filmingCommand(playing, 'KeyW'), 'block');
  assert.equal(filmingCommand(playing, 'Escape'), 'stop');
});

test('촬영 키는 일반 플레이 영역과 텍스트 입력에서 동작하지 않는다', () => {
  for (const state of [
    { enabled: false, mode: 'world', editing: false, playing: false },
    { enabled: true, mode: 'interior', editing: false, playing: false },
    { enabled: true, mode: 'world', editing: true, playing: false },
  ]) {
    assert.equal(filmingCommand(state, 'F9'), null);
    assert.equal(filmingCommand(state, 'F4'), null);
    assert.equal(filmingCommand(state, 'F2'), null);
  }
});

test('U로 UI를 숨겨도 성능 패널과 녹화 상태는 남고 촬영 패널은 숨긴다', () => {
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/components/FilmingPanel.jsx', import.meta.url), 'utf8');
  assert.match(css, /body\.film-ui-hidden #root > :not\(#view\):not\(\.filming-recording-status\):not\(\.performance-panel\)\s*\{\s*display:\s*none\s*!important;/);
  assert.match(panel, /className="filming-panel performance-panel"/);
  assert.match(panel, /className="filming-panel"/);
  assert.match(panel, /filming\.panel === 'none'\) return null/);
});
