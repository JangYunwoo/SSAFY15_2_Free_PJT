import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMERA_GAMES, PlayedGames, STORY_CAMERA_RECOMMENDED, cameraErrorText, isCameraGame, minigameName, pickStoryMinigame } from '../src/game/cameraGames.js';

const entry = (game, x, z, extra = {}) => ({ kind: 'minigame', game, x, z, label: `${game} 하기`, ...extra });

test('story minigame recommendation picks the nearest unplayed camera game', () => {
  const world = [
    entry('bug', 1, 0), // 카메라 없음
    entry('kpop', 2, 0), // 해 봄
    entry('claw', 5, 0, { hidden: true }), // 숨김
    entry('duckboat', 6, 0), // 등급 잠금
    entry('fruit', 9, 0),
    entry('parade', 30, 0),
    { kind: 'quest', game: 'fruit', x: 0, z: 0 },
  ];
  const pick = pickStoryMinigame(world, { x: 0, z: 0 }, new Set(['kpop']), (g) => g === 'duckboat');
  assert.equal(pick.game, 'fruit');
  assert.equal(pickStoryMinigame(world, { x: 31, z: 0 }, ['kpop']).game, 'parade');
  assert.equal(pickStoryMinigame(world, { x: 0, z: 0 }, ['kpop', 'fruit', 'parade', 'duckboat']), null);
});

test('camera game list matches the server catalog (catchball is now the camera-less fielding game)', () => {
  const catalog = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/game/GameCatalog.java', import.meta.url), 'utf8');
  const server = /CAMERA_GAMES = List\.of\(([^)]*)\)/.exec(catalog)[1].match(/"([a-z]+)"/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...CAMERA_GAMES].sort(), server.sort());
  assert.equal(isCameraGame('catchball'), false);
  assert.equal(isCameraGame('kpop'), true);
});

test('names, camera errors, and played-game store', async () => {
  assert.equal(minigameName({ label: '닭 몰이 시작' }), '닭 몰이');
  // 미션 판에서 카메라를 못 켜면: 키보드로 해도 인정 · 손 인식이면 냥 4배 (×4 는 서버가 MEDIAPIPE 판에만)
  assert.match(cameraErrorText({ name: 'NotAllowedError' }, true), /키보드로 해도 괜찮아요! 미션은 인정돼요 · 대신 손으로 하면 냥이 4배예요/);
  assert.match(STORY_CAMERA_RECOMMENDED, /카메라를 켜고 손\(몸\) 인식으로 하면 냥이 4배예요 · 키보드로 해도 미션은 인정돼요/);
  assert.match(cameraErrorText({ name: 'NotAllowedError' }, false), /키보드로 할게요/);
  const played = new PlayedGames();
  let seen = 0;
  played.subscribe(() => { seen += 1; });
  await played.load('p1', async () => ({ games: ['kpop'] }));
  assert.equal(played.has('kpop'), true);
  played.mark('fruit'); played.mark('fruit');
  assert.equal(played.has('fruit'), true);
  assert.equal(seen, 2);
  await played.load(null, async () => ({ games: ['x'] }));
  assert.equal(played.ids.size, 0);
});
