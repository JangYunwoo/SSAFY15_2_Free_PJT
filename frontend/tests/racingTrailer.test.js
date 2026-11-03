// @covers frontend/src/racing/center/RacingTrailer.ts
// @covers frontend/src/racing/center/RacingCenter.ts
// @covers frontend/src/game/engine.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CAMERA_KEYS, setTrailerEnabled, titleOpacity, trailerCamera, trailerEnabled, trailerGrid, TRAILER_SECONDS, TRAILER_SETTING_KEY } from '../src/racing/center/trailerPlan.ts';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('racing releases the paddock WebGL context before loading and recreates it after the race', () => {
  const center = source('../src/racing/center/RacingCenter.ts');
  assert.match(center, /if \(screen === 'loading' \|\| screen === 'race' \|\| screen === 'result'\) this\.releasePaddock\(\)/);
  assert.match(center, /else this\.ensurePaddock\(\)/);
  assert.match(center, /private releasePaddock\(\): void \{[\s\S]*?this\.paddock\?\.dispose\(\);[\s\S]*?this\.paddock = null;/);
});

test('트레일러: 기본 켬 · 끄면 꺼진 채로 기억 · 다시 켤 수 있음 (한 번 봤다고 꺼지지 않음)', () => {
  const s = memory();
  assert.equal(trailerEnabled(s), true);
  setTrailerEnabled(false, s);
  assert.equal(s.m.get(TRAILER_SETTING_KEY), '0');
  assert.equal(trailerEnabled(s), false);
  setTrailerEnabled(true, s);
  assert.equal(trailerEnabled(s), true);
});

test('트레일러: 저장소가 없거나 오류면 기본(켬) · 저장 오류도 삼킴', () => {
  assert.equal(trailerEnabled(null), true);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(trailerEnabled(broken), true);
  assert.doesNotThrow(() => setTrailerEnabled(false, broken));
});

test('트레일러: 화면 누르기는 click 에서 끝냄 (pointerdown 이면 같은 탭의 click 이 센터 "섬으로" 버튼에 떨어져 튕김)', () => {
  const src = source('../src/racing/center/RacingTrailer.ts');
  assert.match(src, /root\.addEventListener\('click'/);
  assert.doesNotMatch(src, /addEventListener\('pointer(down|up)'/);
  assert.doesNotMatch(src, /addEventListener\('(mouse|touch)(down|start)'/);
});

test('트레일러: 끝나면 WebGL 컨텍스트를 바로 놓음 (매번 틀어도 쌓이지 않게)', () => {
  assert.match(source('../src/racing/center/RacingTrailer.ts'), /forceContextLoss\(\)/);
});

test('트레일러: 차는 바퀴 밑이 길(y=0)에 닿게 세움 (차체 · 바퀴 어긋남)', () => {
  const src = source('../src/racing/center/RacingTrailer.ts');
  assert.match(src, /groundLift\(v\.root\)/);
  assert.match(src, /position\.set\(grid\[i\]\.x, lifts\[i\],/);
});

test('트레일러: 섬은 매번 racingTrailer 로 띄우고, 레이스 설정에 입장 영상 켬 · 끔', () => {
  const engine = source('../src/game/engine.js');
  assert.match(engine, /\.racingTrailer\(document\.body/);
  assert.doesNotMatch(engine, /racingTrailerOnce/);
  const center = source('../src/racing/center/RacingCenter.ts');
  assert.match(center, /chip\('trailer:on'/);
  assert.match(center, /chip\('trailer:off'/);
  assert.match(center, /act === 'trailer'\) \{ setTrailerEnabled\(value === 'on'\)/);
});

test('트레일러: 약 3초 · 카메라는 키 자리를 지나고 끝 뒤엔 마지막 자리', () => {
  assert.ok(TRAILER_SECONDS >= 2.5 && TRAILER_SECONDS <= 3.5);
  for (const k of CAMERA_KEYS) for (const a of ['x', 'y', 'z']) assert.ok(Math.abs(trailerCamera(k.t).pos[a] - k.pos[a]) < 1e-9);
  assert.deepEqual(trailerCamera(99).pos, CAMERA_KEYS.at(-1).pos);
  assert.deepEqual(trailerCamera(-1).pos, CAMERA_KEYS[0].pos);
  const mid = trailerCamera(0.65).pos;
  assert.ok(mid.x > CAMERA_KEYS[0].pos.x && mid.x < CAMERA_KEYS[1].pos.x);
});

test('트레일러: 내 차(0번)는 뒤에서 출발해 선두로 추월, 다른 차와 겹치지 않음', () => {
  const start = trailerGrid(4, 0), end = trailerGrid(4, TRAILER_SECONDS);
  assert.ok(start[0].z > start[1].z, '처음엔 뒤');
  assert.ok(end.slice(1).every((c) => end[0].z < c.z), '끝엔 선두');
  for (let t = 0; t <= TRAILER_SECONDS; t += 0.05) {
    const g = trailerGrid(4, t);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      assert.ok(Math.abs(g[i].x - g[j].x) > 1.9 || Math.abs(g[i].z - g[j].z) > 2.4, `t=${t.toFixed(2)} ${i}-${j} 겹침`);
    }
  }
  assert.equal(trailerGrid(0, 1).length, 0);
});

test('트레일러: 제목은 중반에 나타나 끝에서 사라짐', () => {
  assert.equal(titleOpacity(0.5), 0);
  assert.ok(titleOpacity(2.3) > 0.9);
  assert.ok(titleOpacity(TRAILER_SECONDS) < 0.05);
});

// Value: protects=racing entry trailer always plays; fails_when=reduced-motion, a slow car load or a missing WebGL skips it, or an old 'off' from the v1 key still hides it; why_new=user asked the trailer to always show (off only via the racing-center setting); seam=none; no_claim=actual rendering
test('트레일러: 무조건 나옴 — 움직임 줄이기 · 차 로딩 실패 · WebGL 없음에도, 끄는 건 센터 설정뿐', () => {
  const src = source('../src/racing/center/RacingTrailer.ts');
  assert.doesNotMatch(src, /prefers-reduced-motion/);
  assert.doesNotMatch(src, /if \(!built\) \{ end\(\); return; \}/);
  assert.match(src, /const shown = built \?\? \[\]/);
  assert.match(src, /setTimeout\(end, TRAILER_SECONDS \* 1000\)/);
  assert.equal(TRAILER_SETTING_KEY, 'seoulisland.racing.trailer.v2', '예전 끔은 초기화');
});

// Value: protects=입장 영상은 레이싱 센터 오른쪽 위 버튼으로 켜고 끔 (센터 어디서나); fails_when=버튼이 사라지거나 눌러도 설정이 안 바뀌거나 설정 화면으로 튕김; why_new=센터 안 빠른 켜기/끄기; seam=none; no_claim=버튼 배치 화면
test('트레일러: 센터 오른쪽 위 입장 영상 켜짐/꺼짐 버튼 — 누르면 바뀌고 지금 화면 그대로', () => {
  const center = source('../src/racing/center/RacingCenter.ts');
  assert.match(center, /class="rc-video-toggle\$\{video \? ' on' : ''\}" data-act="videoToggle"/);
  assert.match(center, /act === 'videoToggle'\) \{ setTrailerEnabled\(!trailerEnabled\(\)\); this\.show\(this\.screen\); \}/);
  assert.match(source('../src/racing/center/center.css'), /\.rc-video-toggle \{ position: fixed; top: 14px; right: 16px;/);
});
