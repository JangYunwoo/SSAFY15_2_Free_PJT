import test from 'node:test';
import assert from 'node:assert/strict';
import { hasSeenTutorial, markTutorialSeen, shouldShowTutorial, TUTORIAL_VERSION, tutorialKey, tutorialSteps } from '../src/vehicle/creationTutorial.js';

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const ready = { status: 'ready', flowEnabled: true, ai: { available: true, costCoins: 300, estimatedSeconds: 60 } };

test('키: 버전 · 회원/손님별', () => {
  assert.equal(tutorialKey('a1'), `seoulisland.vehicleCreationTutorial.v${TUTORIAL_VERSION}:member:a1`);
  assert.equal(tutorialKey(null), `seoulisland.vehicleCreationTutorial.v${TUTORIAL_VERSION}:guest`);
  assert.notEqual(tutorialKey('a1', 1), tutorialKey('a1', 2));
});

test('처음 한 번: 매장 + 새 화면일 때만, 본 뒤에는 안 뜸, 계정마다 따로', () => {
  const s = memory();
  assert.equal(shouldShowTutorial({ flow: true, dealer: true, account: 'a1' }, s), true);
  assert.equal(shouldShowTutorial({ flow: true, dealer: false, account: 'a1' }, s), false, 'G 키 차고에서는 안 뜸');
  assert.equal(shouldShowTutorial({ flow: false, dealer: true, account: 'a1' }, s), false, '새 화면이 꺼지면 예전 화면 그대로');
  assert.equal(markTutorialSeen('a1', s), true);
  assert.equal(hasSeenTutorial('a1', s), true);
  assert.equal(shouldShowTutorial({ flow: true, dealer: true, account: 'a1' }, s), false);
  assert.equal(shouldShowTutorial({ flow: true, dealer: true, account: 'b2' }, s), true, '다른 계정은 따로');
  // 버전이 오르면 다시 보임 (옛 버전 기록만 있는 상태)
  s.m.clear(); s.setItem(tutorialKey('a1', TUTORIAL_VERSION - 1 || 0), 'done');
  assert.equal(shouldShowTutorial({ flow: true, dealer: true, account: 'a1' }, s), true);
});

test('저장소를 못 쓰면 자동으로 띄우지 않고 오류도 내지 않음', () => {
  assert.equal(shouldShowTutorial({ flow: true, dealer: true, account: 'a1' }, broken), false);
  assert.equal(hasSeenTutorial('a1', broken), false);
  assert.equal(markTutorialSeen('a1', broken), false);
});

test('단계: 서버 비용 · 시간 · 그린 탈것 비용 · 한도, 내부 용어 없음', () => {
  const steps = tutorialSteps(ready);
  assert.deepEqual(steps.map((s) => s.id), ['ways', 'draw', 'result', 'look', 'own']);
  const text = steps.flatMap((s) => [s.title, ...s.lines]).join('\n');
  assert.match(text, /300벨/);
  assert.match(text, /약 1분/);
  assert.match(text, /200벨/);
  assert.match(text, /5대/);
  assert.match(text, /모두 돌려드려요/);
  assert.match(text, /G 키/);
  for (const word of [/hunyuan/i, /\bGLB\b/i, /worker/i, /mesh/i, /quality gate/i, /워커/, /메시/]) assert.doesNotMatch(text, word);
  // 무료 · 모르는 설정
  assert.match(tutorialSteps({ ai: { costCoins: 0 } }).flatMap((s) => s.lines).join(' '), /무료예요/);
  assert.match(tutorialSteps(null)[0].lines[0], /벨이 들어요/);
  assert.doesNotMatch(tutorialSteps(null)[0].lines[0], /null|undefined|NaN/);
});
