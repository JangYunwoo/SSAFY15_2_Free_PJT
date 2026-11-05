import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MainStory, mainStory, stepDoneOf, farmingGuide, stepProgressView, doneRangeText, shouldOpenRemiConversation } from '../src/game/mainStory.js';
import { WALKING_CHALLENGE_ROUTE, insideWalkingCheckpoint } from '../src/game/walkingChallenge.js';
import { LICENSE_RENTAL_COLOR } from '../src/game/licenseTest.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const storyCardSource = readFileSync(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');

const snapshot = {
  enabled: true,
  enrolled: true,
  kimssafyTutorialEnabled: true,
  currentChapter: 6,
  currentStep: 'CLUE_JAMSIL',
  assistLevel: 0,
  phases: [1, 2, 3, 4, 5, 6].map((chapter) => ({ chapter, status: chapter < 6 ? 'COMPLETED' : 'ACTIVE' })),
  unlockedContent: ['MAP', 'RACING', 'PROPERTY', 'AI_CREATION', 'CLUE_HUNT'],
};

test('main story exposes six phases, unlocks, and the Rubber Duck step from server state (no clue combination)', async () => {
  const api = {
    progress: async () => snapshot,
  };
  const story = new MainStory(api);
  let changes = 0;
  story.subscribe(() => { changes += 1; });
  story.setOwner('player-1');
  const loaded = await story.refresh();

  assert.equal(loaded.phases.length, 6);
  assert.equal(story.unlocked('AI_CREATION'), true);
  assert.equal(story.unlocked('SECRET_STUDIO'), false);
  assert.equal(story.presentation().buttons.some((b) => b.action === 'main_story_combine_clues'), false);
  assert.equal(typeof story.combineClues, 'undefined');
  assert.equal(story.get().currentStep, 'CLUE_JAMSIL');
  assert.ok(changes >= 1);
});

// Value: protects=the new second stage opens the garage and requires front + side input; fails_when=the old livelihood-first flow returns; seam=MainStory presentation; no_claim=server validation
test('stage two creates the first car from front and side input in the garage', () => {
  const story = new MainStory({});
  story.snapshot = { ...snapshot, currentChapter: 2, currentStep: 'CREATE_STARTER_VEHICLE', completedSteps: [] };
  assert.deepEqual(story.presentation().buttons[0], { action: 'main_story_job_garage_draw', label: '차고에서 첫 차 만들기' });
  assert.equal(story.mission().objective, '면허 합격! 이제 내 첫 자동차를 만들어보자');
  assert.match(engineSource, /kind === 'garage_draw'\) \{ openGarage\('draw'\)/);
});

test('paid car wallet updates refresh the first-car mission without polling or crossing account owners', async () => {
  let refreshed = 0; const balances = [];
  const save = { member: true, authenticated: true, playerId: 'buyer', setCoins: (balance) => balances.push(balance) };
  const story = { snapshot: { currentStep: 'RECEIVE_FIRST_VEHICLE' }, refresh: async () => { refreshed++; throw new Error('offline'); } };
  // Run the actual engine callbacks, without constructing a WebGL world.
  const callbacks = ['coinsChanged', 'marketWallet'].map((name) => engineSource.match(new RegExp(`    ${name}\\([^]*?\\n    \\},`))[0]).join('\n');
  const engine = new Function('save', 'mainStory', `return {${callbacks}}`)(save, story);
  engine.coinsChanged(800); engine.marketWallet(700, 'buyer');
  assert.equal(refreshed, 2); assert.deepEqual(balances, [800, 700]);
  engine.marketWallet(600, 'other'); engine.coinsChanged(undefined);
  assert.equal(refreshed, 2); assert.deepEqual(balances, [800, 700]);
  save.authenticated = false; engine.coinsChanged(500); engine.marketWallet(400, 'buyer');
  assert.equal(refreshed, 2);
  save.authenticated = true; story.snapshot.currentStep = 'COMPLETE_FIRST_RACE';
  engine.coinsChanged(300); engine.marketWallet(200, 'buyer');
  assert.equal(refreshed, 2); assert.deepEqual(balances, [800, 700, 500, 300, 200]);
  // Refresh failure must not turn a successful purchase into an unhandled rejection.
  await new Promise((resolve) => setImmediate(resolve));
});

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

test('main story presents hints only after the configured failure thresholds', () => {
  mainStory.snapshot = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true,
    currentStep: 'COMPLETE_FIRST_RACE', assistLevel: 0 };
  assert.doesNotMatch(mainStory.presentation().speech, /힌트|보조 옵션/);
  mainStory.snapshot.assistLevel = 1;
  assert.match(mainStory.presentation().speech, /힌트/);
  mainStory.snapshot.assistLevel = 2;
  assert.match(mainStory.presentation().speech, /보조 옵션/);
});

test('disabled Kimssafy tutorial falls back to the legacy flow', () => {
  mainStory.snapshot = { enabled: true, enrolled: true, kimssafyTutorialEnabled: false,
    currentStep: 'ARRIVE_GWANGHWAMUN', assistLevel: 0 };
  assert.equal(mainStory.presentation(), null);
});

test('an existing account can explicitly opt in before Kimssafy starts the story', async () => {
  const calls = [];
  const story = new MainStory({
    optIn: async () => { calls.push('opt-in'); return { enabled: true, enrolled: true, currentStep: 'ARRIVE_GWANGHWAMUN' }; },
  });
  story.setOwner('existing-account');

  const snapshot = await story.optIn();
  assert.equal(snapshot.enrolled, true);
  assert.equal(snapshot.currentStep, 'ARRIVE_GWANGHWAMUN');
  assert.deepEqual(calls, ['opt-in']);
});

test('missing story state defaults to meeting Kimssafy before free exploration', () => {
  const story = new MainStory({});

  assert.match(story.mission().objective, /김싸피/);
  story.snapshot = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, assistLevel: 0 };
  assert.match(story.presentation().speech, /김싸피/);
});

// Value: protects=chapter one flows task to task without walking back to Kimssafy; fails_when=a RETURN_* round trip or "돌아가/돌아오" copy returns; why_new=S1 removed the round trips; seam=none; no_claim=server transitions (MainStorySixPhasePostgresTest)
test('phase one moves straight from task to task without returning to Kimssafy', async () => {
  const story = new MainStory({
    completeGwanghwamunTour: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'OPEN_MAP' }),
    mapOpened: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'TALK_TO_LOCAL' }),
    localNpcTalked: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'SUBWAY_RIDE' }),
    subwayRide: async () => ({ ...snapshot, currentChapter: 1, currentStep: 'DISCOVER_FIRST_PLACE' }),
  });
  story.snapshot = { ...snapshot, currentChapter: 1, currentStep: 'TOUR_GWANGHWAMUN' };
  assert.deepEqual(story.presentation().buttons, [{ action: 'main_story_accept', label: '좋아, 같이 걸어보자' }]);
  await story.completeTour();
  assert.equal(story.get().currentStep, 'OPEN_MAP');
  await story.mapOpened();
  assert.equal(story.get().currentStep, 'TALK_TO_LOCAL');
  await story.localNpcTalked();
  assert.equal(story.get().currentStep, 'SUBWAY_RIDE');
  await story.subwayRide('cityhall', 'hongdae');
  assert.equal(story.get().currentStep, 'DISCOVER_FIRST_PLACE');
  for (const currentStep of ['TOUR_GWANGHWAMUN', 'OPEN_MAP', 'TALK_TO_LOCAL', 'SUBWAY_RIDE', 'DISCOVER_FIRST_PLACE']) {
    story.snapshot = { ...snapshot, currentChapter: 1, currentStep };
    assert.doesNotMatch(`${story.presentation().speech} ${story.mission().objective}`, /김싸피에게 돌아|다시 말을 걸어/);
  }
});

test('each exploration departure uses a natural reply without a forced route', () => {
  const expected = {
    TOUR_GWANGHWAMUN: '좋아, 같이 걸어보자',
    OPEN_MAP: '지도를 열어볼게',
    TALK_TO_LOCAL: '레미에게 인사하고 올게',
    SUBWAY_RIDE: '시청역으로 갈게',
    DISCOVER_FIRST_PLACE: '직접 찾아보고 올게',
  };
  for (const [currentStep, label] of Object.entries(expected)) {
    mainStory.snapshot = { ...snapshot, currentChapter: 1, currentStep,
      phases: [{ chapter: 1, title: '서울 상경', status: 'ACTIVE' }] };
    const view = mainStory.presentation();
    assert.equal(view.buttons[0].action, 'main_story_accept');
    assert.equal(view.buttons[0].label, label);
    assert.equal(view.mission.eyebrow, '1단계 · 서울 상경');
    assert.equal(view.mission.reminder, '');
  }
  mainStory.snapshot = { ...snapshot, currentChapter: 1, currentStep: 'TALK_TO_LOCAL',
    phases: [{ chapter: 1, title: '서울 상경', status: 'ACTIVE' }] };
  assert.match(mainStory.presentation().mission.objective, /코인노래방의 레미와 대화.*지도에서 검색/s);
});

test('personal Kimssafy gives distinct actionable guidance for each first-day onboarding step', () => {
  const expected = {
    TOUR_GWANGHWAMUN: /경복궁을 시계방향으로 한 바퀴/,
    OPEN_MAP: /^이제 큰 지도를 열어 봐\. M 키를 누르거나 오른쪽 위 지도를 클릭하면 돼\.$/,
    WALK_TO_HONGDAE: /홍대로 걸어가자.*지하철은 나중에 보리에게 갈 때/,
    TALK_TO_LOCAL: /코인노래방 앞 레미.*E 키.*취미와 쉬는 방법.*\[대화 마치기\]/,
    SUBWAY_RIDE: /시청역에서 2호선.*홍대입구역/,
    DISCOVER_FIRST_PLACE: /레미가 추천한 홍대 골목/,
  };
  for (const [currentStep, guidance] of Object.entries(expected)) {
    mainStory.snapshot = { ...snapshot, currentChapter: 1, currentStep,
      phases: [{ chapter: 1, title: '서울 상경', status: 'ACTIVE' }] };
    assert.match(mainStory.presentation().speech, guidance);
  }
});

test('Remi greeting offers direct guidance and keeps the highlighted route on the map', () => {
  const story = new MainStory({});
  story.adopt({ ...snapshot, status: 'ACTIVE', currentChapter: 1, currentStep: 'TALK_TO_LOCAL' });
  assert.ok(story.presentation().buttons.some(({ action, label }) => action === 'main_story_job_remi' && label === '레미에게 길 안내'));
  assert.match(storyCardSource, /TALK_TO_LOCAL: '레미에게 길 안내'/);
  assert.match(storyCardSource, /currentStep === 'TALK_TO_LOCAL'\) return engine\?\.guideMainStoryJob\?\.\('remi'\)/);
  assert.match(engineSource, /kind === 'remi'\) \{\s*target = mapNpcDots\(\)\.find\(\(npc\) => npc\.code === 'karaoke'\) \|\| remiMapPlace\(\)/);
  assert.match(engineSource, /focusStoryRemiOnMap/);
  assert.match(engineSource, /storyMapTutorial:\s*\{ placeId: place\.id, ready \}/);
  assert.match(engineSource, /lookCode === 'karaoke'/);
  const map = readFileSync(new URL('../src/components/MapSearch.jsx', import.meta.url), 'utf8');
  assert.match(map, /story-map-guide-button/);
  // 자동 이동도 지도 기능이라 튜토리얼에서 함께 보여 줌 (2026-11-05 · storyGates.test.js)
  assert.doesNotMatch(map, /!storyTutorial && <button[\s\S]*?t\('mapAutoMoveSelected'\)/);
});

test('talking to either Remi interaction starts the story dialogue only during the active quest', () => {
  const active = { ...snapshot, status: 'ACTIVE', currentChapter: 1, currentStep: 'TALK_TO_LOCAL' };
  const entrance = { kind: 'minigame', game: 'karaoke' };
  assert.equal(shouldOpenRemiConversation(entrance, active), true);
  assert.equal(shouldOpenRemiConversation({ kind: 'minigame', resident: 'karaoke' }, active), true);
  assert.equal(shouldOpenRemiConversation({ llm: 'karaoke' }, active), true);
  assert.equal(shouldOpenRemiConversation({ kind: 'minigame', game: 'kpop' }, active), false);
  assert.equal(shouldOpenRemiConversation(entrance, { ...active, currentStep: 'DISCOVER_FIRST_PLACE' }), false);
  assert.equal(shouldOpenRemiConversation(entrance, { ...active, status: 'PAUSED' }), false);
  assert.equal(shouldOpenRemiConversation(entrance, { ...active, kimssafyTutorialEnabled: false }), false);
  assert.match(engineSource, /function openDialog\(it\) \{\s*if \(save\.member && save\.authenticated && shouldOpenRemiConversation\(it, mainStory\.snapshot\)\)/);
});

test('personal Kimssafy ignores shared speech and leave events and has no follow API', () => {
  assert.match(engineSource, /!personalStoryNpc\(m\.code\) && m\.say/);
  assert.match(engineSource, /if \(code && !personalGuide\) npcApi\.leave\(code\)/);
  assert.match(engineSource, /if \(personalStoryNpc\(code\)\) \{ npcDriving\.delete\(code\); npcPoseSent\.delete\(code\); continue; \}/);
  assert.match(engineSource, /dialog\.personalStory = rangiMember && \(!mainStory\.snapshot \|\| personalStoryNpc\('rangi'\)\)/);
  assert.match(engineSource, /!d\?\.talk \|\| d\.personalStory \|\| d\.thinking/);
  assert.match(engineSource, /if \(d\.personalStory\) return;/);
  assert.match(engineSource, /talk: !!dialog\.talk && !dialog\.personalStory/);
  assert.match(engineSource, /mic: !!dialog\.talk && !dialog\.personalStory/);
  assert.match(engineSource, /personalStoryGuide = it\.llm === 'rangi' && opened\.personalStory/);
  assert.match(engineSource, /dialog\.personalStorySession = dialog\.personalStory/);
  assert.match(engineSource, /personalGuide = !!dialog\?\.personalStorySession/);
  assert.match(engineSource, /!mainStory\.snapshot \|\| \(mainStory\.snapshot\.enabled/);
  // 김싸피 AI 대화는 필수 단계가 아니다: 어떤 단계도 AI 응답을 기다리지 않는다.
  assert.doesNotMatch(engineSource, /TALK_WITH_AI_NPC/);
  assert.doesNotMatch(engineSource, /setKimssafyFollow|mainStoryFollowing|mainStory\.kimssafyFollow/);
});

test('personal Kimssafy follows locally while the verified clockwise Gyeongbok lap advances the tour', () => {
  assert.match(engineSource, /mainStoryJourneyAt = now \+ 2500/);
  assert.match(engineSource, /keepFollowing\('__main_story_player__', \{ snap: guideSnap \}\)/);
  assert.match(engineSource, /GYEONGBOK_LAP_CHECKPOINTS/);
  assert.match(engineSource, /insideGyeongbokLapCheckpoint/);
  assert.match(engineSource, /mainStory\.gyeongbokLap\(checkpoint\.code\)/);
});

test('livelihood mission names the active job and its two-part progress after the first car', () => {
  mainStory.snapshot = { ...snapshot, currentChapter: 3, currentStep: 'TRY_MINIGAME',
    completedSteps: [{ stepCode: 'TRY_DELIVERY' }],
    phases: [{ chapter: 3, title: '먹고살기', status: 'ACTIVE' }] };
  const mission = mainStory.mission();
  assert.equal(mission.eyebrow, '3단계 · 먹고살기');
  assert.equal(mission.title, '먹고살기 2/2 미니게임');
  assert.deepEqual(mission.jobs.map(({ label, done, active }) => ({ label, done, active })), [
    { label: '배달', done: true, active: false },
    { label: '미니게임', done: false, active: true },
  ]);
});

test("livelihood minigame is Yuna's K-pop dance game, with 4x coins for playing with the body camera", () => {
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 3, currentStep: 'TRY_MINIGAME', completedSteps: [] };
  assert.match(mainStory.mission().objective, /유나의 댄스 \[k-팝 포즈 챌린지\]/);
  assert.match(mainStory.mission().objective, /카메라를 켜고 직접 따라추면 4배의 냥/);
  assert.match(mainStory.mission().objective, /키보드로 플레이 할 수도/);
  assert.match(mainStory.presentation().speech, /k-팝 포즈 챌린지/);
  // 미션 판: 유나의 K-팝만 (전에 해 봤어도 인정)
  assert.equal(mainStory.minigameMission('kpop'), true);
  assert.equal(mainStory.minigameMission('claw'), false);
  assert.equal(mainStory.minigameMission('bug'), false);
  assert.match(engineSource, /storyMinigameEntry\(world\.interactables\)/);
});

test('the first-car step opens the garage, then livelihood onboarding routes every job', () => {
  const expected = {
    CREATE_STARTER_VEHICLE: 'main_story_job_garage_draw',
    TRY_DELIVERY: 'main_story_job_delivery',
    MEET_YUNA: 'main_story_job_gangnam',
    TRY_MINIGAME: 'main_story_job_minigame',
    TRY_FISHING: 'main_story_job_fishing_spot',
    TRY_FARMING: 'main_story_job_farming',
    FARM_HARVEST: 'main_story_job_farm_harvest',
    SELL_AT_BOOTH: 'main_story_job_market_booth',
  };
  for (const [currentStep, action] of Object.entries(expected)) {
    mainStory.snapshot = { ...snapshot, currentChapter: currentStep === 'CREATE_STARTER_VEHICLE' ? 2 : 3, currentStep };
    const view = mainStory.presentation();
    assert.equal(view.buttons[0].action, action);
    assert.match(view.speech, /배달|유나|미니게임|낚시|농사|수확|농부의마켓|자동차|첫 차/);
  }
});

// Value: protects=4단계는 유지비 · 오리배 없이 집 꾸미기(아이템 하나 구매)로 끝난다; fails_when=체크리스트에 유지비 · 오리배가 남거나 집 꾸미기 안내 · 길 안내가 빠짐; seam=MainStory.mission
test('phase four ends with decorating the first home from the Nonhyeon furniture shop or home decor', () => {
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 4, currentStep: 'DECORATE_FIRST_HOME',
    completedSteps: ['CONSULT_REALTOR', 'BUY_FIRST_HOME', 'REPAY_STORY_LOAN'].map((stepCode) => ({ stepCode })),
    phases: [{ chapter: 4, title: '서울 정착', status: 'ACTIVE' }] };

  const mission = mainStory.mission();
  assert.equal(mission.title, '집 꾸미기');
  assert.match(mission.objective, /작은 아이템 하나라도 구매해서 집을 꾸며보자.*논현에 있는 가구점이나 홈데코/);
  assert.deepEqual(mission.checklist.map(({ label, done, active }) => ({ label, done, active })),
    [{ label: '몽실 사장과 집 상담', done: true, active: false }, { label: '첫 집 구매하기', done: true, active: false },
      { label: '집 대출 상환하기', done: true, active: false }, { label: '집 꾸미기', done: false, active: true }]);
  assert.deepEqual(mainStory.presentation().buttons[0],
    { action: 'main_story_job_furniture_shop', label: '가구점으로 길 안내' });
});

test('actual train arrival reports the idempotent subway story event', () => {
  assert.match(engineSource, /function reportSubwayArrival\(from, to\)[\s\S]*save\.authenticated[\s\S]*mainStory\.subwayRide\(from\.id, to\.id\)/);
  assert.match(engineSource, /r\.event === 'arrived'[\s\S]*reportSubwayArrival\(from, to\)/);
  // 1101 #6 #7: 보리 · 유나와 이야기해도 이동 단계 통과
  assert.match(engineSource, /currentStep === 'RIDE_TO_BORI'\) void mainStory\.boriMet\(\)/);
  assert.match(engineSource, /lookCode === 'kpop'[\s\S]{0,160}currentStep === 'MEET_YUNA'[\s\S]{0,300}mainStory\.yunaMet\(\)/);
  assert.match(engineSource, /kind === 'subway'[\s\S]*s\.id === 'cityhall'/);
  assert.match(engineSource, /kind === 'gangnam'\) \{\s*const yuna = storyMinigameEntry\(world\.interactables\)\?\.villager;\s*target = yuna \? \{ x: yuna\.x, z: yuna\.z \} : null/);
});

test('late refresh and mutation responses from a previous owner never leak story progress', async () => {
  let resolveRefresh;
  let resolveMutation;
  const story = new MainStory({
    progress: () => new Promise((resolve) => { resolveRefresh = resolve; }),
    mapOpened: () => new Promise((resolve) => { resolveMutation = resolve; }),
  });
  story.setOwner('first');
  const refresh = story.refresh();
  const mutation = story.mapOpened();

  story.setOwner('second');
  resolveMutation({ ...snapshot, currentChapter: 4, currentStep: 'BUY_FIRST_HOME' });
  resolveRefresh({ ...snapshot, currentChapter: 2, currentStep: 'TRY_FISHING' });
  await Promise.all([refresh, mutation]);

  assert.equal(story.get(), null);
});

test('an unknown server step keeps internal identifiers out of the player-facing mission', () => {
  mainStory.snapshot = { ...snapshot, currentChapter: 3, currentStep: 'NEW_INTERNAL_STEP' };
  const mission = mainStory.mission();
  assert.equal(mission.title, '새로운 임무 확인하기');
  assert.doesNotMatch(`${mission.title} ${mission.objective}`, /NEW_INTERNAL_STEP/);
});

test('a newer mutation wins over an older refresh for the same owner', async () => {
  let resolveRefresh;
  let resolveMutation;
  const story = new MainStory({
    progress: () => new Promise((resolve) => { resolveRefresh = resolve; }),
    mapOpened: () => new Promise((resolve) => { resolveMutation = resolve; }),
  });
  story.setOwner('player');
  const refresh = story.refresh();
  const mutation = story.mapOpened();
  resolveMutation({ ...snapshot, currentChapter: 1, currentStep: 'TALK_TO_LOCAL' });
  await mutation;
  resolveRefresh({ ...snapshot, currentChapter: 1, currentStep: 'OPEN_MAP' });
  await refresh;

  assert.equal(story.get().currentStep, 'TALK_TO_LOCAL');
});

test('completed story mission switches from repetition to unlocked-content guidance', () => {
  mainStory.snapshot = { ...snapshot, status: 'COMPLETED', currentChapter: 6, currentStep: 'COMPLETED' };
  const mission = mainStory.mission();
  assert.equal(mission.eyebrow, '메인 스토리 완료');
  assert.match(mission.reminder, /새로 열린 콘텐츠/);
  assert.deepEqual(mission.jobs, []);
});

// Value: protects=#19 the finished story never shows the final step as open; fails_when=checklist only trusts step records; why_new=review-mode completion left UNLOCK_SECRET_STUDIO unrecorded so "작업실 열기" looked like it did nothing; seam=MainStory.mission; no_claim=server step records
test('a completed story marks every final-chapter task done even without the unlock step record', () => {
  mainStory.snapshot = { ...snapshot, status: 'COMPLETED', currentChapter: 6, currentStep: 'COMPLETED',
    completedSteps: [] };
  const mission = mainStory.mission();
  assert.deepEqual(mission.checklist.map((item) => [item.code, item.done, item.active]),
    [['CLUE_JAMSIL', true, false], ['PLAY_HOMERUN_DERBY', true, false], ['RETURN_HOME', true, false]]);
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentStep: 'CLUE_JAMSIL', completedSteps: [] };
  assert.deepEqual(mainStory.mission().checklist.map((item) => [item.code, item.done, item.active]),
    [['CLUE_JAMSIL', false, true], ['PLAY_HOMERUN_DERBY', false, false], ['RETURN_HOME', false, false]]);
});

// Value: protects=#17 the story-completion card names the one-time bell reward instead of "no item reward"; fails_when=the chapter-six card falls back to the generic no-reward line; why_new=1101 #17; seam=pendingCompletion + PhaseCelebration; no_claim=server grant (MainStorySixPhasePostgresTest)
test('the final completion card shows the bell reward, or explains when it was not granted', async () => {
  const story = new MainStory({ progress: async () => ({ ...snapshot, status: 'COMPLETED', currentStep: 'COMPLETED',
    pendingCompletionChapters: [6], claimedRewards: [] }) });
  story.setOwner('review-mode-player');
  const celebration = (await story.refresh()).celebration;
  assert.deepEqual(celebration.rewards, []);
  assert.match(celebration.emptyReward, /메인 스토리 완료 보상 1,000냥/);
  assert.match(storyCardSource, /englishContent\(celebration\.emptyReward, \{ language, fallback: t\('storyNoItemReward'\) \}\) \|\| t\('storyNoItemReward'\)/);
});

test('a phase transition produces one explicit reward celebration and syncable wallet balance', async () => {
  const phaseOne = { ...snapshot, status: 'ACTIVE', currentChapter: 1, currentStep: 'DISCOVER_FIRST_PLACE', coinBalance: 0, pendingCompletionChapters: [] };
  const phaseTwo = { ...snapshot, status: 'ACTIVE', currentChapter: 2, currentStep: 'CREATE_STARTER_VEHICLE', coinBalance: 1_000,
    pendingCompletionChapters: [1], claimedRewards: [{ code: 'SEOUL_ARRIVAL_BONUS', type: 'COIN', amount: 1_000 }] };
  const story = new MainStory({
    progress: async () => phaseOne,
    meetKimssafy: async () => phaseTwo,
    acknowledgeCompletion: async () => ({ ...phaseTwo, pendingCompletionChapters: [] }),
  });
  story.setOwner('newcomer');

  assert.equal((await story.refresh()).celebration, null);
  const advanced = await story.meet();
  assert.equal(advanced.celebration.title, '1단계 · 서울 상경 완료!');
  assert.match(advanced.celebration.rewards.join(' '), /1,000냥/);
  assert.equal(advanced.celebration.nextDescription, '면허 발급 → 첫 자동차 만들기 → 일반전 완주.');
  assert.match(advanced.celebration.phone.join(' '), /정착 지원금/);
  assert.equal(advanced.coinBalance, 1_000);
  assert.equal(advanced.walletRefreshVersion, 1);

  await story.acknowledgeCompletion();
  assert.equal(story.get().celebration, null);
});

// Value: protects=the 1,000 arrival fund is collected at City Hall; fails_when=the phase-one card claims the money already arrived or drops the reward line; why_new=SEOUL_ARRIVAL_BONUS moved from the wallet to a City Hall mail; seam=none; no_claim=server claim (MainStorySixPhasePostgresTest)
test('phase one card tells the newcomer to collect the 1,000 arrival fund at City Hall before it is claimed', async () => {
  const story = new MainStory({ progress: async () => ({ ...snapshot, status: 'ACTIVE', currentChapter: 2, currentStep: 'RIDE_TO_BORI', coinBalance: 0,
    pendingCompletionChapters: [1], claimedRewards: [{ code: 'SEOUL_ARRIVAL_BONUS', type: 'COIN', amount: null }] }) });
  story.setOwner('newcomer');
  const loaded = await story.refresh();
  assert.ok(loaded.celebration.rewards.includes('🏛️ 서울 정착 지원금 1,000냥 · 서울시청 민원실에서 받기'));
  assert.match(loaded.celebration.phone.join(' '), /서울시청 민원실/);
});

test('a pending server acknowledgement restores a missed celebration after reload', async () => {
  const story = new MainStory({ progress: async () => ({ ...snapshot, currentChapter: 4, currentStep: 'BUY_FIRST_HOME',
    pendingCompletionChapters: [3], claimedRewards: [{ code: 'FIRST_USED_CAR', type: 'VEHICLE' }] }) });
  story.setOwner('returning-player');
  const loaded = await story.refresh();
  assert.equal(loaded.celebration.chapter, 3);
  assert.deepEqual(loaded.celebration.rewards, [], '없어진 3단계 중고차 보상을 다시 노출하지 않음');
});

test('act completion screens announce the newly unlocked tier with its one-time bell bonus', async () => {
  const claimed = [
    { code: 'FARM_STARTER_FUND', type: 'COIN', amount: 520 },
    { code: 'SEOUL_TREASURE_2', type: 'TREASURE' },
    { code: 'SEOUL_TREASURE_3', type: 'TREASURE' },
    { code: 'ACT1_C_EXPERIENCE', type: 'COIN', amount: 100 },
    { code: 'ACT2_B_EXPERIENCE', type: 'COIN', amount: 300 },
    { code: 'ACT3_A_CORE_LOOP', type: 'COIN', amount: 1_000 },
  ];
  const celebration = async (chapter) => {
    const story = new MainStory({ progress: async () => ({ ...snapshot, pendingCompletionChapters: [chapter], claimedRewards: claimed }) });
    story.setOwner(`act-${chapter}`);
    return (await story.refresh()).celebration.rewards;
  };
  assert.deepEqual(await celebration(2), [], '보물은 더 이상 완료 화면에 나오지 않음 (옛 계정의 보물 기록이 있어도)');
  assert.deepEqual(await celebration(3), ['🔓 C급 전체 해금 · +100냥']);
  assert.deepEqual(await celebration(4), ['🔓 B급 전체 해금 · +300냥']);
  assert.deepEqual(await celebration(6), ['🪙 메인 스토리 완료 보상 +1,000냥 · 🔓 A급 전체 해금']);
  // 지도 미니게임 별은 등급 잠금 동안 회색, 해금되면 노랗게 켜진다
  assert.match(engineSource, /mainStory\.tierLock\(it\.game\) \? '#9aa0a6' : '#ffd166'/);
});

test('disabled reward flags never produce a fake vehicle in the completion modal', async () => {
  const story = new MainStory({ progress: async () => ({ ...snapshot, currentChapter: 4, currentStep: 'BUY_FIRST_HOME',
    pendingCompletionChapters: [3], claimedRewards: [] }) });
  story.setOwner('flags-off-player');
  assert.deepEqual((await story.refresh()).celebration.rewards, []);
});

test('unacknowledged phase completions are presented and acknowledged oldest first', async () => {
  const state = { ...snapshot, currentChapter: 4, currentStep: 'BUY_FIRST_HOME', pendingCompletionChapters: [1, 2, 3], claimedRewards: [] };
  const acknowledgements = [];
  const story = new MainStory({
    progress: async () => state,
    acknowledgeCompletion: async (chapter) => {
      acknowledgements.push(chapter);
      return { ...state, pendingCompletionChapters: state.pendingCompletionChapters.filter((item) => !acknowledgements.includes(item)) };
    },
  });
  story.setOwner('many-completions');

  assert.equal((await story.refresh()).celebration.chapter, 1);
  assert.equal((await story.acknowledgeCompletion()).celebration.chapter, 2);
  assert.equal((await story.acknowledgeCompletion()).celebration.chapter, 3);
  assert.deepEqual(acknowledgements, [1, 2]);
});

test('every chapter exposes a concrete ordered checklist instead of a vague phase name', () => {
  const expected = {
    1: ['김싸피 만나기', '김싸피와 옛날 이야기', '경복궁 한 바퀴', '지도 열기', '걸어서 홍대', '레미와 대화'],
    2: ['면허 발급받기', '첫 자동차 만들기', '일반전 완주'],
    3: ['지하철 타고 보리에게 가기', '먹고살기 1/2 과일배달', '강남역 무대 유나 만나기', '먹고살기 2/2 미니게임', '첫 생활비 2000냥 모으기'],
    4: ['몽실 사장과 집 상담', '첫 집 구매하기', '집 대출 상환하기', '집 꾸미기'],
    5: ['주민 부탁 완료'],
    6: ['러버덕 구경', '잠실야구장 홈런 더비', '내 집으로 돌아가기'],
  };
  for (const [chapter, labels] of Object.entries(expected)) {
    mainStory.snapshot = { ...snapshot, currentChapter: Number(chapter), currentStep: 'ANY', completedSteps: [] };
    assert.deepEqual(mainStory.mission().checklist.map((item) => item.label), labels);
  }
});

test('walking challenge and optional casino clue have direct actions', () => {
  mainStory.snapshot = { ...snapshot, currentChapter: 3, currentStep: 'WALKING_CHALLENGE', completedSteps: [],
    sideMissions: [{ code: 'CASINO_NIGHT', title: '숨은 미션', objective: '카지노 찾기', status: 'AVAILABLE', rewardCoins: 250 }] };
  assert.deepEqual(mainStory.presentation().buttons, [{ action: 'main_story_walking', label: '두 발 레이스 길 안내' }]);
  assert.equal(mainStory.mission().sideMission.code, 'CASINO_NIGHT');
  assert.deepEqual(mainStory.mission().walking.map(({ label, done, active }) => ({ label, done, active })), [
    { label: '중랑장미공원', done: false, active: true },
    { label: '천호 · 광진', done: false, active: false },
    { label: '성수대교', done: false, active: false },
    { label: '용산', done: false, active: false },
    { label: '마포', done: false, active: false },
    { label: '월드컵경기장 · 은평', done: false, active: false },
    { label: '강북 녹지', done: false, active: false },
    { label: '자동차 매장 길음점', done: false, active: false },
  ]);
});

test('walking challenge checklist makes the next of the seven spots and the dealer obvious', () => {
  mainStory.snapshot = { ...snapshot, currentChapter: 3, currentStep: 'WALKING_CHALLENGE', completedSteps: [
    { stepCode: 'WALKING_ROSEPARK' }, { stepCode: 'WALKING_GWANGJIN' },
  ] };
  assert.deepEqual(mainStory.mission().walking.map(({ done, active }) => ({ done, active })), [
    { done: true, active: false }, { done: true, active: false }, { done: false, active: true },
    ...Array.from({ length: 5 }, () => ({ done: false, active: false })),
  ]);
});

test('walking checkpoints are circles: anywhere inside the radius counts, outside does not', () => {
  const [start] = WALKING_CHALLENGE_ROUTE;
  assert.equal(insideWalkingCheckpoint(start, start.x + start.r - 0.1, start.z), true);
  assert.equal(insideWalkingCheckpoint(start, start.x, start.z - start.r - 0.1), false);
  assert.deepEqual(WALKING_CHALLENGE_ROUTE.map((c) => c.code),
    ['WALKING_ROSEPARK', 'WALKING_GWANGJIN', 'WALKING_SEONGSU', 'WALKING_YONGSAN', 'WALKING_MAPO', 'WALKING_WORLDCUP', 'WALKING_NORTH_GREEN', 'COMPLETE_WALKING_CHALLENGE']);
});

test('chapter checklist marks only the first unfinished task active', () => {
  mainStory.snapshot = { ...snapshot, currentChapter: 4, currentStep: 'REPAY_STORY_LOAN',
    completedSteps: [{ stepCode: 'CONSULT_REALTOR' }, { stepCode: 'BUY_FIRST_HOME' }] };
  assert.deepEqual(mainStory.mission().checklist.map(({ done, active }) => ({ done, active })), [
    { done: true, active: false }, { done: true, active: false },
    { done: false, active: true }, { done: false, active: false },
  ]);
});

test('Kimssafy offers "나중에 진행할게" while active and a resume prompt while paused', async () => {
  const base = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, act: 1,
    currentChapter: 2, currentStep: 'TRY_FISHING', assistLevel: 0, phases: [] };
  const calls = [];
  const story = new MainStory({
    progress: async () => ({ ...base, status: 'ACTIVE' }),
    pause: async () => { calls.push('pause'); return { ...base, status: 'PAUSED' }; },
    resume: async () => { calls.push('resume'); return { ...base, status: 'ACTIVE' }; },
  });
  story.setOwner('player-1');
  await story.refresh();
  const active = story.presentation().buttons.map((b) => b.action);
  assert.deepEqual(active, ['main_story_job_fishing_spot', 'main_story_stay', 'main_story_pause']);

  await story.pause();
  assert.equal(story.paused(), true);
  const paused = story.presentation();
  assert.deepEqual(paused.buttons, [{ action: 'main_story_resume', label: '이어서 진행할게' }]);
  assert.match(paused.speech, /1차 메인/);
  assert.match(story.mission().reminder, /다시 말을 걸면/);

  await story.resume();
  assert.equal(story.get().currentStep, 'TRY_FISHING');
  assert.equal(story.paused(), false);
  assert.deepEqual(calls, ['pause', 'resume']);
});

test('paused story stops companion follow and skips story events in the engine', () => {
  assert.match(engineSource, /snapshot\.status === 'ACTIVE' && snapshot\.currentChapter <= 3/);
  assert.match(engineSource, /snapshot\.status === 'ACTIVE' && snapshot\.currentChapter === 1\) await mainStory\.meet\(\)/);
  assert.match(engineSource, /b\.action === 'main_story_pause'/);
  assert.match(engineSource, /b\.action === 'main_story_resume'/);
});

// Value: protects=1~3단계 김싸피 동행을 '그만 따라와도 돼'로 끄고 '다시 같이 가자'로 켬 (플레이어별 저장); fails_when=버튼이 없거나 끈 상태가 저장되지 않거나 4단계 이후에도 보임; why_new=동행 끄기 신규; seam=가짜 storage; no_claim=실제 김싸피 걷기
test('Kimssafy can be told to stop following in chapters 1-3 and to come along again', async () => {
  const items = new Map();
  const storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) };
  const base = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, status: 'ACTIVE', currentChapter: 2, currentStep: 'TRY_DELIVERY', assistLevel: 0, phases: [] };
  const story = new MainStory({ progress: async () => base }, storage);
  story.setOwner('player-1');
  await story.refresh();
  assert.equal(story.following(), true);
  assert.ok(story.presentation().buttons.some((b) => b.action === 'main_story_stay' && b.label === '그만 따라와도 돼'));

  story.setFollowing(false);
  assert.equal(story.following(), false);
  assert.ok(story.presentation().buttons.some((b) => b.action === 'main_story_follow' && b.label === '다시 같이 가자'));
  story.setOwner('player-2');
  assert.equal(story.following(), true);
  story.setOwner('player-1');
  assert.equal(story.following(), false);
  story.setFollowing(true);
  assert.equal(story.following(), true);

  story.snapshot = { ...base, currentChapter: 4, currentStep: 'BUY_FIRST_HOME' };
  assert.ok(!story.presentation().buttons.some((b) => b.action === 'main_story_stay' || b.action === 'main_story_follow'));
  assert.match(engineSource, /b\.action === 'main_story_stay'/);
  assert.match(engineSource, /rangi && !mainStory\.following\(\)/);
});

// Value: protects=낚시 단계가 '잡는 법 → 노량진 판매' 두 단계로 안내되고 2단계 인트로가 배달 때만 나옴; fails_when=물고기 유무와 관계없이 같은 대사·버튼이거나 인트로가 매번 반복; why_new=분기 안내 신규; seam=fishingApi.inventory 가짜; no_claim=실제 길 안내 경로
test('fishing step teaches casting first, then routes to Noryangjin once a fish is caught since the step began', async () => {
  const base = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, status: 'ACTIVE', currentChapter: 3, currentStep: 'TRY_FISHING', assistLevel: 0, phases: [],
    claimedRewards: [], completedSteps: [{ stepCode: 'TRY_MINIGAME', completedAt: '2026-10-28T01:00:00Z' }] };
  const story = new MainStory({ progress: async () => base });
  story.setOwner('player-1');
  await story.refresh();
  let view = story.presentation();
  assert.doesNotMatch(view.speech, /서울 상경은 끝났어/);
  assert.match(view.speech, /E 키.*Space/);
  assert.deepEqual(view.buttons[0], { action: 'main_story_job_fishing_spot', label: '가까운 낚시터로 길 안내' });

  assert.equal(await story.syncFishCatch(async () => ({ items: [{ caughtAt: '2026-10-27T23:00:00Z' }] })), false); // 단계 전 생선은 제외
  assert.equal(await story.syncFishCatch(async () => ({ items: [{ caughtAt: '2026-10-28T02:00:00Z' }] })), true);
  view = story.presentation();
  assert.match(view.speech, /잡았구나! 이제 노량진 수산시장 매입상에게 팔아 보자/);
  assert.match(view.speech, /수상택시를 타고 바다로 나가 봐\. 출항권 없이 배를 멈추기만 하면 배 위에서 낚을 수 있어/, '첫 물고기 뒤 배낚시 팁');
  assert.deepEqual(view.buttons[0], { action: 'main_story_job_fishing', label: '노량진으로 길 안내' });

  story.adopt({ ...base, currentStep: 'TRY_FARMING' });
  assert.equal(story.fishCaught, false);
  story.adopt({ ...base, currentStep: 'TRY_DELIVERY' });
  assert.match(engineSource, /mainStory\.noteFishCaught\(\)/);
  assert.match(engineSource, /kind === 'fishing_spot'/);
  assert.match(storyCardSource, /TRY_FISHING: mainStory\.fishCaught \? 'fishing' : 'fishing_spot'/);
  assert.match(storyCardSource, /mainStory\.fishCaught \? '노량진으로 길 안내'/);
});

// Value: protects=3단계 먹고살기에서 낚시 · 농사가 빠지고 첫 생활비로 바로 끝남; fails_when=낚시 · 농사 칸이 메인 체크리스트에 돌아옴
test('livelihood is delivery and minigame then first living money, without fishing or farming', () => {
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 3, currentStep: 'EARN_ACT1_INCOME', completedSteps: [] };
  const codes = mainStory.mission().checklist.map(({ code }) => code);
  for (const removed of ['TRY_FISHING', 'TRY_FARMING', 'FARM_HARVEST', 'SELL_AT_BOOTH']) assert.ok(!codes.includes(removed), removed);
  assert.deepEqual(mainStory.mission().jobs.map(({ code }) => code), ['TRY_DELIVERY', 'TRY_MINIGAME']);
  // 첫 생활비 2,000냥 · 카지노 수입은 인정 안 됨 안내
  assert.match(mainStory.presentation().speech, /2000냥을 벌어보자.*카지노에서 번 돈은 인정 안 되니까/);
  // 2단계는 두 발 레이스 없이 면허부터
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 2, currentStep: 'GET_DRIVING_LICENSE', completedSteps: [] };
  const firstCar = mainStory.mission().checklist;
  assert.equal(firstCar.find(({ active }) => active).code, 'GET_DRIVING_LICENSE');
  assert.ok(!firstCar.some(({ code }) => code === 'COMPLETE_WALKING_CHALLENGE'));
});

test('first-car completion sends the player to Bori for livelihood', () => {
  mainStory.adopt({ ...snapshot, status: 'ACTIVE', currentChapter: 3, currentStep: 'RIDE_TO_BORI', pendingCompletionChapters: [2], completedSteps: [] });
  const celebration = mainStory.get().celebration;
  assert.match(celebration.phone.join(' '), /청과상 보리가 일손 구한대/);
  assert.equal(celebration.next, '3단계 · 먹고살기');
});

// Value: protects=2026-11-04 treasures removed; fails_when=an old SEOUL_TREASURE claim still shows a treasure line or note; seam=MainStory celebration; no_claim=server claims
test('an old treasure claim no longer shows up in the celebration', async () => {
  const s = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, status: 'ACTIVE', currentChapter: 3, currentStep: 'TRY_DELIVERY', assistLevel: 0, phases: [] };
  const story = new MainStory({ progress: async () => ({ ...s, pendingCompletionChapters: [1], claimedRewards: [{ code: 'SEOUL_TREASURE_1' }] }) });
  story.setOwner('player-1');
  const loaded = await story.refresh();
  assert.deepEqual(loaded.celebration.rewards, []);
  assert.equal(loaded.celebration.treasure, undefined);
  story.adopt({ ...s, currentChapter: 1, currentStep: 'OPEN_MAP' });
  assert.match(story.presentation().speech, /M 키를 누르거나 오른쪽 위 지도를 클릭하면 돼/);
});

test('chapter three farming stops after planting and watering', () => {
  const farming = { ...snapshot, status: 'ACTIVE', currentChapter: 3, currentStep: 'TRY_FARMING', missionContent: ['FARMING', 'PROPERTY'] };
  const expected = {
    FUND: ['main_story_job_farm_fund', '시청으로 길 안내', /서울시청 민원실에서 생활 정착 지원금 520냥/],
    LAND: ['main_story_job_farm_land', '부동산으로 길 안내', /② 성북구 「동글서울 부동산」/],
    SEEDS: ['main_story_job_farm_seeds', '농장 상점으로 길 안내', /③ 수상택시로 농장섬/],
    PLANT: ['main_story_job_farm_plant', '농장 빌딩으로 길 안내', /④ .*심고 물을 주자/],
    HARVEST: ['main_story_job_farm_harvest', '농장 빌딩으로 길 안내', /오늘은 여기까지.*다 자라면 다음 장/],
  };
  for (const [farmingStep, [action, label, speech]] of Object.entries(expected)) {
    mainStory.snapshot = { ...farming, farmingStep };
    const view = mainStory.presentation();
    assert.deepEqual(view.buttons[0], { action, label });
    assert.match(view.speech, speech);
    assert.match(view.mission.objective, speech);
    const list = view.mission.farming;
    assert.deepEqual(list.map((item) => [item.number, item.label]), [[1, '서울시청에서 지원금 520냥 받기'], [2, '부동산에서 농장 땅 사기'], [3, '농장에서 씨앗 사기'], [4, '심고 물 주기']]);
    assert.ok(list.every((item) => !(item.done && item.active)), 'a finished farming step is never active');
    if (farmingStep === 'HARVEST') {
      assert.ok(list.every((item) => item.done && !item.active), 'after watering all four steps are done');
      continue;
    }
    const at = list.findIndex((item) => item.active);
    assert.equal(list[at].code, `FARM_${farmingStep}`);
    assert.ok(list.slice(0, at).every((item) => item.done) && list.slice(at + 1).every((item) => !item.done));
  }
  assert.equal(farmingGuide({ ...farming, farmingStep: undefined }), null);
  mainStory.snapshot = farming;
  assert.match(mainStory.presentation().speech, /성북 동글서울 부동산 너구리.*농장섬.*보리.*씨앗을 사서 심고 물/);
  assert.doesNotMatch(mainStory.line('TRY_FARMING'), /수확해서 팔기 순서/);
  assert.match(mainStory.line('FARM_HARVEST'), /다 자란 작물을 하나 수확/);
  assert.match(mainStory.line('SELL_AT_BOOTH'), /농부의마켓 채소 부스/);
  assert.equal(mainStory.missionAllows('PROPERTY'), true);
  assert.match(engineSource, /mainStory\.missionAllows\('PROPERTY'\)/);
  assert.match(engineSource, /kind === 'farm_fund'.*guideCityHallFund\(\)/);
  // 지원금은 메일함이 아니라 서울시청 민원실(E 키)에서 받음 · 하나면 바로 받고 여러 개면 종류별 슬롯 창
  assert.match(engineSource, /nearest\.kind === 'cityhallFund'.*openCityHallDesk\(\)/);
  assert.match(engineSource, /mailApi\.cityHall\(\)/);
  assert.match(engineSource, /items\.length === 1\) \{ await claimCityHallFund\(items\[0\]\.id\)/);
  assert.match(engineSource, /openShopPanel\('cityhall', \{ items \}\)/);
  assert.match(engineSource, /mailApi\.claimAtCityHall\(mailId\)/);
  assert.match(engineSource, /kind === 'market_booth'[\s\S]*it\.kind === 'marketBooth'/);
});

// Value: protects=AI-free required story (2번작업 2단계); fails_when=a removed AI/doodle step returns to the checklist or the copy asks for AI chat/3D; why_new=TALK_WITH_AI_NPC, AI_3D_TRANSFORM, USE_CREATION, FIRST_DOODLE were removed; seam=none; no_claim=server transitions (MainStorySixPhasePostgresTest)
test('required story runs on fixed Kimssafy lines without AI chat, AI 3D or the wall doodle', () => {
  const removed = ['FIRST_DOODLE', 'TALK_WITH_AI_NPC', 'AI_3D_TRANSFORM', 'USE_CREATION'];
  for (const [chapter, currentStep] of [[1, 'TALK_TO_LOCAL'], [4, 'TRY_TEAM_SPORT'], [5, 'FULFILL_NPC_COMMISSION']]) {
    mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: chapter, currentStep, completedSteps: [] };
    const mission = mainStory.mission();
    const view = mainStory.presentation();
    assert.ok(view.speech, currentStep);
    assert.doesNotMatch(`${view.speech} ${mission.objective}`, /입력칸|직접 질문|AI 3D|낙서/);
    for (const code of removed) assert.ok(!mission.checklist.some((task) => task.code === code), `${currentStep} lists ${code}`);
  }
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 5, currentStep: 'FULFILL_NPC_COMMISSION', completedSteps: [] };
  assert.match(mainStory.presentation().speech, /주민에게 말을 걸고 \[🙋 부탁 있어\?\]를 눌러 부탁을 하나 받아 완료해 보자/);
});

test('2막 성장: 첫 차 저축 · 유지비 진행률을 서버 숫자 그대로 보여 준다 (2번작업 5단계)', () => {
  const saving = { ...snapshot, currentChapter: 3, currentStep: 'SAVE_FOR_FIRST_CAR', completedSteps: [{ stepCode: 'COMPLETE_FIRST_RACE' }],
    stepProgress: { step: 'SAVE_FOR_FIRST_CAR', current: 1200, target: 2000, sources: null, sourcesTarget: null, bill: null, settled: false } };
  assert.deepEqual(stepProgressView(saving), { label: '첫 레이스 뒤 순수입', current: '1,200', target: '2,000', ratio: 0.6, note: null });
  mainStory.snapshot = saving;
  assert.equal(mainStory.mission().title, '첫 차값 2,000냥 직접 벌기');
  const upkeep = { ...snapshot, currentChapter: 4, currentStep: 'SETTLE_UPKEEP',
    stepProgress: { step: 'SETTLE_UPKEEP', current: 500, target: 440, sources: null, sourcesTarget: null, bill: 140, settled: false } };
  assert.equal(stepProgressView(upkeep).ratio, 1);
  assert.equal(stepProgressView(upkeep).note, '이번 주 유지비 140냥');
  // 먼저 냈으면 남길 잔액만 모으면 완료 (1102: 예전엔 "다음 주에 다시 내도 돼요"로 막혔다)
  const paidFirst = { ...upkeep, stepProgress: { ...upkeep.stepProgress, current: 120, target: 300, settled: true } };
  assert.deepEqual(stepProgressView(paidFirst), { label: '지갑 / 남길 잔액', current: '120', target: '300', ratio: 0.4,
    note: '이번 주 유지비는 냈어요. 지갑에 300냥 이상 모이면 완료돼요.' });
  // 다른 단계의 진행률 · 진행률 없는 단계는 그리지 않는다
  assert.equal(stepProgressView({ ...upkeep, currentStep: 'BUILD_NPC_AFFECTION' }), null);
  assert.equal(stepProgressView({ ...snapshot, currentStep: 'TRY_DELIVERY' }), null);
});

test('경복궁 한 바퀴: 서버가 시계방향 순서로 인정한 체크포인트만큼 HUD 진행이 찬다 (QA story1.gyeongbok)', () => {
  const lap = (completedSteps) => stepProgressView({ ...snapshot, currentChapter: 1, currentStep: 'TOUR_GWANGHWAMUN', completedSteps, stepProgress: null });
  assert.deepEqual(lap([]), { label: '경복궁 한 바퀴', current: '0', target: '6', unit: '곳', ratio: 0, note: '다음: 광화문 왼쪽 (시계방향)' });
  const two = lap([{ stepCode: 'REUNION_TALK' }, { stepCode: 'GYEONGBOK_LAP_GATE_WEST' }, { stepCode: 'GYEONGBOK_LAP_WEST_WALL' }]);
  assert.equal(two.current, '2');
  assert.equal(two.ratio, 2 / 6);
  assert.equal(two.note, '다음: 경복궁 북서쪽 모서리 (시계방향)');
  // 반대로 돌면 서버가 다음 칸이 아닌 체크포인트를 인정하지 않아 completedSteps 에 없다 → 그대로
  assert.equal(lap([{ stepCode: 'GYEONGBOK_LAP_GATE_WEST' }]).current, '1');
});

test('새 단계를 건너 온 예전 계정도 체크리스트가 되돌아가지 않는다', () => {
  // 예전 순서로 면허를 먼저 딴 계정도 마지막 일반전만 지금 할 일로 남는다.
  mainStory.snapshot = { ...snapshot, currentChapter: 2, currentStep: 'COMPLETE_FIRST_RACE',
    completedSteps: ['COMPLETE_WALKING_CHALLENGE', 'GET_DRIVING_LICENSE'].map((stepCode) => ({ stepCode })) };
  const checklist = mainStory.mission().checklist;
  assert.ok(checklist.slice(0, -1).every(({ done, active }) => done && !active));
  assert.deepEqual(checklist.at(-1), { number: 3, code: 'COMPLETE_FIRST_RACE', label: '일반전 완주', done: false, active: true });
});

// Value: protects=QA bug B: the finished walking race never shows as the active step; fails_when=a step before the current one without a completion record is marked not-done/active again; why_new=accounts moved past the race without a COMPLETE_WALKING_CHALLENGE record showed "1 두 발 레이스" highlighted while buying the first car; seam=MainStory.mission; no_claim=server step records
test('a licensing account without old livelihood records sees earlier work done and only the license active', () => {
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 2, currentStep: 'GET_DRIVING_LICENSE', completedSteps: [] };
  const mission = mainStory.mission();
  const license = mission.checklist.find(({ code }) => code === 'GET_DRIVING_LICENSE');
  assert.deepEqual(license, { number: 1, code: 'GET_DRIVING_LICENSE', label: '면허 발급받기', done: false, active: true });
  assert.deepEqual(mission.walking, [], 'the walking route is gone once the race is over');
});

// Value: protects=only one active step, never a finished one; fails_when=done && active co-occur or two steps are active; why_new=QA bug B; seam=MainStory.mission; no_claim=rendered pixels
test('main checklist never marks a finished step active and has at most one active step', () => {
  const cases = [
    [3, 'EARN_ACT1_INCOME', ['RIDE_TO_BORI', 'TRY_DELIVERY', 'MEET_YUNA', 'TRY_MINIGAME']],
    [3, 'TRY_MINIGAME', ['TRY_DELIVERY']],
    [2, 'GET_DRIVING_LICENSE', []],
    [2, 'COMPLETE_ITEM_RACE', ['COMPLETE_FIRST_RACE']],
    [4, 'SETTLE_UPKEEP', ['CONSULT_REALTOR', 'BUY_FIRST_HOME', 'REPAY_STORY_LOAN']],
  ];
  for (const [currentChapter, currentStep, codes] of cases) {
    mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter, currentStep, completedSteps: codes.map((stepCode) => ({ stepCode })) };
    const list = mainStory.mission().checklist;
    assert.ok(list.every((item) => !(item.done && item.active)), `${currentStep}: no finished step is active`);
    const active = list.filter((item) => item.active);
    assert.equal(active.length, 1, `${currentStep}: exactly one active step`);
    assert.ok(list.slice(0, list.indexOf(active[0])).every((item) => item.done), `${currentStep}: every step before the active one is done`);
  }
});

// Value: protects=the finished-steps chip says which steps finished; fails_when="N개 완료" returns or ranges are wrong; why_new=QA bug A showed two ambiguous "✓ N개 완료" chips; seam=doneRangeText; no_claim=rendered pixels
test('finished steps collapse into a numbered range, not a count', () => {
  const items = (done) => [1, 2, 3, 4, 5, 6].map((number) => ({ number, done: done.includes(number) }));
  assert.equal(doneRangeText(items([1, 2, 3, 4, 5])), '1~5');
  assert.equal(doneRangeText(items([1, 2, 4])), '1~2, 4');
  assert.equal(doneRangeText(items([3])), '3');
  assert.equal(doneRangeText(items([])), '');
  mainStory.snapshot = { ...snapshot, status: 'ACTIVE', currentChapter: 3, currentStep: 'EARN_ACT1_INCOME',
    completedSteps: ['RIDE_TO_BORI', 'TRY_DELIVERY', 'MEET_YUNA', 'TRY_MINIGAME'].map((stepCode) => ({ stepCode })) };
  assert.equal(doneRangeText(mainStory.mission().checklist), '1~4');
});

test('opening the big map finishes OPEN_MAP by itself without locking the map on a Remi route', () => {
  const branch = engineSource.match(/currentStep === 'OPEN_MAP'\) \{([\s\S]*?)\} else if/)[1];
  assert.match(branch, /mainStory\.mapOpened\(\)/);
  assert.doesNotMatch(branch, /focusStoryRemiOnMap|storyMapTutorial: \{/);
  assert.doesNotMatch(readFileSync(new URL('../src/game/mainStory.js', import.meta.url), 'utf8'), /레미 위치를 찍어/);
});

// Value: protects=6단계 하위 단계(6-1 → 6-2 → 6-3)마다 '미션 완료!' 카드가 뜨고 마지막은 완료 축하 창이 맡음; fails_when=새 단계에 STEP_META 가 없어 조용히 넘어가거나 마지막 단계가 카드와 축하 창을 둘 다 띄움; seam=stepDoneOf
test('chapter six shows a done card for each sub-step and leaves the finale to the celebration', () => {
  const at = (step, done) => ({ status: 'ACTIVE', currentChapter: 6, currentStep: step, completedSteps: done.map((stepCode) => ({ stepCode })), pendingCompletionChapters: [] });
  assert.deepEqual(stepDoneOf(at('CLUE_JAMSIL', []), at('PLAY_HOMERUN_DERBY', ['CLUE_JAMSIL'])), { title: '러버덕 구경', next: '잠실야구장 홈런 더비' });
  assert.deepEqual(stepDoneOf(at('PLAY_HOMERUN_DERBY', ['CLUE_JAMSIL']), at('RETURN_HOME', ['CLUE_JAMSIL', 'PLAY_HOMERUN_DERBY'])), { title: '잠실야구장 홈런 더비', next: '내 집으로 돌아가기' });
  const finished = { ...at('COMPLETED', ['CLUE_JAMSIL', 'PLAY_HOMERUN_DERBY', 'RETURN_HOME']), status: 'COMPLETED', pendingCompletionChapters: [6] };
  assert.equal(stepDoneOf(at('RETURN_HOME', ['CLUE_JAMSIL', 'PLAY_HOMERUN_DERBY']), finished), null, '마지막은 메인 스토리 완료 창');
});
