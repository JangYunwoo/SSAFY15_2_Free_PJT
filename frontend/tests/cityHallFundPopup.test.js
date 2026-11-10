import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cityHallFundCard } from '../src/data/cityHallFunds.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');

// 시청 민원실에서 지원금을 받으면 퀘스트 완료와 같은 보상 팝업(동전 애니메이션) · 남색 긴 토스트는 없음 (2026-11-05)
test('city hall fund claim shows the quest-complete reward popup, not the long navy toast', () => {
  assert.deepEqual(cityHallFundCard('FARM_STARTER_FUND', 520), {
    icon: '🌱', kicker: 'CITY HALL', heading: '지원금 받기 완료!', title: '서울시청 민원실 · 생활 정착 지원금', coins: 520,
  });
  assert.equal(cityHallFundCard('SEOUL_ARRIVAL_BONUS', 1000).icon, '🏛️');
  assert.equal(cityHallFundCard('UNKNOWN', '30').title, '서울시청 민원실 · 정착 지원금');
  const claim = engineSource.slice(engineSource.indexOf('async function claimCityHallFund('), engineSource.indexOf('function guideCityHallFund('));
  assert.match(claim, /questCompleted\(cityHallFundCard\(r\.code, r\.coins\)\)/);
  assert.doesNotMatch(claim, /toast\(`🏛️ 민원실에서/);
});
