import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMERA_GAMES, PlayedGames, STORY_CAMERA_RECOMMENDED, STORY_MINIGAME, cameraErrorText, isCameraGame, minigameName, storyMinigameEntry } from '../src/game/cameraGames.js';

const entry = (game, x, z, extra = {}) => ({ kind: 'minigame', game, x, z, label: `${game} 하기`, ...extra });

test("story minigame guide always points at Yuna's K-pop stage, matching the server", () => {
  const world = [
    entry('fruit', 1, 0),
    { kind: 'quest', game: 'kpop', x: 0, z: 0 },
    entry('kpop', 30, 0),
  ];
  assert.equal(STORY_MINIGAME, 'kpop');
  assert.equal(storyMinigameEntry(world).x, 30);
  assert.equal(storyMinigameEntry([entry('kpop', 2, 0, { hidden: true })]), null);
  const server = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/story/StoryProgressionService.java', import.meta.url), 'utf8');
  assert.match(server, /STORY_MINIGAME = "kpop"/);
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
