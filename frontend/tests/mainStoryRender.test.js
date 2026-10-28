import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Value: protects=Kimssafy's dialogue renders the repeated mission and all four livelihood states as accessible content; fails_when=the callout or job list is removed/miswired; why_new=mainStory.test.js covers data only, not JSX consumption; seam=none; no_claim=visual contrast and responsive layout (SSR structure only)
test('Kimssafy dialogue renders a readable mission callout and all livelihood jobs', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { default: Dialog } = await vite.ssrLoadModule('/src/components/Dialog.jsx');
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
    assert.match(html, /2단계 · 먹고살기 · 현재 목표/);
    assert.match(html, /먹고살기 2\/4 · 미니게임/);
    assert.match(html, /aria-label="현재 단계 진행 체크리스트"/);
    for (const label of ['배달', '미니게임', '낚시', '농사']) assert.match(html, new RegExp(label));
    assert.match(html, /class="done"/);
    assert.match(html, /class="active"/);
  } finally {
    await vite.close();
  }
});

// Value: protects=phase completion is an unmistakable reward presentation with the next mission and future-content explanation; fails_when=the modal/rewards/next-step copy is removed; why_new=data tests cannot prove the player sees it; seam=none; no_claim=browser animation and focus trapping
test('phase completion renders the treasure, Bell reward, next phase, and content preview', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { PhaseCelebration } = await vite.ssrLoadModule('/src/components/MainStoryCard.jsx');
    const html = renderToStaticMarkup(React.createElement(PhaseCelebration, {
      onClose() {},
      celebration: {
        title: '1단계 · 서울 상경 완료!', message: '김싸피가 계속 안내해 줄게.',
        rewards: ['🗝️ 첫 번째 서울 보물', '🪙 정착 지원금 1,000벨'],
        next: '2단계 · 먹고살기', nextDescription: '배달, 미니게임, 낚시, 농사를 체험하자.',
        unlocks: ['이동·레이싱', '주거·꾸미기'],
      },
    }));

    assert.match(html, /role="dialog"/);
    assert.match(html, /서울 상경 완료/);
    assert.match(html, /첫 번째 서울 보물/);
    assert.match(html, /1,000벨/);
    assert.match(html, /2단계 · 먹고살기/);
    assert.match(html, /aria-expanded="false"/);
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
  assert.match(css, /@media \(max-width:\s*760px\)[\s\S]*?\.main-story-card\s*\{[^}]*max-height:\s*calc\(var\(--hud-height, 100dvh\) - 300px\);/);
  assert.match(css, /@media \(max-width:\s*760px\)[\s\S]*?\.main-story-jobs\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
});

// Value: protects=chat and reaction controls stay visible below the expanded story without covering it; fails_when=chat is hidden or absolutely overlaps the card again; why_new=players need both controls at once; seam=style.css; no_claim=exact pixel gap
test('expanded story panel and chat share the bounded HUD column', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.hud-tl\s*\{[^}]*bottom:[^;}]+;[^}]*display:\s*flex;[^}]*overflow:\s*hidden;/);
  assert.match(css, /#chatBox\s*\{[^}]*position:\s*static;[^}]*margin-top:\s*auto;/);
  assert.doesNotMatch(css, /#hud:has\(\.main-story-card:not\(\.collapsed\)\) #chatBox\s*\{[^}]*display:\s*none;/);
});

// Value: protects=players can collapse the large story panel and reopen it without losing progress; fails_when=the toggle or controlled content relationship is removed; why_new=the panel previously had no dismiss affordance; seam=MainStoryCard.jsx; no_claim=browser animation
test('main story panel exposes an accessible collapse and reopen control', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /aria-expanded=\{!collapsed\}/);
  assert.match(source, /aria-controls="main-story-card-content"/);
  assert.match(source, /collapsed \? '메인 스토리 열기' : '접기'/);
  assert.match(source, /!collapsed && <div id="main-story-card-content">/);
});

// Value: protects=the first story CTA starts navigation to the map's Gangnam Station; fails_when=ARRIVE_GANGNAM calls the NPC-dependent intro flow again; why_new=the old button silently did nothing when Kimssafy was not loaded; seam=none; no_claim=live pathfinding
test('first story guide action targets the map Gangnam Station', async () => {
  const source = await readFile(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(source, /currentStep === 'ARRIVE_GANGNAM'\) return engine\?\.guideMainStoryToGangnamStation\?\.\(\)/);
  assert.doesNotMatch(source, /currentStep === 'ARRIVE_GANGNAM'\) return engine\?\.startMainStory\?\.\(\)/);
});

// Value: protects=admins do not see the player progression card because their content is unrestricted; fails_when=WorldHud renders the card for ADMIN again; why_new=admin completion is synthetic and should not cover QA controls; seam=WorldHud.jsx; no_claim=server role authorization
test('admin HUD omits the main story progression card', async () => {
  const source = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(source, /account\?\.role !== 'ADMIN' && <MainStoryCard/);
});
