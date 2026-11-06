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

// Value: protects=the fixed completion modal receives clicks inside the pointer-disabled game HUD; fails_when=the modal inherits pointer-events:none and its buttons turn into map-drag input; why_new=markup tests cannot detect the CSS hit-testing contract; seam=style.css; no_claim=browser pointer-lock behavior
test('phase completion modal restores pointer input inside the game HUD', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.main-story-celebration\s*\{[^}]*pointer-events:\s*auto;/);
});

// Value: protects=chat remains available independently of the expandable story sidebar; seam=style.css; no_claim=exact pixel gap
test('expanded story panel does not clip the independent chat controls', async () => {
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css.match(/\.hud-tl\s*\{([^}]+)\}/)[1], /overflow:\s*hidden/);
  assert.match(css, /#chatBox\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*18px;/);
  assert.doesNotMatch(css, /#hud:has\(\.main-story-card:not\(\.collapsed\)\) #chatBox\s*\{[^}]*display:\s*none;/);
});

// Value: protects=할 일은 주민 편지 ❗ 하나로 보이고 옛 메인 미션 카드 · 콘텐츠 스탬프 · 재회 창이 HUD 에 돌아오지 않는다; fails_when=WorldHud 가 옛 스토리 창을 다시 그림; why_new=메인 스토리 삭제; seam=WorldHud.jsx; no_claim=서버 진행
test('the HUD shows the quest ! button instead of the old main story card', async () => {
  const source = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(source, /const questBang = !mapBig && !firstTutorial && !casino && <QuestBang engine=\{engine\} \/>;/);
  assert.doesNotMatch(source, /MainStoryCard|ContentPassport|passportOpen|StoryReunion|StoryRemiConversation|StoryRealtorConsultation|hudContentPassport|setInterval/);
  assert.match(source, /<StoryReviewBar inside=\{inside\} mapBig=\{mapBig\} firstTutorial=\{firstTutorial\} \/>/, '관리자 스토리 검토 줄은 그대로');
});

