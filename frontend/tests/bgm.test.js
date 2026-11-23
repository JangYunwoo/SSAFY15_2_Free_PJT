import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BgmPlayer, getBgm, setIslandMusicVolume, bgmTrackFor, bgmPlaceFor, fatigueLevel, loadBgmSettings, BGM_FADE, BGM_FATIGUE, LOOP_XFADE, DEFAULT_BGM, TOGGLE_FADE } from '../src/game/bgm.js';
import { BGM_TRACKS, BGM_TRACK, TUTORIAL_BGM_LEVEL } from '../src/game/bgmTracks.js';

// 가짜 브라우저: <audio> · localStorage · 탭 숨김 · 첫 입력 · 페이지 떠나기 · 피로 방지 시간
function fakeEnv({ store = new Map(), fatigue } = {}) {
  const audios = [];
  const env = {
    audios, store, isHidden: false, gesture: null, fatigue, disposed: 0,
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    createAudio(src) {
      const a = { src, currentTime: 0, duration: 120, paused: true, volume: 1, plays: 0,
        play() { this.paused = false; this.plays++; return Promise.resolve(); }, pause() { this.paused = true; },
        removeAttribute(n) { if (n === 'src') this.src = ''; }, load() { this.currentTime = 0; } };
      audios.push(a); return a;
    },
    hidden: () => env.isHidden,
    onGesture: (fn) => { env.gesture = fn; },
    onPageHide: (hide, show) => { env.pagehide = hide; env.pageshow = show; },
    dispose: () => { env.disposed++; },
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

test('곡 파일 여섯 개가 public/audio/bgm 에 있음 · 원본 이름과 짝', () => {
  assert.deepEqual(BGM_TRACKS.map((t) => t.title), ['Wholesome', 'Bossa Antigua', 'Island Meet and Greet', 'Deadly Roulette', 'Cool Blast', 'Plain Loafer']);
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

test('다른 곡: 지금 곡을 다 줄여 멈춘 다음에 새 곡을 키움 (두 곡이 겹쳐 들리지 않음) · 떠난 곡은 내려놓고 다시 오면 처음부터', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  const town = playing(env)[0];
  town.currentTime = 30;
  p.play('island'); // 섬 · 바다로
  const island = p.tracks.get('island').els[0];
  let overlap = 0;
  for (let t = 0; t < BGM_FADE * 2 + 0.2; t += 0.05) { p.tick(0.05); if (playing(env).filter((a) => a.volume > 0).length > 1) overlap++; }
  assert.equal(overlap, 0, '어느 순간에도 소리 나는 곡은 하나');
  assert.ok(town.paused && town.unloaded && town.src === '', '앞 곡은 멈추고 받아 둔 소리까지 내려놓음');
  assert.ok(Math.abs(island.volume - DEFAULT_BGM.volume * 0.8) < 1e-6, '섬 곡은 설정 음량의 80%');
  p.setVolume(0.25); run(p, 0.1);
  assert.ok(Math.abs(island.volume - 0.2) < 1e-6, '사용자 음량에도 섬 곡 배율 적용');
  p.setVolume(DEFAULT_BGM.volume);
  p.play('town'); run(p, BGM_FADE * 2 + 0.1);
  assert.ok(!town.paused && town.src === fileOf('town'), '다시 받아서 틂');
  assert.equal(town.currentTime, 0, '처음부터');
});

test('해안선에서 섬 ↔ 마을이 자꾸 바뀌어도 두 곡이 겹치지 않음', () => {
  const { env, p } = started();
  p.play('town'); run(p, 2);
  let overlap = 0;
  for (let n = 0; n < 40; n++) { p.play(n % 2 ? 'town' : 'island'); for (let k = 0; k < 7; k++) { p.tick(0.05); if (playing(env).filter((a) => a.volume > 0).length > 1) overlap++; } }
  assert.equal(overlap, 0);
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
  assert.deepEqual(seen.at(-1), { on: false, volume: 0.2, track: 'town', resting: false });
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
  assert.ok(Math.abs(a.volume - DEFAULT_BGM.volume * 0.8) < 1e-6);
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

test('빠르게 들락날락 (야외 → 라운지 → 야외 → 카지노 → 야외 …): 소리 나는 곡은 언제나 하나 · 곡이 쌓이지 않음', () => {
  const { env, p } = started();
  const route = ['town', 'lounge', 'town', 'casino', 'town', 'lounge', 'island', 'town', 'driving', 'town'];
  let worst = 0;
  for (let n = 0; n < 60; n++) {
    p.play(route[n % route.length], `place${n}`);
    for (let k = 0; k < 9; k++) { p.tick(0.05); worst = Math.max(worst, p.audible()); }
  }
  run(p, BGM_FADE * 2 + 0.2);
  assert.equal(worst, 1, '어느 순간에도 하나');
  assert.equal(p.audible(), 1);
  assert.equal(playing(env).length, 1, '재생 중인 오디오도 하나');
  assert.equal(env.audios.length, BGM_TRACKS.length * 2, '오디오는 처음 만든 것 그대로 (새로 쌓이지 않음)');
});

test('탭을 닫거나 페이지를 떠나면(pagehide) 바로 전부 멈춤 · 돌아오면(pageshow) 다시', () => {
  const { env, p } = started();
  p.play('lounge'); run(p, 2);
  env.pagehide();
  assert.equal(playing(env).length, 0, '페이드 없이 바로');
  run(p, 1);
  assert.equal(playing(env).length, 0);
  env.pageshow(); run(p, BGM_FADE + 0.1);
  assert.equal(playing(env).length, 1);
});

test('플레이어는 페이지에 하나 (getBgm): 다시 불러도 같은 것 · 예전 것(다른 클래스)은 정리 · dispose 는 소리 · 타이머 · 입력 감지를 끔', () => {
  const KEY = '__seoulIslandBgm';
  globalThis[KEY] = new BgmPlayer({ env: fakeEnv() });
  const a = getBgm(), b = getBgm({ publish: () => {} });
  assert.equal(a, b);
  const old = { dispose() { this.gone = true; } };
  globalThis[KEY] = old;
  const fresh = getBgm({ env: fakeEnv() });
  assert.ok(old.gone, '예전 플레이어 정리');
  assert.ok(fresh instanceof BgmPlayer && fresh !== a);
  const { env: e2, p } = started();
  p.play('town'); run(p, 2);
  p.dispose();
  assert.equal(playing(e2).length, 0);
  assert.equal(e2.disposed, 1, '타이머 · 이벤트 정리');
  p.tick(1); assert.equal(playing(e2).length, 0, '버린 뒤엔 아무것도 안 함');
  delete globalThis[KEY];
});

test('음량 슬라이더는 0%에서 끄고 다시 올리면 켠다', () => {
  const KEY = '__seoulIslandBgm';
  const previous = globalThis[KEY];
  const player = globalThis[KEY] = new BgmPlayer({ env: fakeEnv() });
  try {
    setIslandMusicVolume(0);
    assert.equal(player.settings.volume, 0);
    assert.equal(player.settings.on, false);
    setIslandMusicVolume(0.65);
    assert.equal(player.settings.volume, 0.65);
    assert.equal(player.settings.on, true);
  } finally {
    player.dispose();
    if (previous === undefined) delete globalThis[KEY];
    else globalThis[KEY] = previous;
  }
});

test('피로 방지: 같은 장소에 머물면 줄다가 꺼짐 (켜기 설정은 그대로) · 장소가 바뀌면(같은 곡이어도) 원래 음량 · 쉬는 중 버튼은 다시 틀기', () => {
  assert.deepEqual(BGM_FATIGUE, { fadeFrom: 120, offAt: 180 }, '기본 2분 · 3분');
  assert.equal(fatigueLevel(60), 1); assert.equal(fatigueLevel(150), 0.5); assert.equal(fatigueLevel(200), 0);
  const { env, p, seen } = started({ fatigue: { fadeFrom: 10, offAt: 15 } });
  const vol = () => playing(env)[0]?.volume ?? 0;
  p.play('lounge', 'in:shop:boutique'); run(p, 9);
  assert.ok(Math.abs(vol() - DEFAULT_BGM.volume) < 1e-6, '10초 전엔 그대로');
  run(p, 3.5);
  assert.ok(vol() > 0.1 && vol() < 0.3, `12.5초: 줄어드는 중 (${vol().toFixed(2)})`);
  run(p, 3);
  assert.equal(playing(env).length, 0, '15초: 꺼짐');
  assert.ok(p.settings.on && p.resting, '켜기 설정은 켜짐 · 쉬는 중');
  assert.equal(seen.at(-1).resting, true);
  p.play('lounge', 'in:shop:bank'); run(p, TOGGLE_FADE + 0.1); // 같은 곡 다른 장소
  assert.ok(Math.abs(vol() - DEFAULT_BGM.volume) < 1e-6, '같은 곡이어도 장소가 바뀌면 원래 음량');
  assert.ok(!p.resting);
  run(p, 16);
  assert.ok(p.resting && playing(env).length === 0);
  p.toggle(); run(p, TOGGLE_FADE + 0.1);
  assert.ok(p.settings.on && !p.resting, '버튼: 끄지 않고 다시 틂');
  assert.ok(Math.abs(vol() - DEFAULT_BGM.volume) < 1e-6);
  run(p, 16);
  p.play('town', 'out:종로구'); run(p, BGM_FADE + 0.1); // 쉬는 중에 다른 곡 장소로: 기다리지 않고 바로
  assert.ok(Math.abs(vol() - DEFAULT_BGM.volume) < 1e-6 && playing(env)[0].src === fileOf('town'));
});

test('피로 방지 장소: 건물 안은 그 건물 · 섬 위는 구 · 섬 · 한강 · 바다 + 탈것', () => {
  assert.equal(bgmPlaceFor({ mode: 'interior', interiorPlace: 'shop:boutique' }), 'in:shop:boutique');
  assert.notEqual(bgmPlaceFor({ mode: 'interior', interiorPlace: 'shop:boutique' }), bgmPlaceFor({ mode: 'interior', interiorPlace: 'shop:bank' }));
  assert.equal(bgmPlaceFor({ mode: 'world', placeName: '종로구' }), 'out:종로구');
  assert.equal(bgmPlaceFor({ mode: 'world', placeName: '종로구', driving: true }), 'out:종로구:car');
  assert.equal(bgmPlaceFor({ mode: 'world', placeName: '한강', taxi: true }), 'out:한강:boat');
  assert.equal(bgmPlaceFor({ mode: 'title' }), 'title');
});

// 첫 튜토리얼 (신규 · 다시 보기): Plain Loafer · 메인화면 · 캐릭터 만들기 · 튜토리얼 뒤는 원래 곡 그대로
test('첫 튜토리얼 동안만 Plain Loafer · 다른 화면은 원래 곡', () => {
  assert.equal(bgmTrackFor({ mode: 'world', area: '강북', tutorial: true }), 'tutorial');
  assert.equal(bgmTrackFor({ mode: 'world', area: '강원 아일랜드', driving: true, tutorial: true }), 'tutorial', '튜토리얼이 먼저');
  for (const mode of ['title', 'make']) assert.equal(bgmTrackFor({ mode }), 'town', `${mode}: 원래대로`);
  assert.equal(bgmTrackFor({ mode: 'world', area: '강북', tutorial: false }), 'town', '튜토리얼이 끝나면 원래 곡');
  assert.equal(bgmPlaceFor({ mode: 'world', placeName: '중구', tutorial: true }), 'tutorial');
  assert.equal(BGM_TRACK.tutorial.level, TUTORIAL_BGM_LEVEL);
  assert.ok(Math.abs(DEFAULT_BGM.volume * TUTORIAL_BGM_LEVEL - 0.35) < 1e-9, '기본 설정에서 0.35');
});

test('튜토리얼 흐름: 마을 곡을 줄인 뒤 Plain Loafer 를 처음부터 · 컷신 → 대화 → 컷신 동안 이어서 · 끝나면 줄여 멈추고 마을 곡 · 다시 보기는 또 처음부터', () => {
  const { env, p } = started();
  const tut = () => p.tracks.get('tutorial')?.els[0];
  p.play('town', 'out:중구'); run(p, 2);
  const town = playing(env)[0];
  p.play('tutorial', 'tutorial'); // 첫 튜토리얼 시작 (신규 가입 · 다시 보기 같음)
  let overlap = 0;
  for (let t = 0; t < BGM_FADE * 2 + 0.2; t += 0.05) { p.tick(0.05); if (playing(env).filter((a) => a.volume > 0).length > 1) overlap++; }
  assert.equal(overlap, 0, '마을 곡과 겹치지 않음');
  assert.ok(town.paused, '마을 곡은 멈춤');
  assert.ok(!tut().paused && tut().currentTime === 0, 'Plain Loafer 처음부터');
  assert.ok(Math.abs(tut().volume - DEFAULT_BGM.volume * TUTORIAL_BGM_LEVEL) < 1e-6, '튜토리얼 곡 음량 (설정 × 0.7)');
  const plays = tut().plays;
  tut().currentTime = 50;
  for (let n = 0; n < 20; n++) { p.play('tutorial', 'tutorial'); p.tick(0.05); } // 단계가 바뀌며 여러 번 골라도
  assert.equal(tut().currentTime, 50, '처음부터 다시 시작하지 않음');
  assert.equal(tut().plays, plays, 'play() 를 다시 부르지 않음');
  run(p, BGM_FATIGUE.offAt + 10); // 오래 걸려도 피로 방지로 줄지 않음
  assert.ok(!p.resting && Math.abs(tut().volume - DEFAULT_BGM.volume * TUTORIAL_BGM_LEVEL) < 1e-6, '피로 방지 없음');
  p.play('town', 'out:중구'); // 끝 · 건너뛰기
  run(p, BGM_FADE / 2);
  assert.ok(!tut().paused && tut().volume > 0 && tut().volume < DEFAULT_BGM.volume * TUTORIAL_BGM_LEVEL, '줄어드는 중 (뚝 끊기지 않음)');
  run(p, BGM_FADE * 1.5 + 0.1);
  assert.ok(tut().paused && tut().unloaded, '다 줄면 멈추고 내려놓음');
  assert.ok(Math.abs(playing(env)[0].volume - DEFAULT_BGM.volume) < 1e-6 && playing(env)[0].src === fileOf('town'), '마을 곡으로');
  p.play('tutorial', 'tutorial'); run(p, BGM_FADE * 2 + 0.1); // 튜토리얼 다시 보기
  assert.ok(!tut().paused && tut().currentTime === 0, '다시 들어오면 처음부터');
});

test('튜토리얼을 나가며 곡이 줄어드는 도중에 다시 들어와도 처음부터', () => {
  const { p } = started();
  const tut = () => p.tracks.get('tutorial').els[p.tracks.get('tutorial').cur];
  p.play('tutorial', 'tutorial'); run(p, BGM_FADE + 0.1);
  tut().currentTime = 40;
  p.play('town', 'out:중구'); run(p, BGM_FADE / 3); // 건너뛰기 → 줄어드는 중
  assert.ok(p.tracks.get('tutorial').gain > 0, '아직 줄어드는 중');
  p.play('tutorial', 'tutorial'); run(p, BGM_FADE * 2 + 0.1); // 바로 다시 보기
  assert.ok(!tut().paused, '다시 재생');
  assert.ok(tut().currentTime === 0, `처음부터 (${tut().currentTime})`);
});

test('튜토리얼 곡도 음악 끄기 설정을 따름', () => {
  const { env, p } = started();
  p.setOn(false);
  p.play('tutorial', 'tutorial'); run(p, BGM_FADE * 2);
  assert.equal(playing(env).filter((a) => a.volume > 0).length, 0);
});

test('강원 아일랜드 클럽 안: club 곡이 목록에 있으면 클럽 곡 · 없으면 섬 곡 그대로 · 운전 중엔 운전 곡', async () => {
  const { BGM_TRACK } = await import('../src/game/bgmTracks.js');
  const at = { mode: 'world', area: '강원 아일랜드', inClub: true };
  assert.equal(bgmTrackFor(at), BGM_TRACK.club ? 'club' : 'island');
  assert.equal(bgmTrackFor({ ...at, inClub: false }), 'island');
  assert.equal(bgmTrackFor({ ...at, driving: true }), 'driving');
  const { inClubZone, CLUB_ZONE } = await import('../src/game/gangwonClub.js');
  assert.ok(inClubZone(CLUB_ZONE.x, CLUB_ZONE.z) && !inClubZone(CLUB_ZONE.x + CLUB_ZONE.r + 1, CLUB_ZONE.z));
});

test('club lasers have enough height segments to bend with the curved horizon, so a far laser does not hang from the sky', async () => {
  const { clubLaserGeometry, CLUB_LASER } = await import('../src/game/gangwonClub.js');
  const g = clubLaserGeometry();
  assert.equal(g.parameters.height, CLUB_LASER.length);
  assert.ok(g.parameters.heightSegments >= CLUB_LASER.length / 2, 'one ring at least every 2 units');
  g.computeBoundingBox();
  assert.ok(Math.abs(g.boundingBox.min.y) < 1e-6, 'starts at the roof');
});
