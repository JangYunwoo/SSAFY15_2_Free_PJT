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
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 문구를 고정
    await fn(vite);
  } finally { await vite.close(); }
}

// Value: protects=summary rows come only from server records and skip empty ones; fails_when=fake/empty values shown; why_new=8단계 finale (#22 drops the 60~90s timing); seam=pure builder; no_claim=animation visuals
test('엔딩 요약 줄은 실제 기록만으로 만들고 기록이 없는 줄은 생략한다', async () => {
  await withVite(async (vite) => {
    const mod = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const scenes = mod.buildEndingScenes(full);
    assert.deepEqual(scenes.map((s) => s.id), ['arrival', 'firstMoney', 'homeCar', 'montage', 'business', 'penthouse', 'records', 'closing']);
    const text = scenes.map((s) => s.caption).join('\n');
    for (const want of ['쭈니', '모닝', '수산 유통', '48,000냥', 'Lv 50', '41.237초', '배틀로얄 7판', 'F1', '카지노']) assert.match(text, new RegExp(want));
    const { i18n } = await vite.ssrLoadModule('/src/i18n.js');
    assert.equal(scenes.at(-1).caption, i18n.t('finaleEndingClosing'));
    assert.equal(scenes.at(-1).caption, '서울에서 부자가 되었고, 사업을 운영했으며, 파란만장하고 휘황찬란한 삶을 살았다.');

    const sparse = mod.buildEndingScenes({ nickname: '새내기', businessName: '농산 유통', totalEarned: 0 });
    assert.deepEqual(sparse.map((s) => s.id), ['arrival', 'business', 'closing']);
    assert.doesNotMatch(sparse.map((s) => s.caption).join('\n'), /undefined|null|NaN| 0냥|0번/);
  });
});

// Value: protects=5s finale montage uses real server stats in priority order, caps chips, never shows empty/zero values, picks home/car props and title; fails_when=fake values, >6 chips, or blank screen on no records; why_new=1101 #22; seam=pure builder; no_claim=visuals
test('피날레 몽타주는 서버 기록으로 최대 6칸을 만들고 빈 값은 빼며 성공한 모습 소품을 고른다', async () => {
  await withVite(async (vite) => {
    const reel = await vite.ssrLoadModule('/src/game/finaleReel.js');
    const recap = reel.buildFinaleRecap({ ...full, chaptersCleared: 6, placesVisited: 23, fishCaught: 41, drawnRides: 1 });
    assert.equal(recap.chips.length, reel.REEL_MAX_CHIPS);
    assert.deepEqual(recap.chips.map((c) => c.id), ['chapters', 'places', 'money', 'cars', 'races', 'fish']);
    const text = recap.chips.map((c) => c.text).join('\n');
    for (const want of ['6장 완주', '23곳', '48,000냥', '차 2대 · 그린 탈것 1대', '레이스 140번 완주 · 1위!', '물고기 41마리']) assert.ok(text.includes(want), want);
    assert.equal(recap.home, '🏙️');
    assert.equal(recap.car, '🚗');
    assert.match(recap.subtitle, /쭈니, 서울의 부자가 되다/);

    // 6장만 끝낸 새내기: 있는 기록만 · 0 은 빼고 · 이름은 캐릭터 이름으로
    const fresh = reel.buildFinaleRecap({ chaptersCleared: 6, totalEarned: 0, fishSold: 3, homes: 1, vehicles: 0 }, { nickname: '새싹' });
    assert.deepEqual(fresh.chips.map((c) => c.id), ['chapters', 'fish', 'homes']);
    assert.doesNotMatch(fresh.chips.map((c) => c.text).join(' '), /undefined|null|NaN|0냥|0대/);
    assert.equal(fresh.home, '🏠');
    assert.equal(fresh.car, null);
    assert.match(fresh.subtitle, /새싹, 서울섬에 내 자리를 만들다/);

    // 기록이 하나도 없어도 빈 화면이 아니다
    const none = reel.buildFinaleRecap(null);
    assert.equal(none.chips.length, 1);
    assert.match(none.subtitle, /나, 서울섬의 주민이 되다/);

    // 시간표: 칩은 몽타주 구간 안에 차례로, 주인공은 그 뒤, 전체 약 5초 · 줄인 움직임이면 모두 처음부터
    const delays = reel.reelChipDelays(6);
    assert.ok(delays.every((d, i) => i === 0 || d > delays[i - 1]));
    assert.ok(delays.at(-1) < reel.REEL_MONTAGE_MS && reel.REEL_MONTAGE_MS < reel.REEL_HERO_AT_MS && reel.REEL_HERO_AT_MS < reel.REEL_MS);
    assert.ok(reel.REEL_MS >= 4_000 && reel.REEL_MS <= 6_000);
    assert.deepEqual(reel.reelChipDelays(3, true), [0, 0, 0]);
  });
});

// Value: protects=finale auto-plays only after acknowledging the final chapter (not chapters 1~5) and only after the server ack succeeds; fails_when=finale shows mid-story or before/after a failed ack; why_new=1101 #22 "피날레가 안 나옴"; seam=exported helper with fake stores; no_claim=React wiring
test('피날레는 마지막 6장 확인이 저장된 뒤에만 자동으로 튼다', async () => {
  await withVite(async (vite) => {
    const card = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const plays = [];
    const finale = { playStory: async () => { plays.push('story'); } };
    const story = { acknowledgeCompletion: async () => 'ok' };
    for (const chapter of [1, 2, 3, 4, 5]) await card.acknowledgeAndMaybeFinale(chapter, story, finale);
    assert.deepEqual(plays, []);
    assert.equal(await card.acknowledgeAndMaybeFinale(6, story, finale), 'ok');
    assert.deepEqual(plays, ['story']);
    await assert.rejects(card.acknowledgeAndMaybeFinale(6, { acknowledgeCompletion: async () => { throw new Error('offline'); } }, finale));
    assert.deepEqual(plays, ['story']);
  });
});

// Value: protects=finale window opens from server snapshot/recap, replay works for story-only players, report failures never throw; fails_when=replay needs 5막 completion or report error breaks UI; why_new=8단계 finale + 1101 #22; seam=store with fake api; no_claim=network
test('피날레 창은 서버 기록으로 열리고 6장만 끝낸 주민도 다시 볼 수 있으며 확인 상태 알림 실패를 견딘다', async () => {
  await withVite(async (vite) => {
    const mod = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const store = mod.finaleEnding;
    store.set({ open: false, ending: null, completed: false, loaded: false, mode: null, stats: null, playId: 0 });
    // 5막 엔딩이 없는 6장 완료 주민: 지금 기록으로 6장 피날레
    assert.equal(await store.replay({ finale: async () => ({ completed: false, ending: null }), finaleRecap: async () => ({ chaptersCleared: 6, fishCaught: 2 }) }), true);
    assert.equal(store.get().open, true);
    assert.equal(store.get().mode, 'story');
    assert.equal(store.get().stats.fishCaught, 2);
    const firstPlay = store.get().playId;
    store.close();
    // 기록을 못 받아도 6장 완주만으로 튼다
    await store.playStory({ finaleRecap: async () => { throw new Error('offline'); } });
    assert.deepEqual(store.get().stats, { chaptersCleared: 6 });
    assert.ok(store.get().playId > firstPlay);
    store.close();

    store.set({ loaded: false });
    const ending = { completedAt: '2026-11-20T00:00:00Z', snapshot: full, endingStatus: 'PENDING', viewCount: 0 };
    assert.equal(await store.replay({ finale: async () => ({ completed: true, ending }) }), true);
    assert.equal(store.get().mode, 'ending');
    assert.equal(store.get().stats.nickname, '쭈니');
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

// Value: protects=5s reel uses tutorial letterbox with skip from the start, shows the player's character and real montage, reduced-motion variant, summary keeps mode-specific message and replay; fails_when=no skip/fallback, missing avatar, or summary invents values; why_new=8단계 finale + 1101 #22; seam=SSR render; no_claim=timers/WebGL
test('피날레 애니메이션은 처음부터 건너뛸 수 있고 내 캐릭터와 기록을 보여 주며 요약 카드에서 다시 본다', async () => {
  await withVite(async (vite) => {
    const ending = await vite.ssrLoadModule('/src/components/FinaleEnding.jsx');
    const { default: FinaleReel } = await vite.ssrLoadModule('/src/components/FinaleReel.jsx');
    const { buildFinaleRecap } = await vite.ssrLoadModule('/src/game/finaleReel.js');
    const { defaultLook } = await vite.ssrLoadModule('/src/game/character.js');
    const recap = buildFinaleRecap({ chaptersCleared: 6, placesVisited: 12, homes: 1, vehicles: 1 }, { nickname: '새싹' });
    const view = renderToStaticMarkup(React.createElement(ending.FinaleReelView, { recap, onSkip() {} }));
    assert.match(view, /first-tut cutscene finale-ending/);
    assert.match(view, /ft-bar top/);
    assert.match(view, /건너뛰기/);
    assert.match(view, /새싹, 서울섬에 내 자리를 만들다/);

    const reel = renderToStaticMarkup(React.createElement(FinaleReel, { recap, look: defaultLook() }));
    assert.match(reel, /지금까지 한 일/);
    assert.match(reel, /6장 완주/);
    assert.match(reel, /서울 12곳 발견/);
    assert.match(reel, /finale-reel-me/); // 내 캐릭터 (SSR 은 얼굴 그림 자리)
    assert.match(reel, /🏠/);
    assert.match(reel, /finale-reel-confetti/);
    const calm = renderToStaticMarkup(React.createElement(FinaleReel, { recap, look: defaultLook(), reducedMotion: true }));
    assert.match(calm, /finale-reel reduced/);
    assert.doesNotMatch(calm, /finale-reel-confetti/);

    const summary = renderToStaticMarkup(React.createElement(ending.FinaleSummary, {
      snapshot: { nickname: '새내기' }, reason: '피날레 애니메이션을 불러오지 못해 기록 요약으로 보여 드려요.', onClose() {} }));
    assert.match(summary, /불러오지 못해/);
    assert.match(summary, /본편 완료와 보상은 이미 저장됐어요/);
    assert.match(summary, /자유 플레이 시작/);
    assert.doesNotMatch(summary, /나만의 사업|undefined|다시 보기/);

    const story = renderToStaticMarkup(React.createElement(ending.FinaleSummary, {
      snapshot: { chaptersCleared: 6, fishCaught: 4 }, mode: 'story', onClose() {}, onReplay() {} }));
    assert.match(story, /메인 스토리를 모두 끝냈어요/);
    assert.match(story, /물고기 4마리/);
    assert.match(story, /다시 보기/);
    assert.match(story, /계속하기/);
    assert.doesNotMatch(story, /본편 완료와 보상/);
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

// Value: protects=finale never kicks the player: reel is in the main bundle (a split chunk fails after a redeploy → vite:preloadError → chunkReload reloads the page)
//   and Esc is taken first (window capture + preventDefault) so the island engine does not open the exit/logout dialog; fails_when=lazy(import('./FinaleReel.jsx')) returns
//   or Esc listener goes back to bubble without preventDefault; why_new=1102 "마지막 엔딩 트레일러 나올 때 튕긴다"; seam=source + fake EventTarget; no_claim=real browser
test('피날레는 따로 떼어 불러오지 않고 Esc 를 섬 엔진보다 먼저 받아 튕기지 않는다', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/components/FinaleEnding.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /import\(\s*['"]\.\/FinaleReel\.jsx['"]\s*\)/);
  assert.match(src, /^import FinaleReel from '\.\/FinaleReel\.jsx';$/m);

  await withVite(async (vite) => {
    const { bindFinaleEscape } = await vite.ssrLoadModule('/src/game/finaleEnding.js');
    const added = [];
    const target = {
      addEventListener: (type, fn, opts) => added.push({ type, fn, opts }),
      removeEventListener: (type, fn, opts) => { const i = added.findIndex((a) => a.fn === fn && a.opts?.capture === opts?.capture); if (i >= 0) added.splice(i, 1); },
    };
    let skipped = 0;
    const unbind = bindFinaleEscape(target, () => { skipped += 1; });
    assert.equal(added.length, 1);
    assert.equal(added[0].type, 'keydown');
    assert.equal(added[0].opts?.capture, true); // 섬 엔진(window bubble)보다 먼저

    const key = (k, extra = {}) => ({ key: k, code: k, repeat: false, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra });
    const esc = key('Escape');
    added[0].fn(esc);
    assert.equal(skipped, 1);
    assert.equal(esc.defaultPrevented, true); // 엔진 onKeyDown 은 defaultPrevented 면 나가기 창을 열지 않는다
    assert.equal(esc.stopped, true);
    const w = key('KeyW');
    added[0].fn(w);
    assert.equal(skipped, 1);
    assert.equal(w.defaultPrevented, false);
    added[0].fn(key('Escape', { repeat: true }));
    assert.equal(skipped, 1);
    unbind();
    assert.equal(added.length, 0);
  });
  const engine = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /if \(e\.defaultPrevented \|\| \(e\.code === 'Escape' && e\.repeat\)\) return;/);
});
