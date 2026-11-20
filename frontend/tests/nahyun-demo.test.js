import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 2026-11-20 시연(나현): 더블클릭 동행 · 보내기 · 차 동승 알림
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const followFn = engine.slice(engine.indexOf('async function startScriptedFollow'), engine.indexOf('function bringScriptedCompanionIntoCar'));

test('double-clicking Nahyun shows no "함께 갈게요" notice: she waves (server emote) and follows', () => {
  assert.match(followFn, /if\(started && !started\.demoCompanion\) toast\(/);
});

test('double-clicking Nahyun again ends the follow without a notice (she waves and walks back)', () => {
  assert.match(followFn, /if\(!current\.demoCompanion\) toast\(/);
  assert.doesNotMatch(followFn, /낚시하러 돌아가요/);
});

test('Nahyun is never auto-accepted into my car: the ride request card (accept / decline) decides', () => {
  assert.match(engine, /autoAccept: \(m\) => companionRiding\(\) && m\.from === companion\.current\(\)\?\.publicId && !agentConversation\.state\?\.demoCompanion/);
  const car = engine.slice(engine.indexOf('function bringScriptedCompanionIntoCar'), engine.indexOf('const nearbyAgents'));
  assert.match(car, /const asks=!!agentConversation\.state\.demoCompanion;/);
  assert.match(car, /if\(result && !asks\) toast\(/);
});

test('the automatic showcase right after a catch is marked auto, so demo residents never treat it as a brag', () => {
  assert.match(engine, /void fishingApi\.showcase\(caught\.id, true\)\.catch/);
  assert.match(engine, /const fish = await fishingApi\.showcase\(id\);/);
});

test('2026-11-20: a companion boarding or leaving its own boat shows no notice', () => {
  const afloat = engine.slice(engine.indexOf('function companionAfloat'), engine.indexOf('companion.onDisable(() => companionAfloat(0, 0, null));'));
  assert.doesNotMatch(afloat, /toast\(/);
  assert.match(afloat, /companion\.activity\('boat', 'world'\)/);
});
