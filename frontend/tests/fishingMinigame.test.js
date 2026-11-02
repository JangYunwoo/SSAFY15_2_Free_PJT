// @covers frontend/src/game/minigames/fishing.js
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';

// 미니게임 모듈은 월드 · 화면 모듈(Vite 전용 import.meta.env 등)을 끌어온다 → 이 테스트에서만 빈 모듈로 바꾼다
const STUBS = {
  '/src/game/world.js': 'export const box = () => null; export const makeTree = () => null;',
  '/src/game/toon.js': 'export const rbox = () => null; export const toonMat = () => null;',
  '/src/game/textures.js': 'export const waterTexture = () => null; export const plankTexture = () => null; export const rng = () => Math.random;',
  '/src/game/sfx.js': 'export const sfx = new Proxy({}, { get: () => () => {} });',
  '/src/game/minigames/camctl.js': 'export class CamControl {}',
  '/src/game/minigames/base.js': 'export class MiniGame {}',
};
register('data:text/javascript,' + encodeURIComponent(`const STUBS = ${JSON.stringify(STUBS)};
export async function load(url, context, next) {
  const hit = Object.keys(STUBS).find((path) => url.endsWith(path));
  return hit ? { format: 'module', source: STUBS[hit], shortCircuit: true } : next(url, context);
}`));
const { CATCH_LIFT_SECONDS, FishingGame } = await import('../src/game/minigames/fishing.js');

// 미니게임 낚시: 낚은 물고기를 머리 위로 든 채 기다리다가 Space · E · 클릭(주먹)으로 내려놓는다 (DOM 없는 부분 객체)
function caughtGame() {
  const game = Object.create(FishingGame.prototype);
  const messages = [];
  game.state = 'play';
  game.phase = 'caught';
  game.caughtT = 0;
  game.scene = new THREE.Scene();
  game.fishMesh = new THREE.Group();
  game.scene.add(game.fishMesh);
  let removed = 0;
  game.cardEl = { remove: () => { removed++; } };
  game.msg = (text) => messages.push(text);
  game.how = (key) => key;
  return { game, messages, removed: () => removed };
}

// Value: protects=미니게임에서도 낚은 물고기 · 카드가 내려놓을 때까지 남고 그 누름으로 던지지 않음; fails_when=1.7초 뒤 저절로 사라지거나 내려놓는 누름이 힘 모으기를 시작; why_new=내려놓기 신규; seam=engine 이 mini.keyDown/pointerDown 으로 press 를 부름; no_claim=모양
test('the minigame keeps the caught fish until a press puts it down, and that press does not charge', () => {
  const { game, messages, removed } = caughtGame();
  game.press();
  assert.equal(game.phase, 'caught', 'presses during the lift are ignored');
  game.caughtT = CATCH_LIFT_SECONDS + 10; // 오래 지나도 그대로 (step 은 더 이상 시간으로 끝내지 않음)
  assert.equal(game.phase, 'caught');
  game.press();
  assert.equal(game.phase, 'ready');
  assert.equal(removed(), 1, 'the catch card is removed');
  assert.equal(game.fishMesh, null);
  assert.equal(game.scene.children.length, 0);
  assert.match(messages.at(-1), /다시 던지기/);
  game.release();
  assert.equal(game.phase, 'ready', 'releasing the dismiss press does not cast');
  game.press();
  assert.equal(game.phase, 'charge', 'a fresh press charges');
});

test('ending the round clears a fish still being held', () => {
  const { game, removed } = caughtGame();
  assert.equal(game.dismissCatch(true), true);
  assert.equal(removed(), 1);
  assert.equal(game.dismissCatch(true), false);
});
