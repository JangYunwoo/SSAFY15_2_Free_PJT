import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Value: protects=conversation stays focused on Kimssafy's speech and response buttons instead of duplicating the HUD mission card; fails_when=the large mission callout returns inside dialogue; why_new=the HUD card owns progress details; seam=none; no_claim=visual contrast and responsive layout
test('Kimssafy dialogue omits the duplicate mission panel and keeps only response actions', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const [{ default: Dialog }, { i18n }] = await Promise.all([
      vite.ssrLoadModule('/src/components/Dialog.jsx'),
      vite.ssrLoadModule('/src/i18n.js'),
    ]);
    i18n.set('ko');
    const jobs = ['배달', '미니게임', '낚시', '농사'].map((label, index) => ({
      code: `JOB_${index}`, label, number: index + 1, done: index === 0, active: index === 1,
    }));
    const html = renderToStaticMarkup(React.createElement(Dialog, {
      engine: { npcButton() {}, interact() {} },
      dialog: {
        name: '김싸피', tag: '#3F6FD8', text: '서울 생활을 하나씩 익혀 보자.',
        onboarding: {
          speech: '지금 해야 할 일을 다시 알려 줄게.', buttons: [],
          mission: { eyebrow: '2단계 · 먹고살기', title: '먹고살기 2/4 · 미니게임', objective: '미니게임을 한 판 끝내자.', reminder: '완료할 때까지 안내해 줄게.', jobs },
        },
      },
    }));

    assert.match(html, /aria-label="김싸피 메인 스토리 안내"/);
    assert.doesNotMatch(html, /story-mission-callout/);
    assert.doesNotMatch(html, /현재 단계 진행 체크리스트/);
    assert.doesNotMatch(html, /먹고살기 2\/4 · 미니게임/);
    assert.match(html, /npc-onboarding-speech/);
  } finally {
    await vite.close();
  }
});

// Value: protects=the answer CTA appears only after every character of Kimssafy's guidance is visible; fails_when=the CTA overlays an unfinished line again; why_new=this timing is assembled in engine state, not Dialog JSX; seam=engine source contract; no_claim=frame timing
test('Kimssafy response actions wait until the final dialogue line is fully shown', async () => {
  const source = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  // 김싸피(rangi) 창에만 · 다른 주민 창에 붙으면 놀이 고르기 버튼을 덮었음 (1102 강남 유나)
  assert.match(source, /onboarding:\s*last && dialog\.lookCode === 'rangi' \? dialog\.onboarding \|\| null : null/);
});

// Value: protects=the current onboarding step replaces the repeated stock greeting with actionable guidance; fails_when=mainStory speech moves back to a secondary panel; why_new=copy tests do not cover engine wiring; seam=engine source contract; no_claim=server progression
test('Kimssafy speaks the current main-story guidance as the dialogue line', async () => {
  const source = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(source, /opened\.lines = \[storyGuide\.speech\]; opened\.i = 0; opened\.shown = 0/);
  assert.match(source, /opened\.onboarding = \{ \.\.\.storyGuide, speech: '' \}/);
});

// Value: protects=Kimssafy's answers float top-right as one menu with the first answer pre-selected (▶ + highlight); fails_when=answers move back into stacked pills or lose the default selection; why_new=1102 UI request (Animal Crossing style picker); seam=Dialog markup and CSS; no_claim=exact rendered pixels, hover
test('Kimssafy story answers float as one top-right menu with the first answer selected', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { default: Dialog } = await vite.ssrLoadModule('/src/components/Dialog.jsx');
    const html = renderToStaticMarkup(React.createElement(Dialog, {
      engine: { npcButton() {}, interact() {} },
      dialog: {
        name: '김싸피', tag: '#3F6FD8', text: '홍대 골목을 둘러봐.',
        onboarding: { speech: '', mission: null, buttons: [
          { action: 'main_story_accept', label: '직접 찾아보고 올게' },
          { action: 'main_story_stay', label: '그만 따라와도 돼' },
          { action: 'main_story_pause', label: '나중에 진행할게' },
        ] },
      },
    }));
    const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');

    assert.match(html, /<div class="dialog-answers" role="group"/);
    assert.equal((html.match(/class="dialog-answer( on)?"/g) || []).length, 3);
    assert.match(html, /class="dialog-answer on" aria-current="true"><span>직접 찾아보고 올게<\/span>/);
    assert.doesNotMatch(html, /npc-onboarding/);
    assert.match(css, /\.dialog-answers\s*\{[^}]*position:\s*absolute;[^}]*right:\s*0;[^}]*bottom:\s*calc\(100% \+ 18px\)/);
    assert.match(css, /\.dialog-answer\.on::before\s*\{[^}]*opacity:\s*1/);
    assert.match(css, /\.dialog-answer\.on span\s*\{[^}]*linear-gradient/);
  } finally {
    await vite.close();
  }
});

// Value: protects=phase completion is an unmistakable reward presentation with the next mission and future-content explanation; fails_when=the modal/rewards/next-step copy is removed; why_new=data tests cannot prove the player sees it; seam=none; no_claim=browser animation and focus trapping
test('phase completion renders the reward and the confirm button without a next-phase preview or content toggle', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { PhaseCelebration } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const html = renderToStaticMarkup(React.createElement(PhaseCelebration, {
      onClose() {},
      celebration: {
        title: '1단계 · 서울 상경 완료!', phone: ['서울섬 첫날 완전 잘했다 ㅋㅋ', '정착 지원금 1,000냥은 내가 시청에 말해 놨어.'],
        rewards: ['🪙 정착 지원금 1,000냥'],
        next: '2단계 · 먹고살기', nextDescription: '배달, 미니게임, 낚시, 농사를 체험하자.',
        unlocks: ['이동·레이싱', '주거·꾸미기'],
      },
    }));

    assert.match(html, /role="dialog"/);
    assert.match(html, /서울 상경 완료/);
    assert.match(html, /📱/);
    assert.match(html, /<strong>김싸피<\/strong>/);
    assert.match(html, /aria-label="김싸피 메시지"/);
    assert.match(html, /서울섬 첫날 완전 잘했다/);
    assert.doesNotMatch(html, /보물|main-story-treasure-note/);
    assert.match(html, /1,000냥/);
    assert.doesNotMatch(html, /2단계 · 먹고살기/);
    assert.doesNotMatch(html, /다음 메인 미션|앞으로 즐길 수 있는 콘텐츠|main-story-unlock-toggle/, '다음 단계 미리보기 · 콘텐츠 토글은 뺌');
    assert.doesNotMatch(html, /이동·레이싱/);
    assert.match(html, /보상 받고 다음 단계 시작/);
  } finally {
    await vite.close();
  }
});

// Value: protects=the fixed completion modal receives clicks inside the pointer-disabled game HUD; fails_when=the modal inherits pointer-events:none and its buttons turn into map-drag input; why_new=markup tests cannot detect the CSS hit-testing contract; seam=style.css; no_claim=browser pointer-lock behavior
test('phase completion modal restores pointer input inside the game HUD', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.main-story-celebration\s*\{[^}]*pointer-events:\s*auto;/);
});

// Value: protects=the story panel stays above mobile chat controls while long content scrolls inside it; fails_when=the card grows over the bottom HUD again; why_new=the overlap is a responsive CSS regression; seam=style.css; no_claim=exact device safe-area dimensions
test('main story panel reserves mobile HUD space and scrolls content internally', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.main-story-card\s*\{[^}]*overflow:\s*hidden;/);
  assert.match(css, /\.main-story-card #main-story-card-content\s*\{[^}]*overflow-y:\s*auto;/);
  assert.match(css, /\.main-story-card\s*\{[^}]*max-height:\s*min\(520px, calc\(var\(--hud-height, 100dvh\) - 28px\)\)/);
  assert.match(css, /@media \(max-width:\s*760px\)[\s\S]*?\.main-story-jobs\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
});

test('story objectives render in full without a separate expand action', async () => {
  const main = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(main, /<p className="main-story-objective-text">\{missionObjective\}<\/p>/);
  assert.match(css, /\.main-story-objective-text\s*\{[^}]*overflow-wrap:\s*anywhere;/);
  assert.doesNotMatch(css, /\.main-story-objective[^{}]*\{[^}]*line-clamp/);
});

// Value: protects=chat remains available independently of the expandable story sidebar; seam=style.css; no_claim=exact pixel gap
test('expanded story panel does not clip the independent chat controls', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.match(/\.hud-tl\s*\{([^}]+)\}/)[1], /overflow:\s*hidden/);
  assert.match(css, /#chatBox\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*18px;/);
  assert.doesNotMatch(css, /#hud:has\(\.main-story-card:not\(\.collapsed\)\) #chatBox\s*\{[^}]*display:\s*none;/);
});

// Value: protects=players can collapse the large story panel and reopen it without losing progress; fails_when=the toggle or controlled content relationship is removed; why_new=the panel previously had no dismiss affordance; seam=MainStoryCard.jsx; no_claim=browser animation
test('main story panel exposes an accessible collapse and reopen control', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(source, /useState\(true\)/);
  assert.match(source, /aria-expanded=\{!collapsed\}/);
  assert.match(source, /aria-controls="main-story-card-content"/);
  assert.match(source, /t\(collapsed \? 'storyDetails' : 'storyCollapse'\)/);
  assert.match(source, /main-story-card-summary[\s\S]*missionTitle/);
  assert.match(source, /!collapsed && <div id="main-story-card-content">/);
  assert.match(css, /\.main-story-card\s*\{[^}]*position:\s*fixed;[^}]*left:\s*50%;[^}]*transform:\s*translateX\(-50%\)/);
});

// Value: protects=the five-stop walking route exposes one semantic current step and a prominent next badge; fails_when=the route falls back to the generic checklist or loses its current-step cue; why_new=data tests cover route order but not the HUD markup and styling that make the next stop readable; seam=none; no_claim=exact rendered pixels and live navigation
test('walking race route gives the active checkpoint a readable HUD cue', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');

  assert.match(source, /mission\.walking\.length > 0[\s\S]*label=\{t\('storyWalkingRoute'\)\}/);
  assert.match(source, /main-story-walking/);
  assert.match(source, /aria-current=\{current \? 'step' : undefined\}/);
  assert.match(css, /\.main-story-walking\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
  assert.match(css, /\.main-story-walking li\.active::after\s*\{[^}]*content:\s*'다음'/);
});

// Value: protects=QA bug A: each checklist row has a heading, finished main steps read "✓ 1~5단계", farming shows every sub-step with ✓; fails_when="N개 완료" returns, headings vanish or a finished step renders as active; why_new=two ambiguous "✓ N개 완료" chips; seam=StoryChecklist SSR; no_claim=exact pixels
test('story checklists render headings, a numbered finished-steps chip and all farming sub-steps', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { StoryChecklist } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const mission = { eyebrow: '2단계 · 먹고살기', checklist: ['A', 'B', 'C', 'D', 'E', '농사', 'G'].map((label, i) => ({ code: label, label, number: i + 1, done: i < 5, active: i === 5 })) };
    const main = renderToStaticMarkup(React.createElement(StoryChecklist, { mission, label: '메인 단계' }));
    assert.match(main, /<h4 class="main-story-checklist-title">메인 단계<\/h4>/);
    assert.match(main, /✓ 1~5단계/);
    assert.doesNotMatch(main, /개 완료/);
    assert.match(main, /class="active" aria-current="step"><span>6<\/span>농사/);
    const farming = [1, 2, 3, 4].map((number) => ({ code: `F${number}`, label: `칸${number}`, number, done: number < 4, active: number === 4 }));
    const farm = renderToStaticMarkup(React.createElement(StoryChecklist, { mission, items: farming, label: '농사 순서', showDone: true }));
    assert.match(farm, /농사 순서/);
    assert.equal((farm.match(/class="done"><span>✓<\/span>/g) || []).length, 3);
    assert.doesNotMatch(farm, /summary/);
    // 끝낸 칸에 active 가 같이 와도 진행 중으로 칠하지 않는다
    const stale = renderToStaticMarkup(React.createElement(StoryChecklist, { mission, items: [{ code: 'X', label: '두 발 레이스', number: 1, done: true, active: true }], label: '농사 순서', showDone: true }));
    assert.doesNotMatch(stale, /aria-current/);
  } finally { await vite.close(); }
});

// Value: protects=the first story CTA starts the local Kimssafy introduction; fails_when=the restored exploration onboarding routes back to Gangnam; why_new=chapter one now begins beside the player; seam=none; no_claim=live pathfinding
test('first story guide action starts the local Kimssafy introduction', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /currentStep === 'ARRIVE_GWANGHWAMUN'\) return engine\?\.startMainStory\?\.\(\)/);
  assert.doesNotMatch(source, /guideMainStoryToGangnamStation|ARRIVE_GANGNAM/);
});

// Value: protects=admins do not see the player progression card because their content is unrestricted, unless story review mode is on; fails_when=WorldHud renders the card for ADMIN again outside review mode; why_new=admin completion is synthetic and should not cover QA controls; seam=WorldHud.jsx; no_claim=server role authorization
// 새 퀘스트 1차: 옛 메인 미션 카드 대신 주민 편지 카드 (관리자도 편지는 받음)
test('the HUD shows the quest ! button instead of the old main story card', async () => {
  const source = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(source, /\{!mapBig && !firstTutorial && !casino && <QuestBang engine=\{engine\} \/>\}/);
  // 콘텐츠 스탬프 창만 MainStoryCard 로 띄우고 옛 미션은 숨김 (master 의 스탬프 버튼과 함께 동작)
  assert.match(source, /canOpenPassport && passportOpen && <MainStoryCard engine=\{engine\} hideMission \/>/);
  assert.match(source, /^import MainStoryCard, \{ announceSideDone \} from '\.\/MainStoryCard\.jsx';$/m);
  assert.doesNotMatch(source, /showStoryCard/);
});

// Value: protects=hidden missions keep clues secret until explicitly opened; fails_when=the objective and route CTA render immediately; why_new=hidden mission details previously occupied the story card by default; seam=MainStoryCard.jsx; no_claim=browser animation
test('hidden side mission reveals its clue only after the player expands it', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /aria-expanded=\{sideExpanded\}/);
  assert.match(source, /sideExpanded && <div className="main-story-side-detail">/);
  // 다 깬 숨은 미션은 진행 중 카드에 남지 않는다 (2026-11-04) · 메인 완료 뒤 '지난 스토리 보기'에만 기록
  assert.doesNotMatch(source, /^ {4}\{sideSection\}\s*$/m);
  assert.match(source, /StoryChecklist mission=\{mission\} label=\{t\('storyMainSteps'\)\} \/>\}[\s\S]{0,120}\{mission\.sideMission\?\.status !== 'COMPLETED' && sideSection\}/);
  assert.match(source, /storyRevealClue/);
});

test('realtor consultation offers a button and objective double-click route', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /CONSULT_REALTOR: '몽실 사장에게 가기'/);
  assert.match(source, /currentStep === 'CONSULT_REALTOR'\) return engine\?\.guideMainStoryJob\?\.\('realtor'\)/);
  assert.match(source, /onDoubleClick=\{snapshot\.currentStep === 'CONSULT_REALTOR'/);
});

// Value: protects=finishing one main mission (or one farming sub-step) shows the same big quest-complete card (+냥 · next mission); fails_when=step changes silently again or the chapter-end celebration doubles up; why_new=1102 QA (농사 4/4 완료 시 아무 표시 없음); seam=stepDoneOf + announceStepDone + QuestComplete SSR; no_claim=animation timing
test('finishing a main mission shows a mission-complete card with the next mission', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { stepDoneOf } = await vite.ssrLoadModule('/src/game/mainStory.js');
    const { announceStepDone } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const base = { status: 'ACTIVE', currentChapter: 2, pendingCompletionChapters: [], completedSteps: [] };
    const farming = { ...base, currentStep: 'TRY_FARMING', farmingStep: 'PLANT' };
    const harvest = { ...base, currentStep: 'FARM_HARVEST', farmingStep: null, completedSteps: [{ stepCode: 'TRY_FARMING' }] };
    assert.deepEqual(stepDoneOf(farming, harvest), { title: '먹고살기 4/4 · 농사', next: '보리와 첫 작물 수확하기' });
    assert.deepEqual(stepDoneOf({ ...farming, farmingStep: 'LAND' }, { ...farming, farmingStep: 'SEEDS' }),
      { title: '부동산에서 농장 땅 사기', next: '농장에서 씨앗 사기', sub: true });
    assert.equal(stepDoneOf(null, harvest), null, '처음 불러온 스냅숏은 연출 없음');
    const walk = { ...base, currentChapter: 1, currentStep: 'WALK_TO_HONGDAE' };
    const remi = { ...walk, currentStep: 'TALK_TO_LOCAL', completedSteps: [{ stepCode: 'WALK_TO_HONGDAE' }] };
    assert.equal(stepDoneOf(walk, remi), null, '홍대 도착은 카드 없이 토스트만 (바로 레미 단계)');
    const delivery = { ...base, currentChapter: 3, currentStep: 'TRY_DELIVERY' };
    const yuna = { ...delivery, currentStep: 'MEET_YUNA', completedSteps: [{ stepCode: 'TRY_DELIVERY' }] };
    assert.deepEqual(stepDoneOf(delivery, yuna), { title: '먹고살기 1/2 과일배달', next: null }, '배달 완료 카드엔 다음 줄(유나 만나기) 없음');
    assert.deepEqual(stepDoneOf(yuna, { ...yuna, currentStep: 'TRY_MINIGAME', completedSteps: [{ stepCode: 'TRY_DELIVERY' }, { stepCode: 'MEET_YUNA' }] }),
      { title: '강남역 무대 유나 만나기', next: '먹고살기 2/2 미니게임' });
    assert.equal(stepDoneOf(farming, { ...harvest, pendingCompletionChapters: [2] }), null, '장 끝은 축하 창이 맡음');
    assert.equal(stepDoneOf(farming, { ...harvest, completedSteps: [] }), null, '완료 기록 없이 옮겨진 단계(검토 모드)는 연출 없음');

    const shown = [];
    const done = { key: 9001, title: '먹고살기 4/4 · 농사', next: '보리와 첫 작물 수확하기', coins: 120 };
    assert.equal(announceStepDone(done, (card) => shown.push(card), () => {}), true);
    assert.equal(announceStepDone(done, (card) => shown.push(card), () => {}), false, '같은 완료는 한 번만');
    assert.deepEqual(shown, [{ code: 'main-story:9001', title: '먹고살기 4/4 · 농사', coins: 120, icon: '🗺️', heading: '미션 완료!', kicker: 'MAIN MISSION', next: '보리와 첫 작물 수확하기' }]);

    const { Card } = await vite.ssrLoadModule('/src/components/QuestComplete.jsx');
    const html = renderToStaticMarkup(React.createElement(Card, { done: { id: 1, ...shown[0] } }));
    assert.match(html, /MAIN MISSION/);
    assert.match(html, /<h2>미션 완료!<\/h2>/);
    assert.match(html, /먹고살기 4\/4 · 농사/);
    assert.match(html, /\+120냥/);
    assert.match(html, /다음 · 보리와 첫 작물 수확하기/);
  } finally { await vite.close(); }
});

// Value: protects=finishing the hidden casino mission pops a purple jackpot card with its +250냥 instead of arriving silently; fails_when=the side mission completes without a card, the card repeats, or the bonus is double-counted on a main-mission card; why_new=1102 요청 (숨은 미션 777 슬롯 보너스가 티 안 나게 옴); seam=sideDoneOf + adopt + announceSideDone + QuestComplete SSR; no_claim=animation timing · server reward
test('finishing the hidden casino mission shows a purple jackpot card once with the bonus', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { sideDoneOf, MainStory } = await vite.ssrLoadModule('/src/game/mainStory.js');
    const { announceSideDone } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const mission = { code: 'CASINO_NIGHT', title: '숨은 미션 · 강원 아일랜드의 불빛', objective: '777 슬롯', rewardCoins: 250 };
    const before = { status: 'ACTIVE', currentChapter: 3, currentStep: 'WALKING_CHALLENGE', pendingCompletionChapters: [], completedSteps: [], claimedRewards: [],
      sideMissions: [{ ...mission, status: 'AVAILABLE' }] };
    const after = { ...before, sideMissions: [{ ...mission, status: 'COMPLETED' }], claimedRewards: [{ code: 'SIDE_CASINO_BONUS', type: 'COIN', amount: 250 }],
      completedSteps: [{ stepCode: 'SIDE_CASINO_FIRST_SPIN' }] };
    assert.deepEqual(sideDoneOf(before, after), { code: 'CASINO_NIGHT', title: '숨은 미션 · 강원 아일랜드의 불빛', coins: 250 });
    assert.equal(sideDoneOf(null, after), null, '처음 불러온 스냅숏은 연출 없음');
    assert.equal(sideDoneOf(after, after), null, '이미 끝난 숨은 미션은 다시 안 뜸');

    let snapshot = before;
    const story = new MainStory({ progress: async () => snapshot });
    story.setOwner('casino-player');
    assert.equal((await story.refresh()).sideDone, null);
    snapshot = after;
    const done = (await story.refresh()).sideDone;
    assert.equal(done.coins, 250);
    assert.equal(done.code, 'CASINO_NIGHT');

    const shown = [];
    assert.equal(announceSideDone(done, (card) => shown.push(card), () => {}), true);
    assert.equal(announceSideDone(done, (card) => shown.push(card), () => {}), false, '같은 완료는 한 번만');
    assert.deepEqual(shown, [{ code: `side-mission:CASINO_NIGHT:${done.key}`, title: '강원 아일랜드의 불빛', coins: 250, icon: '🎰',
      heading: '숨은 미션 잭팟!', kicker: '777 · HIDDEN MISSION', theme: 'jackpot' }]);

    const { Card } = await vite.ssrLoadModule('/src/components/QuestComplete.jsx');
    const html = renderToStaticMarkup(React.createElement(Card, { done: { id: 2, ...shown[0] } }));
    assert.match(html, /quest-complete-card jackpot/);
    assert.match(html, /quest-jackpot-reels" aria-hidden="true"><b>7<\/b><b>7<\/b><b>7<\/b>/);
    assert.match(html, /<h2>숨은 미션 잭팟!<\/h2>/);
    assert.match(html, /\+250냥/);
    const plain = renderToStaticMarkup(React.createElement(Card, { done: { id: 3, title: '배달', coins: 10 } }));
    assert.doesNotMatch(plain, /jackpot/, '일반 퀘스트 카드는 그대로');

    const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
    assert.match(css, /\.quest-complete-card\.jackpot \{[^}]*#4f2a9e/, '보라 바탕');
    const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
    assert.match(hud, /announceSideDone\(storySnapshot\?\.sideDone\)/, '카지노 창이 열려 있어도 WorldHud 가 띄움');
  } finally { await vite.close(); }
});

// Value: protects=the request missions spell out talk → [🙋 부탁 있어?] → do it → press again, so players do not just play a game and wait; fails_when=the how-to box or the button chip disappears; why_new=1102 QA (피융 게임만 하고 미션이 안 끝남); seam=RequestHowTo SSR + MainStoryCard source; no_claim=layout pixels
test('request missions show how to get a request with the 부탁 있어 button', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko'); // CI 는 en-US: 한국어 렌더를 고정
    const { RequestHowTo } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const html = renderToStaticMarkup(React.createElement(RequestHowTo));
    assert.match(html, /aria-label="주민 부탁 받는 법"/);
    assert.equal((html.match(/class="request-howto-chip">🙋 부탁 있어\?<\/b>/g) || []).length, 2, '받을 때 · 알릴 때 두 번');
    assert.match(html, /머리 위 🙋 주민에게 말 걸기/);
    assert.doesNotMatch(html, /부탁 받을 수 있는 주민/, '할 일 있는 주민을 모르면 목록 없음');
    const who = renderToStaticMarkup(React.createElement(RequestHowTo, { marks: [{ code: 'karaoke', name: '레미', state: 'new' }, { code: 'claw', name: '탕탕', state: 'ready' }, { code: 'kart', name: '부릉', state: 'new' }] }));
    assert.match(who, /부탁 받을 수 있는 주민: <b>레미 · 부릉<\/b>/);
    assert.match(who, /알리러 가면 끝: <b>탕탕<\/b>/);
    assert.match(html, /게임만 하면 미션이 끝나지 않아요/);
    const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
    assert.match(source, /REQUEST_STEPS = new Set\(\['BUILD_NPC_AFFECTION', 'FULFILL_NPC_COMMISSION'\]\)/);
  } finally { await vite.close(); }
});

// Value: protects=the card header counts the phase being played (5단계 → 5/6), matching the 'N단계' eyebrow and the active bar; fails_when=it falls back to completed phases (4/6) again; why_new=1102 QA; seam=MainStoryCard source; no_claim=layout
test('main story card header shows the current phase number', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /메인 미션 · \{storyDone \? '완료' : `\$\{Math\.min\(Math\.max\(snapshot\.currentChapter \|\| 1, 1\), 6\)\}\/6`\}/);
  assert.doesNotMatch(source, /currentChapter - 1, 5/);
});

// 6장을 끝내면 메인 미션은 끝: 7막(콘텐츠 스탬프 · 나만의 사업 · 최종 조건) 퀘스트는 없앴다 (2026-11-05)
test('after chapter six the card just says the main story is complete (no 7th act, no business)', async () => {
  const { existsSync } = await import('node:fs');
  const main = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.equal(existsSync(new URL('../src/components/PostStoryMission.jsx', import.meta.url)), false);
  assert.equal(existsSync(new URL('../src/components/BusinessPanel.jsx', import.meta.url)), false);
  assert.doesNotMatch(main, /PostStoryMission|BusinessPanel|postStoryView|7막/);
  assert.match(main, /메인 미션 · \{storyDone \? '완료'/);
  assert.match(main, /\{storyDone \? '메인 스토리 완료!' : mission\.title\}/);
});
