import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { REUNION_SCRIPT, REUNION_KEYS, MEMORY_CHOICES, MEMORY_NONE, MEMORY_KEYS, NICK_MAX, MEMORY_MAX } from '../src/game/storyReunion.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['business', 'postStory', 'finale', 'realtorTalk', 'remiTalk', 'reunion', 'reviewBar', 'cityHall', 'coach', 'tutorialCard', 'onboarding',
  'overlay', 'miniHud', 'music', 'elevator', 'subway', 'photo', 'serverStatus', 'credits'];
const SCREENS = [
  'BusinessPanel.jsx', 'PostStoryMission.jsx', 'FinalePanel.jsx', 'FinaleEnding.jsx', 'FinaleReel.jsx', 'StoryRealtorConsultation.jsx', 'StoryRemiConversation.jsx',
  'StoryReunion.jsx', 'StoryReviewBar.jsx', 'CityHallDesk.jsx', 'CoachMarks.jsx', 'TutorialCard.jsx', 'OnboardingCard.jsx', 'Overlays.jsx', 'MiniHud.jsx',
  'MusicToggle.jsx', 'ElevatorPanel.jsx', 'SubwayPanel.jsx', 'PhotoMode.jsx', 'ServerStatus.jsx', 'Credits.jsx', 'Portrait.jsx',
];
// 화면 글자를 만드는 작은 도움 파일 (피날레 · 화면 안내에서만 씀)
const HELPERS = ['../src/game/finaleEnding.js', '../src/game/finaleReel.js', '../src/game/coachMarksScript.js'];
const codeLines = (source) => source.split(/\r?\n/).map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '')).filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=7막 이후 · 피날레 · 스토리 장면 · 작은 화면 번역 키가 ko/en 짝을 이루고 영어에 한글이 새지 않음; fails_when=키를 한쪽에만 넣거나 영어 값에 한국어를 남김; why_new=9단계 영문화; seam=locales; no_claim=번역 품질
test('post-story, finale, story scene and small screen translation keys stay paired and contain no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 350, `expected broad story/misc coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=화면 코드에 한국어 고정 문구가 다시 들어오지 않음 (주석은 괜찮음); fails_when=새 한국어 문구를 t() 없이 넣음; why_new=9단계 영문화; seam=컴포넌트 소스; no_claim=서버가 주는 내용
test('post-story, finale, story scene and small screens route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    if (name !== 'Portrait.jsx') assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  for (const path of HELPERS) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${path} still has Korean outside comments`);
  }
});

// Value: protects=김싸피 재회 대사의 한국어 번역 값이 대본(main-story-v2-script 1-2)과 글자 하나까지 같음; fails_when=대본이나 ko 값 한쪽만 바뀜; why_new=재회 창이 번역 키로 대사를 보여 줌; seam=locales + 대본 상수; no_claim=영어 번역 품질
test('Korean reunion keys match the fixed reunion script word for word', () => {
  const names = { name: '{name}', nick: '{nick}' };
  const fill = (text) => text.replaceAll('{name}', names.name).replaceAll('{nick}', names.nick);
  REUNION_KEYS.opening.forEach((key, i) => assert.equal(ko[key], REUNION_SCRIPT.opening[i]));
  for (const [field, key] of Object.entries(REUNION_KEYS)) {
    if (field === 'opening') continue;
    const value = ko[key].replace('{max}', field === 'nickChoice' ? NICK_MAX : MEMORY_MAX);
    assert.equal(fill(value), REUNION_SCRIPT[field], field);
  }
  for (const [code, label, reaction] of [...MEMORY_CHOICES, MEMORY_NONE]) {
    assert.equal(ko[MEMORY_KEYS[code][0]], label, code);
    assert.equal(ko[MEMORY_KEYS[code][1]], reaction, code);
  }
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

const finale = (extra = {}) => ({
  enabled: true, completed: false,
  qualification: {
    act: 'ACT5', eligibleAct: true, qualified: false,
    conditions: [
      { code: 'PREMIUM_APARTMENT', title: '프리미엄 아파트', met: true, current: 1, target: 1, unit: '채', blocker: null },
      { code: 'RACING_MASTERY', title: '레이싱 숙련', met: false, current: 31, target: 50, unit: 'Lv', blocker: '레이스를 정상 완주해 레이싱 숙련을 Lv 50까지 올려 주세요.' },
      { code: 'GAME_MASTERY', title: '모든 게임 숙련', met: false, current: 1, target: 2, unit: '개', blocker: '게임마다 숙련을 Lv 50까지 올려 주세요. 다음: 63빌딩 무한의 계단 (1/2)' },
      { code: 'BATTLE_ROYALE', title: '배틀로얄 정상 경기 · 상위권', met: false, current: 1, target: 3, unit: '판', blocker: '배틀로얄을 잠수 없이 3판 끝까지 해 주세요.' },
    ],
    masteries: [
      { gameId: 'fruit', title: '과일 받기', level: 50, xp: 6860, targetXp: 6860, met: true },
      { gameId: 'stairs', title: '63빌딩 무한의 계단', level: 12, xp: 500, targetXp: 6860, met: false },
    ],
  },
  ...extra,
});

const business = () => ({
  available: true, enabled: true, v2: true, coinBalance: 3000,
  sectors: [
    { code: 'FISHERY', label: '수산 유통', description: '직접 잡은 물고기를 계약 수량만큼 판다', registrationFee: 3000, weeklyOperatingCost: 800, contractTarget: 12 },
    { code: 'MOTORSPORT', label: '모터스포츠', description: '카트 · 레이스를 계약 횟수만큼 정상 완주한다', registrationFee: 5000, weeklyOperatingCost: 1200, contractTarget: 8 },
  ],
  business: { id: 'b1', sector: 'FISHERY' },
  preview: { salesCount: 0, contractTarget: 12, contractMet: false, inventory: 3, settledThisWeek: false,
    statement: { revenue: 0, bonus: 0, operatingCost: 800, penalty: 500, tax: 0, netProfit: -1300, coinDelta: -1300, stockSold: 2, stockValue: 80, markup: 20, salesCap: 8 } },
  history: [{ id: 's1', weekStart: '2026-11-02', salesCount: 2, contractTarget: 12, netProfit: -1100 }],
  summary: { sector: 'FISHERY', settlements: 1, profitable: 0, storyGoalMet: false },
  operations: {
    site: { stall: false, label: '노점', salesBps: 5000 },
    equipment: { level: 1, maxLevel: 3, nextPrice: 4000, profitCap: 1500 },
    reputation: 30,
    missions: [
      { code: 'DELIVER', label: '직접 잡은 생선 6마리 납품', progress: 2, target: 6, done: false },
      { code: 'CUSTOMER', label: '가게 손님 주문 맞추기 1회', progress: 0, target: 1, done: false, attemptsLeft: 3 },
    ],
    customerOrder: { hint: '잔칫상에 올릴 붉은 생선을 찾아요.', options: ['참돔', '멸치', '고등어'] },
    stock: [{ itemCode: 'FISH:MACKEREL', quantity: 3, unitValue: 40 }],
    deliverable: { fish: [{ id: 'f1', name: '고등어', unitValue: 40 }], crops: [{ itemCode: 'CROP_TOMATO', name: '토마토', quantity: 5, deliverable: 3 }] },
    flyer: { price: 300, reputation: 5, left: 2 },
  },
});

const snapshot = {
  nickname: 'Juni', arrivedAt: '2026-10-01T03:00:00Z', activeDays: 21, totalEarned: 48000, deliveries: 1, fishSold: 30, cropsSold: 8,
  firstCar: '모닝', vehicles: 2, homes: 1, premiumApartment: true, racingLevel: 50, racesFinished: 140, bestRaceRank: 1, bestLapSeconds: 41.237,
  f1Driven: true, battleMatches: 7, bestBattlePlacement: 2, duckboatMatches: 1, coopMatches: 2, casinoTried: true,
  businessName: '수산 유통', businessSettlements: 3, businessNetProfit: 6200, passportDone: 17, passportTotal: 17, netWorth: 52000,
};

// Value: protects=영어로 고르면 사업 · 7막 미션 · 최종 조건 · 피날레 · 재회 · 레미 · 몽실 상담 · 시청 창구 · 크레딧 고정 문구와 서버 한국어가 영어로 나오고, 한국어는 예전 그대로; fails_when=고정 문구나 서버 업종 · 조건 · 손님 주문이 한국어로 남거나 한국어 문구가 바뀜; why_new=9단계 영문화; seam=SSR render (useUi 없는 화면) + 순수 함수; no_claim=클릭 흐름 · useUi 를 쓰는 화면(소스 검사로 지킴)
test('post-story, finale and story scene screens render English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, biz, post, panel, ending, reel, recapMod, endingMod, reunion, remi, realtor, cityHall, credits, funds, bgm] = await Promise.all([
      '/src/i18n.js', '/src/components/BusinessPanel.jsx', '/src/components/PostStoryMission.jsx', '/src/components/FinalePanel.jsx', '/src/components/FinaleEnding.jsx',
      '/src/components/FinaleReel.jsx', '/src/game/finaleReel.js', '/src/game/finaleEnding.js', '/src/components/StoryReunion.jsx', '/src/components/StoryRemiConversation.jsx',
      '/src/components/StoryRealtorConsultation.jsx', '/src/components/CityHallDesk.jsx', '/src/components/Credits.jsx', '/src/data/cityHallFunds.js', '/src/game/bgmTracks.js',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const h = React.createElement;
    const engine = { claimCityHallFund() {}, closeShop() {} };
    const funds2 = [{ id: 'm1', code: 'SEOUL_ARRIVAL_BONUS', title: '서울 정착 지원금', coins: 1000 }, { id: 'm2', code: 'FARM_STARTER_FUND', title: '생활 정착 지원금', coins: 500 }];
    const screens = () => {
      const data = finale();
      const view = post.postStoryView(data);
      return {
        business: renderToStaticMarkup(h(biz.BusinessPanelView, { data: business() })),
        locked: renderToStaticMarkup(h(biz.BusinessPanelView, { data: { available: false } })),
        fresh: renderToStaticMarkup(h(biz.BusinessPanelView, { data: { ...business(), business: null, preview: null, history: [] } })),
        post: renderToStaticMarkup(h(post.PostStoryMission, { view, data })),
        detail: renderToStaticMarkup(h(post.PostStoryMission, { view, data, selected: 'GAME_MASTERY' })),
        passport: renderToStaticMarkup(h(post.PostStoryMission, { view: post.postStoryView(finale({ qualification: { ...finale().qualification, act: 'ACT3', conditions: [{ code: 'PASSPORT', title: '콘텐츠 스탬프', met: false, current: 3, target: 17, unit: '칸', blocker: '콘텐츠 스탬프의 빈 칸을 채워 주세요.' }] } })), data })),
        panel: renderToStaticMarkup(h(panel.FinalePanelView, { data })),
        ready: renderToStaticMarkup(h(panel.FinalePanelView, { data: finale({ qualification: { ...data.qualification, qualified: true } }) })),
        done: renderToStaticMarkup(h(panel.FinalePanelView, { data: { completed: true } })),
        summary: renderToStaticMarkup(h(ending.FinaleSummary, { snapshot, mode: 'ending', reason: i18n.t('finaleFallback'), onClose() {} })),
        story: renderToStaticMarkup(h(ending.FinaleSummary, { snapshot: { chaptersCleared: 6, fishCaught: 4 }, mode: 'story', onClose() {}, onReplay() {} })),
        reelView: renderToStaticMarkup(h(ending.FinaleReelView, { recap: recapMod.buildFinaleRecap({ chaptersCleared: 6, placesVisited: 1, homes: 1 }, { nickname: 'Sprout' }), onSkip() {} })),
        reel: renderToStaticMarkup(h(reel.default, { recap: recapMod.buildFinaleRecap(snapshot), reducedMotion: true })),
        scenes: endingMod.buildEndingScenes(snapshot).map((s) => `${s.title}: ${s.caption}`).join('\n'),
        reunion: renderToStaticMarkup(h(reunion.ReunionDialog, { mode: 'legacy', name: 'Minsu' })),
        remi: renderToStaticMarkup(h(remi.RemiDialog, { owner: 'p1' })),
        realtor: renderToStaticMarkup(h(realtor.ConsultationDialog)),
        cityHall: renderToStaticMarkup(h(cityHall.default, { engine, items: funds2 })),
        credits: renderToStaticMarkup(h(credits.default)),
      };
    };
    try {
      i18n.set('en');
      const english = screens();
      for (const [name, html] of Object.entries(english)) noHangul(html, `${name} leaked Korean`);
      assert.match(english.business, /🏢 Seafood Distribution/);
      assert.match(english.business, /Every time you sell fish you caught, revenue builds up\./);
      assert.match(english.business, /Settle anyway \(net profit -1,300 Nyang/);
      assert.match(english.business, /⚠ Settling now records a loss \(contracts 0\/12 · penalty 500 Nyang\)/);
      assert.match(english.business, /Street stall · Equipment Lv1\/3 · Reputation 30\/100 · Sales cap this week 8 · Weekly profit cap 1,500 Nyang/);
      assert.match(english.business, /· Deliver 6 fish you caught yourself \(2\/6\)/);
      assert.match(english.business, /Customer: They want a red fish for a feast table\. \(3 tries left\)/);
      assert.match(english.business, />Red sea bream</);
      assert.match(english.business, /Deliver 3 Tomato/);
      assert.match(english.business, /Switch sector · Motorsport/);
      assert.match(english.locked, /Complete your content stamps/);
      assert.match(english.fresh, /Start Motorsport/);
      assert.match(english.post, /Act 7 · 3\/3 Final Conditions/);
      assert.match(english.post, /Getting Rich in Seoul/);
      assert.match(english.post, /Finish races normally to raise racing mastery to Lv 50\./);
      assert.match(english.post, /1 done/);
      assert.match(english.post, /Battle royale finishes · top ranks/);
      assert.match(english.detail, /Act 7 · Final conditions/);
      assert.match(english.detail, /View mastery by game/);
      assert.match(english.detail, />Stairs</);
      assert.match(english.detail, /← Back to current task/);
      assert.match(english.passport, /Act 7 · 1\/3 Content Stamps/);
      assert.match(english.passport, /Fill every required stamp slot/);
      assert.match(english.passport, /3\/17/);
      assert.match(english.panel, /🌃 Act 7 · Getting Rich in Seoul/);
      assert.match(english.panel, /Final conditions 1\/4/);
      assert.match(english.panel, /Play 3 battle royale matches to the end without going idle\./);
      assert.match(english.ready, /Complete the main story and watch the ending/);
      assert.match(english.done, /Watch the ending again/);
      assert.match(english.summary, /My Story of Making It in Seoul/);
      assert.match(english.summary, /Couldn(&#x27;|')t load the finale animation/);
      assert.match(english.summary, /Start free play/);
      assert.match(english.story, /Watch again/);
      assert.match(english.story, /4 fish caught/);
      assert.match(english.reelView, /Skip/);
      assert.match(english.reelView, /Sprout, with a place on Seoul Island/);
      assert.match(english.reelView, /Found 1 place in Seoul/);
      assert.match(english.reel, /What I did so far/);
      assert.match(english.reel, /Juni, rich in Seoul/);
      assert.match(english.reel, /Finished 6 main story chapters|140 races finished · 1st place!/);
      assert.match(english.scenes, /Juni(&#x27;|')s life in Seoul began at Gwanghwamun on 10\/1\/2026\./);
      assert.match(english.scenes, /1 delivery · 30 fish sales · 8 crop sales/);
      assert.match(english.scenes, /First car · 2 cars · 1 home/);
      assert.match(english.scenes, /Ran "Seafood Distribution" · 3 weekly settlements · Total net profit 6,200 Nyang\./);
      assert.match(english.scenes, /Best lap 41\.237s/);
      assert.match(english.reunion, /Hey… Minsu\? Is that really you\?/);
      assert.match(english.reunion, />Just Minsu</);
      assert.match(english.reunion, /✍ Type a nickname \(8 chars\)/);
      assert.match(english.reunion, /aria-label="Close \(won(&#x27;|')t ask again\)"/);
      assert.match(english.remi, /What hobbies do you usually enjoy\?/);
      assert.match(english.remi, />Singing</);
      assert.match(english.remi, />Later</);
      assert.match(english.realtor, /Boss Mongsil/);
      assert.match(english.realtor, />A fresh start</);
      assert.match(english.realtor, /✍ Type my own/);
      assert.match(english.cityHall, /Grants to claim: 2 · Total <b>1,500 Nyang<\/b>/);
      assert.match(english.cityHall, /Seoul Settlement Grant/);
      assert.match(english.cityHall, />Claim</);
      assert.match(english.credits, /aria-label="Background music credits"/);
      assert.match(english.credits, /Indoors \(except the casino\)/);

      i18n.set('ko');
      const korean = screens();
      assert.match(korean.business, /🏢 수산 유통/);
      assert.match(korean.business, /잡은 물고기를 팔 때마다 매출이 쌓여요\. 정산 전 계약 12건을 채우면 보너스/);
      assert.match(korean.business, /지금 정산하면 적자로 기록돼요 \(계약 0\/12 · 위약금 500냥\)/);
      assert.match(korean.business, /노점 · 설비 Lv1\/3 · 평판 30\/100 · 이번 주 판매 상한 8개 · 주 순이익 상한 1,500냥/);
      assert.match(korean.business, /· 직접 잡은 생선 6마리 납품 \(2\/6\)/);
      assert.match(korean.business, />참돔</);
      assert.match(korean.business, /토마토 3개 납품/);
      assert.match(korean.post, /7막 · 3\/3 최종 조건/);
      assert.match(korean.post, /레이스를 정상 완주해 레이싱 숙련을 Lv 50까지 올려 주세요\./);
      assert.match(korean.post, /1개 완료/);
      assert.match(korean.detail, /← 지금 할 일 보기/);
      assert.match(korean.passport, /3\/17칸/);
      assert.match(korean.panel, /🌃 7막 · 서울의 부자가 되다/);
      assert.match(korean.panel, /최종 조건 1\/4/);
      assert.match(korean.done, /🎬 본편 완료 · 서울에서 살아낸 나의 이야기/);
      assert.match(korean.summary, /본편 완료와 보상은 이미 저장됐어요/);
      assert.match(korean.reel, /지금까지 한 일/);
      assert.match(korean.scenes, /2026년 10월 1일, Juni의 서울살이가 광화문에서 시작됐다\./);
      assert.match(korean.scenes, /배달 1번 · 물고기 30번 판매 · 작물 8번 판매/);
      assert.match(korean.scenes, /첫 차 「모닝」 · 차 2대 · 집 1채/);
      assert.match(korean.scenes, /「수산 유통」 운영 · 주간 정산 3번 · 누적 순이익 6,200냥\./);
      assert.match(korean.reunion, /aria-label="닫기 \(다시 묻지 않아요\)"/);
      assert.match(korean.reunion, /고향 친구 · 오랜만의 수다/);
      assert.match(korean.remi, />노래하기</);
      assert.match(korean.realtor, /몽실 사장/);
      assert.match(korean.cityHall, /받을 지원금 2건 · 합계 <b>1,500냥<\/b>/);
      assert.match(korean.credits, /aria-label="배경음악 출처"/);

      // 한국어 값은 원래 데이터와 같다 (시청 지원금 · 크레딧 쓰는 곳)
      for (const [code, key] of Object.entries(cityHall.CITY_HALL_FUND_KEYS)) {
        assert.equal(ko[`${key}Name`], funds.CITY_HALL_FUNDS[code].name);
        assert.equal(ko[`${key}Note`], funds.CITY_HALL_FUNDS[code].note);
      }
      for (const track of bgm.BGM_TRACKS) assert.equal(ko[credits.CREDIT_PLACE_KEYS[track.id]], track.place, track.id);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});
