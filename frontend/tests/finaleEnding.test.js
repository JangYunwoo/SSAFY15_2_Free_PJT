import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const full = {
  nickname: '쭈니', arrivedAt: '2026-10-01T03:00:00Z', activeDays: 21, totalEarned: 48000, deliveries: 12, fishSold: 30, cropsSold: 8,
  firstCar: '모닝', vehicles: 2, homes: 2, premiumApartment: true, racingLevel: 50, racesFinished: 140, bestRaceRank: 1, bestLapSeconds: 41.237,
  f1Driven: true, casinoTried: true, battleMatches: 7, bestBattlePlacement: 2, duckboatMatches: 3, coopMatches: 2,
  businessName: '수산 유통', businessSettlements: 3, businessNetProfit: 6200, passportDone: 17, passportTotal: 17, netWorth: 52000,
};

async function withVite(fn) {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try { await fn(vite); } finally { await vite.close(); }
}

// Value: protects=ending scenes come only from the frozen server snapshot, skip empty records, and fit 60~90s; fails_when=fake/empty values shown or length drifts; why_new=8단계 finale; seam=pure builder; no_claim=animation visuals
test('엔딩 장면은 실제 기록만으로 만들고 기록이 없는 장면은 생략하며 60~90초에 맞춘다', async () => {
  await withVite(async (vite) => {
    const mod = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const scenes = mod.buildEndingScenes(full);
    assert.deepEqual(scenes.map((s) => s.id), ['arrival', 'firstMoney', 'homeCar', 'montage', 'business', 'penthouse', 'records', 'closing']);
    const total = mod.endingDuration(scenes);
    assert.ok(total >= mod.ENDING_MIN_MS - 10 && total <= mod.ENDING_MAX_MS + 10, `total ${total}`);
    const text = scenes.map((s) => s.caption).join('\n');
    for (const want of ['쭈니', '모닝', '수산 유통', '48,000냥', 'Lv 50', '41.237초', '배틀로얄 7판', 'F1', '카지노']) assert.match(text, new RegExp(want));
    assert.equal(scenes.at(-1).caption, mod.ENDING_CLOSING);

    // 기록이 거의 없는 스냅샷: 선택 장면 생략, 0 · 빈 값 · undefined 를 보여 주지 않음, 그래도 60초 이상
    const sparse = mod.buildEndingScenes({ nickname: '새내기', businessName: '농산 유통', totalEarned: 0 });
    assert.deepEqual(sparse.map((s) => s.id), ['arrival', 'business', 'closing']);
    const sparseText = sparse.map((s) => s.caption).join('\n');
    assert.doesNotMatch(sparseText, /undefined|null|NaN| 0냥|0번/);
    assert.ok(mod.endingDuration(sparse) >= mod.ENDING_MIN_MS - 10);
  });
});

// Value: protects=ending window state (play after server completion, rewatch from phone fetches snapshot, report failures never throw); fails_when=rewatch needs local state or report error breaks UI; why_new=8단계 finale; seam=store with fake api; no_claim=network
test('엔딩 창은 서버 스냅샷으로 열리고 다시 보기 · 확인 상태 알림 실패를 견딘다', async () => {
  await withVite(async (vite) => {
    const mod = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const store = mod.finaleEnding;
    store.set({ open: false, ending: null, completed: false, loaded: false });
    assert.equal(await store.replay({ finale: async () => ({ completed: false, ending: null }) }), false);
    assert.equal(store.get().open, false);

    const ending = { completedAt: '2026-11-20T00:00:00Z', snapshot: full, endingStatus: 'PENDING', viewCount: 0 };
    assert.equal(await store.replay({ finale: async () => ({ completed: true, ending }) }), true);
    assert.equal(store.get().open, true);
    assert.equal(store.get().completed, true);
    store.close();

    const reports = [];
    await store.report('SKIPPED', { finaleEnding: async (s) => { reports.push(s); return { ...ending, endingStatus: s, viewCount: 1 }; } });
    assert.deepEqual(reports, ['SKIPPED']);
    assert.equal(store.get().ending.endingStatus, 'SKIPPED');
    await store.report('FALLBACK', { finaleEnding: async () => { throw new Error('offline'); } }); // 조용히 넘어감
    assert.equal(store.get().ending.endingStatus, 'SKIPPED');
  });
});

// Value: protects=cutscene uses tutorial letterbox format with skip from the first shot, static fallback summary keeps completion message; fails_when=no skip/fallback or summary invents values; why_new=8단계 finale; seam=SSR render; no_claim=timers/animation
test('엔딩 컷신은 첫 장면부터 건너뛸 수 있고 대체 화면은 기록 요약과 완료 안내를 보여 준다', async () => {
  await withVite(async (vite) => {
    const ending = await vite.ssrLoadModule('/src/components/FinaleEnding.jsx');
    const { buildEndingScenes } = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const scenes = buildEndingScenes(full);
    const shot = renderToStaticMarkup(React.createElement(ending.FinaleEndingView, { scenes, index: 0, onNext() {}, onSkip() {} }));
    assert.match(shot, /first-tut cutscene finale-ending/);
    assert.match(shot, /ft-bar top/);
    assert.match(shot, /건너뛰기/);
    assert.match(shot, /1\/8/);
    assert.match(shot, /광화문/);

    const summary = renderToStaticMarkup(React.createElement(ending.FinaleSummary, {
      snapshot: { nickname: '새내기' }, reason: '엔딩 영상을 불러오지 못해 기록 요약으로 보여 드려요.', onClose() {} }));
    assert.match(summary, /불러오지 못해/);
    assert.match(summary, /본편 완료와 보상은 이미 저장됐어요/);
    assert.match(summary, /자유 플레이 시작/);
    assert.doesNotMatch(summary, /나만의 사업|undefined/);
  });
});

// Value: protects=5막 panel shows each server condition with blocker, completion button only when qualified and enabled, rewatch after completion; fails_when=client decides qualification or hides blockers; why_new=8단계 finale; seam=pure component; no_claim=layout
test('5막 패널은 서버 조건별 진행과 막힌 이유를 보여 주고 자격이 있을 때만 완료 버튼을 준다', async () => {
  await withVite(async (vite) => {
    const mod = await vite.ssrLoadModule('/src/components/FinalePanel.jsx');
    const conditions = [
      { code: 'PREMIUM_APARTMENT', title: '프리미엄 아파트', met: true, current: 1, target: 1, unit: '채', blocker: null },
      { code: 'RACING_MASTERY', title: '레이싱 최고 숙련', met: false, current: 31, target: 50, unit: 'Lv', blocker: '레이스를 정상 완주해 주세요.' },
      { code: 'GAME_MASTERY', title: '모든 게임 최고 숙련', met: false, current: 1, target: 2, unit: '개', blocker: '게임마다 숙련을 Lv 50까지 올려 주세요.' },
    ];
    const masteries = [
      { gameId: 'fruit', title: '과일 받기', level: 50, xp: 6860, targetXp: 6860, met: true },
      { gameId: 'stairs', title: '63빌딩 무한의 계단', level: 12, xp: 500, targetXp: 6860, met: false },
    ];
    const pending = renderToStaticMarkup(React.createElement(mod.FinalePanelView, {
      data: { enabled: true, completed: false, qualification: { eligibleAct: true, qualified: false, conditions, masteries } } }));
    assert.match(pending, /최종 조건 1\/3/);
    assert.match(pending, /Lv 31\/50/);
    assert.match(pending, /1\/2개/);
    assert.doesNotMatch(pending, /순자산/);
    // 게임별 숙련 목록: 덜 오른 게임이 먼저
    assert.match(pending, /게임별 숙련 보기/);
    assert.ok(pending.indexOf('63빌딩 무한의 계단') < pending.indexOf('과일 받기'));
    assert.match(pending, /Lv 12/);
    assert.match(pending, /레이스를 정상 완주해 주세요/);
    assert.doesNotMatch(pending, /본편 완료하고 엔딩 보기/);

    const ready = renderToStaticMarkup(React.createElement(mod.FinalePanelView, {
      data: { enabled: true, completed: false, qualification: { eligibleAct: true, qualified: true, conditions: conditions.map((c) => ({ ...c, met: true })) } } }));
    assert.match(ready, /본편 완료하고 엔딩 보기/);
    const paused = renderToStaticMarkup(React.createElement(mod.FinalePanelView, {
      data: { enabled: false, completed: false, qualification: { eligibleAct: true, qualified: true, conditions } } }));
    assert.match(paused, /잠시 멈췄어요/);

    const done = renderToStaticMarkup(React.createElement(mod.FinalePanelView, { data: { completed: true, qualification: { eligibleAct: true } } }));
    assert.match(done, /엔딩 다시 보기/);
    const act4 = renderToStaticMarkup(React.createElement(mod.FinalePanelView, { data: { completed: false, qualification: { eligibleAct: false, conditions } } }));
    assert.equal(act4, '');
  });
});
