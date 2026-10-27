import test from 'node:test';
import assert from 'node:assert/strict';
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
    assert.match(html, /aria-label="먹고살기 네 가지 일거리"/);
    for (const label of ['배달', '미니게임', '낚시', '농사']) assert.match(html, new RegExp(label));
    assert.match(html, /class="done"/);
    assert.match(html, /class="active"/);
  } finally {
    await vite.close();
  }
});
