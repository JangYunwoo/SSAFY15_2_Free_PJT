import test from 'node:test';
import assert from 'node:assert/strict';
import { withAgentDrivers } from '../src/racing/center/agentSeats.ts';

// 레이싱 센터 혼자 하기: 서버가 앉힌 에이전트가 앞 AI 자리부터 (섬 옷 그대로), 모자라면 주민 AI 그대로
test('에이전트가 앞 자리부터 · 남는 자리는 주민 AI', () => {
  const npcs = { aiDrivers: [{ name: '부릉', look: { suit: 1 } }, { name: '도토리', look: { suit: 2 } }, { name: '첨벙' }], crowdLooks: [] };
  const out = withAgentDrivers(npcs, [{ name: '솜이', look: { type: 'human' } }, { name: '<모카>' }]);
  assert.deepEqual(out.aiDrivers.map((d) => d.name), ['솜이', '모카', '첨벙']);
  assert.deepEqual(out.aiDrivers[0].look, { type: 'human' });
  assert.equal(out.aiDrivers[1].look, undefined);
  assert.equal(out.crowdLooks, npcs.crowdLooks);
});

test('에이전트가 없으면 그대로 · 주민이 없어도 에이전트 자리는 생긴다', () => {
  const npcs = { aiDrivers: [{ name: '부릉' }] };
  assert.equal(withAgentDrivers(npcs, []), npcs);
  assert.equal(withAgentDrivers(npcs, null), npcs);
  assert.deepEqual(withAgentDrivers({}, [{ name: '솜이' }]).aiDrivers, [{ name: '솜이', look: undefined }]);
});

test('a missing participant name falls back to friend copy', () => {
  assert.deepEqual(withAgentDrivers({}, [{ name: '' }]).aiDrivers, [{ name: '친구' }]);
});
