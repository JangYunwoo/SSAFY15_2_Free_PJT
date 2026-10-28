import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BgmPlayer, bgmTrackFor, loadBgmSettings, BGM_FADE, LOOP_XFADE, VOICE_DUCK, DEFAULT_BGM, TOGGLE_FADE } from '../src/game/bgm.js';
import { BGM_TRACKS, BGM_TRACK } from '../src/game/bgmTracks.js';

// 가짜 브라우저: <audio> · localStorage · 탭 숨김 · 첫 입력
function fakeEnv({ store = new Map() } = {}) {
  const audios = [];
  const env = {
    audios, store, isHidden: false, gesture: null,
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    createAudio(src) {
      const a = { src, currentTime: 0, duration: 120, paused: true, volume: 1, plays: 0,
        play() { this.paused = false; this.plays++; return Promise.resolve(); }, pause() { this.paused = true; } };
      audios.push(a); return a;
    },
    hidden: () => env.isHidden,
    onGesture: (fn) => { env.gesture = fn; },
  };
  return env;
}
const run = (p, sec, dt = 0.05) => { for (let t = 0; t < sec - 1e-9; t += dt) p.tick(dt); };
const playing = (env) => env.audios.filter((a) => !a.paused);
const fileOf = (id) => BGM_TRACK[id].file;
function started(opts) {
  const env = fakeEnv(opts), seen = [];
  const p = new BgmPlayer({ env, publish: (m) => seen.push(m) });
  env.gesture();
  return { env, p, seen };
}

test('장소 → 곡: 미니게임 끔 · 레이싱 · 카지노 · 실내 · 운전 · 동승 · 섬 · 바다 · 마을', () => {
  assert.equal(bgmTrackFor({ mode: 'mini' }), null);
  assert.equal(bgmTrackFor({ mode: 'racing' }), 'driving');
  assert.equal(bgmTrackFor({ mode: 'interior', interiorKind: 'casino' }), 'casino');
  for (const kind of ['boutique', 'clinic', 'salon', 'bank', 'home', 'residence', 'farmtower', 'farmshop', 'multicampus', 'noryangjin', 'realty'])
    assert.equal(bgmTrackFor({ mode: 'interior', interiorKind: kind }), 'lounge', kind);
  assert.equal(bgmTrackFor({ mode: 'world', driving: true, area: '강원 아일랜드' }), 'driving', '운전이 섬보다 먼저');
  assert.equal(bgmTrackFor({ mode: 'world', riding: true }), 'driving');
  for (const area of ['강원 아일랜드', '농장섬', '바다']) assert.equal(bgmTrackFor({ mode: 'world', area }), 'island', area);
  assert.equal(bgmTrackFor({ mode: 'world', taxi: true, area: '한강' }), 'island', '수상택시');
  assert.equal(bgmTrackFor({ mode: 'world', seaFishing: true, area: '강남' }), 'island', '바다낚시');
  for (const area of ['강북', '강남', '한강', '서울섬']) assert.equal(bgmTrackFor({ mode: 'world', area }), 'town', area);
  for (const mode of ['title', 'make', 'construction', 'loading']) assert.equal(bgmTrackFor({ mode }), 'town', mode);
});

test('곡 파일 다섯 개가 public/audio/bgm 에 있음 · 원본 이름과 짝', () => {
  assert.deepEqual(BGM_TRACKS.map((t) => t.title), ['Wholesome', 'Bossa Antigua', 'Island Meet and Greet', 'Deadly Roulette', 'Cool Blast']);
  for (const t of BGM_TRACKS) assert.ok(existsSync(new URL(`../public/${t.file}`, import.meta.url)), t.file);
  const credits = readFileSync(new URL('../../CREDITS.md', import.meta.url), 'utf8');
  for (const t of BGM_TRACKS) assert.ok(credits.includes(`"${t.title}" Kevin MacLeod (incompetech.com)`), t.title);
});

test('첫 입력 전에는 재생하지 않고, 입력하면 지금 장소 곡을 키움', () => {
  const env = fakeEnv(), p = new BgmPlayer({ env });
  p.play('town'); run(p, 1);
  assert.equal(playing(env).length, 0);
  env.gesture();
  assert.equal(playing(env)[0]?.src, fileOf('town'), '입력 처리 안에서 바로 재생');
  run(p, BGM_FADE);
  assert.ok(Math.abs(playing(env)[0].volume - DEFAULT_BGM.volume) < 1e-6, '페이드인 끝 = 설정 음량');
});

test('같은 곡 장소끼리 이동: 처음부터 다시 시작하지 않음', () => {
  const { env, p } = started();
  p.play('lounge'); run(p, 2);
  const a = playing(env)[0], plays = a.plays;
  a.currentTime = 42;
  p.play('lounge'); run(p, 2); // 편집샵 → 은행처럼 실내끼리
  assert.equal(playing(env).length, 1);
  assert.equal(a.currentTime, 42);
  assert.equal(a.plays, plays, 'play() 를 다시 부르지 않음');
});

test('다른 곡: 지금 곡을 줄이며 멈추고 새 곡을 키움 · 돌아오면 멈춘 곳부터', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  const town = playing(env)[0];
  town.currentTime = 30;
  p.play('casino'); run(p, BGM_FADE / 2);
  const casino = env.audios.find((a) => a.src === fileOf('casino'));
  assert.ok(!town.paused && !casino.paused, '전환 중엔 둘 다 (교차)');
  assert.ok(town.volume < DEFAULT_BGM.volume && casino.volume > 0);
  run(p, BGM_FADE);
  assert.ok(town.paused, '줄인 뒤 멈춤');
  assert.ok(Math.abs(casino.volume - DEFAULT_BGM.volume) < 1e-6);
  p.play('town'); run(p, 0.1);
  assert.ok(!town.paused);
  assert.equal(town.currentTime, 30, '멈춘 자리에서 이어서');
});

test('미니게임(곡 없음)이면 줄이며 멈춤', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  p.play(null); run(p, BGM_FADE + 0.1);
  assert.equal(playing(env).length, 0);
});

test('끊김 없는 반복: 끝나기 전에 같은 곡 두 번째 오디오를 처음부터 겹쳐 키움', () => {
  const { env, p } = started();
  p.play('driving'); run(p, 2);
  const first = playing(env)[0];
  first.currentTime = first.duration - LOOP_XFADE + 0.01;
  run(p, 0.1);
  const both = env.audios.filter((a) => a.src === fileOf('driving'));
  assert.equal(both.length, 2);
  assert.ok(!both[1].paused && both[1].currentTime === 0);
  run(p, LOOP_XFADE + 0.1);
  assert.ok(first.paused, '겹친 뒤 앞 오디오는 멈춤');
  assert.ok(Math.abs(both[1].volume - DEFAULT_BGM.volume) < 1e-6);
  both[1].currentTime = both[1].duration - LOOP_XFADE + 0.01; run(p, 0.1);
  assert.ok(!first.paused && first.currentTime === 0, '다음 반복은 다시 첫 오디오');
});

test('설정: 끄기 · 음량이 저장되고 새로고침(새 플레이어) 뒤에도 유지 · 끄면 재생 안 함', () => {
  const store = new Map();
  const { env, p, seen } = started({ store });
  p.play('town'); run(p, 2);
  p.setVolume(0.2); run(p, 0.1);
  assert.ok(Math.abs(playing(env)[0].volume - 0.2) < 1e-6);
  p.toggle(); run(p, BGM_FADE + 0.1);
  assert.equal(playing(env).length, 0);
  assert.deepEqual(seen.at(-1), { on: false, volume: 0.2, track: 'town' });
  assert.deepEqual(loadBgmSettings(env.storage), { on: false, volume: 0.2 });
  const again = started({ store });
  again.p.play('town'); run(again.p, 2);
  assert.deepEqual(again.p.settings, { on: false, volume: 0.2 });
  assert.equal(playing(again.env).length, 0);
});

test('저장값이 없거나 깨졌으면 기본 (켜짐 · 50%)', () => {
  assert.deepEqual(loadBgmSettings(null), DEFAULT_BGM);
  assert.deepEqual(loadBgmSettings({ getItem: () => '{oops' }), DEFAULT_BGM);
  assert.deepEqual(loadBgmSettings({ getItem: () => '{"on":true,"volume":7}' }), { on: true, volume: 1 });
});

test('보이스 채팅 중엔 음량을 낮추고, 끄면 되돌림', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  p.setDuck(true); run(p, 1);
  assert.ok(Math.abs(playing(env)[0].volume - DEFAULT_BGM.volume * VOICE_DUCK) < 1e-6);
  p.setDuck(false); run(p, 1);
  assert.ok(Math.abs(playing(env)[0].volume - DEFAULT_BGM.volume) < 1e-6);
});

test('탭을 떠나면 줄이며 멈추고, 돌아오면 이어서 재생', () => {
  const { env, p } = started();
  p.play('island'); run(p, 2);
  const a = playing(env)[0];
  a.currentTime = 12;
  env.isHidden = true; run(p, 1);
  assert.ok(a.paused);
  env.isHidden = false; run(p, 1);
  assert.ok(!a.paused);
  assert.equal(a.currentTime, 12);
  assert.ok(Math.abs(a.volume - DEFAULT_BGM.volume) < 1e-6);
});

test('첫 입력 때 모든 곡의 오디오를 소리 없이 깨워 둠 (나중에 입력 없이 장소가 바뀌어도 틀 수 있게)', async () => {
  const { env } = started();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.audios.length, BGM_TRACKS.length * 2);
  assert.ok(env.audios.every((a) => a.plays === 1 && a.paused && !a.muted));
});

test('재생이 막히면(자동 재생 정책) 다음 입력 때 다시', async () => {
  const env = fakeEnv(), p = new BgmPlayer({ env });
  const create = env.createAudio;
  let block = true;
  env.createAudio = (src) => { const a = create(src); const ok = a.play; a.play = function () { if (block) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })); return ok.call(this); }; return a; };
  p.play('town'); env.gesture();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(p.unlocked, false);
  block = false; env.gesture();
  assert.equal(playing(env).length, 1);
});

test('켜기 · 끄기: 0.5초 페이드 · 꺼진 채 장소가 바뀌어도 소리 없음 · 다시 켜면 지금 장소 곡', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  const town = playing(env)[0];
  p.toggle(); run(p, TOGGLE_FADE / 2);
  assert.ok(!town.paused && town.volume > 0 && town.volume < DEFAULT_BGM.volume, '줄어드는 중');
  run(p, TOGGLE_FADE / 2 + 0.1);
  assert.equal(playing(env).length, 0, `${TOGGLE_FADE}초 뒤 멈춤`);
  for (const id of ['lounge', 'casino', 'island', 'driving']) { p.play(id); run(p, 2); assert.equal(playing(env).length, 0, `꺼진 채 ${id}`); }
  p.toggle(); run(p, TOGGLE_FADE + 0.05);
  assert.deepEqual(playing(env).map((a) => a.src), [BGM_TRACK.driving.file], '지금 장소 곡만');
  assert.ok(Math.abs(playing(env)[0].volume - DEFAULT_BGM.volume) < 1e-6, `${TOGGLE_FADE}초 만에 원래 음량`);
});
