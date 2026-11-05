import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MainStory } from '../src/game/mainStory.js';
import { existsSync } from 'node:fs';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const phoneSource = readFileSync(new URL('../src/components/Phone.jsx', import.meta.url), 'utf8');
const story = (snapshot) => { const s = new MainStory({}); s.snapshot = snapshot; return s; };

const mapSearchSource = readFileSync(new URL('../src/components/MapSearch.jsx', import.meta.url), 'utf8');

// 섬에는 잠긴 콘텐츠가 없다 (2026-11-05): 메인 스토리 진행 · 콘텐츠 등급으로 막던 입구와 "…하면 열려요" 문구를 모두 지움
test('nothing on the island is locked: no story or tier gate, no "열려요" lock copy', () => {
  const s = new MainStory({});
  for (const fn of ['unlocked', 'garageUnlocked', 'missionAllows', 'tierLock', 'tasteAccess', 'unlockedTier', 'autoMoveUnlocked']) assert.equal(typeof s[fn], 'undefined', fn);
  assert.doesNotMatch(engineSource, /storyLocked\(|tierLocked\(|garageLocked\(|메인 스토리를 진행하면 열려요|GARAGE_LOCK_MESSAGE|콘텐츠 안내/);
  assert.equal(existsSync(new URL('../src/game/contentTiers.js', import.meta.url)), false, '등급 잠금 모듈 없음');
  assert.equal(existsSync(new URL('../src/components/useStoryGates.js', import.meta.url)), false, '잠긴 단추 표시 없음');
  assert.doesNotMatch(phoneSource, /🔒|열려요|garageLockedProps/);
  assert.match(phoneSource, /<b>\{t\('phoneCarGarage'\)\}<\/b><small>\{t\('phoneCarGarageHint'\)\}<\/small>/);
  // 낚시 · 농사 · 배달 · 미니게임 · 카지노 입구는 바로 들어간다
  for (const line of [
    "if (nearest.kind === 'seaFishing') { startSeaFishing(nearest.spot); return; }",
    "if (nearest.kind?.startsWith('farm')) { farm.interact(nearest); return; }",
    "if (nearest.kind === 'fruit') { quest.pick(nearest); return; }",
    "if (nearest.kind === 'casino') { api.openCasino(); return; }",
    "else if (n.kind === 'farmPlot') { farm.interact(n); }",
  ]) assert.ok(engineSource.includes(line), line);
  // 맛보기 결과 문구를 지운 자리: 게임 결과 메시지는 그대로 (빈 else 없이)
  assert.match(engineSource, /coins = r\.grantedCoins \?\? coins;\s*if \(r\.message\) toast\(r\.message\);/);
});

// 자동 이동은 지도 기능이라 메인 스토리 진행과 상관없이 처음부터 (2026-11-05 · 예전엔 2단계 첫 자동차 뒤)
test('auto move is open from the very start: no story lock in the engine or on the buttons', () => {
  assert.equal(typeof new MainStory({}).autoMoveUnlocked, 'undefined');
  assert.doesNotMatch(engineSource, /autoMoveUnlocked|autoMoveLocked|AUTO_MOVE_LOCK_MESSAGE/);
  for (const name of ['MapSearch', 'NpcNotebook', 'QuestLog']) {
    const src = readFileSync(new URL(`../src/components/${name}.jsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /autoMoveLockedProps|gates\.autoMove/, name);
  }
  // 자동 운전 · 친구 옆으로도 잠금 없이 자동
  assert.doesNotMatch(engineSource, /automatic = automatic && /);
  assert.match(engineSource, /name: `\$\{nickname\}님 옆` \}, true\)/);
});

// 1장 레미 찾기: 지도에서 강조된 레미 자리로 길 안내 · 자동 이동 둘 다 고를 수 있음 (다른 곳은 막음)
test('the first map tutorial offers auto move to Remi as well as route guidance', () => {
  const place = engineSource.slice(engineSource.indexOf('function startPlaceNavigation('), engineSource.indexOf('function startAutoWalk('));
  assert.match(place, /storyTutorial && \(!storyTutorial\.ready \|\| storyTutorial\.placeId !== id\)\) return \{ ok: false, reason: 'storyLocked' \}/);
  assert.match(place, /if \(storyTutorial\) ui\.set\(\{ storyMapTutorial: null \}\)/);
  assert.match(engineSource, /function startNavigation\(id\) \{ return startPlaceNavigation\(id, false\); \}/);
  assert.match(engineSource, /function startAutoWalk\(id\) \{ return startPlaceNavigation\(id, true\); \}/);
  const selected = mapSearchSource.slice(mapSearchSource.indexOf('map-search-selected">'), mapSearchSource.indexOf('{mapPick &&'));
  assert.doesNotMatch(selected, /!storyTutorial && <button/, '튜토리얼 중에도 자동 이동 단추를 보여 줌');
  assert.equal((selected.match(/story-map-guide-button/g) || []).length, 2, '길 안내 · 자동 이동 둘 다 강조');
  assert.match(mapSearchSource, /길 안내나 자동 이동을 시작하세요/);
  assert.match(engineSource, /「여기로 길 안내」나 「여기로 자동 이동」을 눌러 레미를 찾아가세요/);
});

test('every garage entry goes through openGarage with no lock', () => {
  // G 키 · 폰 · 매장 · 안내 카드 모두 openGarage 하나로 들어온다 (잠금 없이)
  const openGarage = engineSource.slice(engineSource.indexOf('function openGarage('));
  assert.ok(!openGarage.slice(0, 300).includes('garageLocked'));
  assert.equal((engineSource.match(/ui\.set\(\{ garage: (?!null)/g) || []).length, 1);
});
