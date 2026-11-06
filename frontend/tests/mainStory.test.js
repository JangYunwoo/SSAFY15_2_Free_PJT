import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MainStory, stepTitle } from '../src/game/mainStory.js';
import { LICENSE_RENTAL_COLOR } from '../src/game/licenseTest.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const snapshot = { enabled: true, enrolled: true, status: 'ACTIVE', currentChapter: 2, currentStep: 'GET_DRIVING_LICENSE' };

test('the license test lends a yellow practice car and returns it afterwards', () => {
  assert.equal(LICENSE_RENTAL_COLOR, '#ffd21f');
  assert.match(engineSource, /color: LICENSE_RENTAL_COLOR/);
  assert.match(engineSource, /announce: \(on\) => net\.rentalChanged\(on\)/, 'other players see the yellow car too');
  // 1103: 늦게 끝난 내 차 끼우기 · 기본 차가 노란 연습차를 덮어쓰지 않게 (licenseRental.test.js)
  assert.match(engineSource, /finally \{ licenseRentalCar\.keep\(\); \}/);
  assert.match(engineSource, /function useLocalChassis\(\) \{\s*if \(licenseRentalCar\.keep\(\)\) return true;/);
  assert.match(engineSource, /useLicenseRentalCar\(\);\s*\n\s*if \(car\.driving\)/);
  assert.match(engineSource, /returnCar\(\) \{ returnLicenseRentalCar\(\); \}/);
});

// Value: protects=a previous account's late answer never shows on the next account (검토 줄 · 엔딩 다시 보기가 읽음); fails_when=setOwner stops dropping in-flight responses; why_new=store kept after the story UI was removed; seam=fake api; no_claim=server
test('late refresh and mutation responses from a previous owner never leak story progress', async () => {
  let resolveRefresh;
  let resolveMutation;
  const story = new MainStory({
    progress: () => new Promise((resolve) => { resolveRefresh = resolve; }),
    license: () => new Promise((resolve) => { resolveMutation = resolve; }),
  });
  story.setOwner('first');
  const refresh = story.refresh();
  const mutation = story.license('attempt-1');

  story.setOwner('second');
  resolveMutation({ ...snapshot, currentChapter: 4, currentStep: 'BUY_FIRST_HOME' });
  resolveRefresh({ ...snapshot, currentChapter: 2, currentStep: 'TRY_FISHING' });
  await Promise.all([refresh, mutation]);

  assert.equal(story.get(), null);
});

test('a newer mutation wins over an older refresh for the same owner', async () => {
  let resolveRefresh;
  let resolveMutation;
  const sent = [];
  const story = new MainStory({
    progress: () => new Promise((resolve) => { resolveRefresh = resolve; }),
    license: (attemptId) => { sent.push(attemptId); return new Promise((resolve) => { resolveMutation = resolve; }); },
  });
  story.setOwner('player');
  const refresh = story.refresh();
  const mutation = story.license('attempt-7');
  resolveMutation({ ...snapshot, currentStep: 'CREATE_STARTER_VEHICLE' });
  await mutation;
  resolveRefresh({ ...snapshot, currentStep: 'GET_DRIVING_LICENSE' });
  await refresh;

  assert.deepEqual(sent, ['attempt-7']);
  assert.equal(story.get().currentStep, 'CREATE_STARTER_VEHICLE');
});

// Value: protects=스토리 검토 줄 라벨이 단계 제목을 보이고 모르는 코드는 그대로; fails_when=제목 표가 사라져 코드가 보임; why_new=story UI 삭제 뒤에도 검토 줄은 남김; seam=pure function; no_claim=검토 서버
test('review labels keep readable step titles', () => {
  assert.equal(stepTitle('GET_DRIVING_LICENSE'), '면허 발급받기');
  assert.equal(stepTitle('NEW_INTERNAL_STEP'), 'NEW_INTERNAL_STEP');
  assert.equal(stepTitle(null), '');
});

// Value: protects=옛 메인 스토리는 화면에서 지워져 김싸피가 따라오거나 스토리 버튼 · 지도 잠금을 걸지 않는다; fails_when=스토리 단계 코드가 엔진에 되살아남; why_new=메인 스토리 삭제 (S15P31B206-449 뒤); seam=source contract; no_claim=서버 진행
test('the engine no longer drives old main-story steps', () => {
  assert.doesNotMatch(engineSource, /MAIN_STORY_RETIRED|personalStory|['`]main_story_|storyMapTutorial|passport|reunion|remiConversation|realtorConsultation/);
  assert.doesNotMatch(engineSource, /mainStory\.(refresh|presentation|mission|subwayRide|minigameMission|gyeongbokLap|walkingChallenge|rubberDuckViewed)/);
  assert.match(engineSource, /createLicenseTestRun\(\{ world, car, mainStory,/, 'license test still reports through the store');
});
