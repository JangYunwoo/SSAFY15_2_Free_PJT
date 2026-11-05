import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const passport = {
  act: 'ACT3', actTitle: '3막 · 서울섬의 모든 삶을 경험하다', epilogueChallenge: true, requiredDone: 2, requiredTotal: 4, complete: false,
  items: [
    { code: 'MOVE_SUBWAY', area: 'MOVE', areaTitle: '이동', title: '지하철 타기', objective: '2호선 타기', required: true, done: true },
    { code: 'MOVE_TAXI', area: 'MOVE', areaTitle: '이동', title: '택시 타기', objective: '택시 부르기', required: true, done: false },
    { code: 'CASINO_TRY', area: 'CASINO', areaTitle: '카지노', title: '카지노 체험', objective: '한 판 (승패 무관)', required: true, done: true },
    { code: 'COMBAT_BATTLE', area: 'COMBAT', areaTitle: '전투', title: '배틀로얄 한 판', objective: '끝까지 마치기', required: true, done: false },
  ],
  acts: [],
};

// Value: protects=the passport shows server-filled progress with filters by status and area; fails_when=filters leak other items or progress ignores the server count; why_new=new 3막 passport UI; seam=pure component; no_claim=visual layout
test('콘텐츠 스탬프은 서버 진행률과 상태 · 영역 필터를 보여 준다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const mod = await vite.ssrLoadModule('/src/components/ContentPassport.jsx');
    assert.deepEqual(mod.filterPassportItems(passport.items, 'TODO').map((i) => i.code), ['MOVE_TAXI', 'COMBAT_BATTLE']);
    assert.deepEqual(mod.filterPassportItems(passport.items, 'DONE').map((i) => i.code), ['MOVE_SUBWAY', 'CASINO_TRY']);
    assert.deepEqual(mod.filterPassportItems(passport.items, 'MOVE').map((i) => i.code), ['MOVE_SUBWAY', 'MOVE_TAXI']);
    assert.deepEqual(mod.passportAreas(passport.items).map((a) => `${a.code}:${a.done}/${a.total}`), ['MOVE:1/2', 'CASINO:1/1', 'COMBAT:0/1']);

    const html = renderToStaticMarkup(React.createElement(mod.ContentPassportView, { passport, filter: 'TODO' }));
    // 6장 진행 중에는 막 번호를 떼고(N단계와 겹침), 6장 이후는 '메인 스토리 완료' (7막 퀘스트는 없앰 · 2026-11-05)
    assert.match(html, /에필로그 도전 · 서울섬의 모든 삶을 경험하다/);
    assert.equal(mod.passportActLabel(passport, true), '메인 스토리 완료');
    assert.equal(mod.passportActLabel({ act: 'ACT4', actTitle: '4막 · 나만의 사업을 운영하다' }, true), '메인 스토리 완료');
    assert.equal(mod.passportActLabel({ act: 'ACT1', actTitle: '1막 · 내 힘으로 첫 돈을 벌다' }), '내 힘으로 첫 돈을 벌다');
    assert.match(html, /콘텐츠 스탬프 2\/4/);
    assert.match(html, /aria-valuenow="50"/);
    assert.match(html, /택시 타기/);
    assert.doesNotMatch(html, /지하철 타기<\/strong>/);
    assert.match(html, /이동 1\/2/);
  } finally {
    await vite.close();
  }
});

// Value: protects=the passport refetches while open when story progress changes (live update); fails_when=MainStoryCard stops passing a progress key; why_new=new wiring; seam=source contract; no_claim=network timing
test('메인 미션 카드는 진행이 바뀌면 여권을 다시 불러오도록 키를 넘긴다', async () => {
  const { readFile } = await import('node:fs/promises');
  const card = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  const source = await readFile(new URL('../src/components/ContentPassport.jsx', import.meta.url), 'utf8');
  assert.match(card, /progressKey = `\$\{snapshot\?\.status\}:\$\{snapshot\?\.currentStep\}/);
  assert.match(card, /usePassport\(!!passportOpen, progressKey\)/);
  // 여권은 메뉴에서 연다 (카드 머리 버튼은 뺌, QA 11-02)
  assert.doesNotMatch(card, /<ContentPassportButton/);
  assert.match(card, /useUi\(\(s\) => s\.passportOpen\)/);
  const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /ui\.set\(\{ passportOpen: Date\.now\(\) \}\)}>\{t\('hudContentPassport'\)\}/);
  assert.match(hud, /const canOpenPassport = !inside && !casino && !firstTutorial && storySnapshot\?\.enabled && storySnapshot\.enrolled/);
  assert.match(card, /!passportOpen && \(tutorial \|\| hideMission\)/);
  assert.match(card, /passportOpen \? t\('close'\)/);
  assert.match(source, /\[open, refreshKey, api\]/);
  assert.match(source, /api\.passport\(\)/);
});

// Value: protects=3막 current goal shows the next required stamp with a solo path and guide button, and hides once complete; fails_when=nextGoal is ignored or solo hint/guide disappear; why_new=6단계 combat/coop/casino story link; seam=pure component; no_claim=engine navigation
test('여권은 다음 필수 칸과 혼자 할 때의 경로 · 길 안내를 보여 준다', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const mod = await vite.ssrLoadModule('/src/components/ContentPassport.jsx');
    const nextGoal = { code: 'COMBAT_BATTLE', areaTitle: '전투', title: '배틀로얄 한 판', objective: '잠수 없이 끝까지',
      guide: 'game:battleroyale', soloHint: '봇 연습(보통 이상)도 인정돼요.' };
    const html = renderToStaticMarkup(React.createElement(mod.ContentPassportView, { passport: { ...passport, nextGoal }, onGuide: () => {} }));
    assert.match(html, /다음 목표 · 전투/);
    assert.match(html, /혼자라면: 봇 연습/);
    assert.match(html, />길 안내</);
    const done = renderToStaticMarkup(React.createElement(mod.ContentPassportView, { passport: { ...passport, complete: true, nextGoal } }));
    assert.doesNotMatch(done, /다음 목표/);
    const noGuide = renderToStaticMarkup(React.createElement(mod.PassportNextGoal, { goal: { ...nextGoal, guide: null } }));
    assert.doesNotMatch(noGuide, /길 안내/);
  } finally {
    await vite.close();
  }
});
