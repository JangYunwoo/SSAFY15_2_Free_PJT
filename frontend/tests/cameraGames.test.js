import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMERA_GAMES, PlayedGames, cameraErrorText, isCameraGame, minigameName } from '../src/game/cameraGames.js';

test('camera game list matches the server catalog (catchball is now the camera-less fielding game)', () => {
  const catalog = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/game/GameCatalog.java', import.meta.url), 'utf8');
  const server = /CAMERA_GAMES = List\.of\(([^)]*)\)/.exec(catalog)[1].match(/"([a-z]+)"/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...CAMERA_GAMES].sort(), server.sort());
  assert.equal(isCameraGame('catchball'), false);
  assert.equal(isCameraGame('kpop'), true);
});

test('names, camera errors, and played-game store', async () => {
  assert.equal(minigameName({ label: '닭 몰이 시작' }), '닭 몰이');
  assert.match(cameraErrorText({ name: 'NotAllowedError' }), /키보드로 할게요/);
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
