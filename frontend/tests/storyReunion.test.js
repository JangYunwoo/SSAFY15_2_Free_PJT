import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { storyApi } from '../src/api/storyApi.js';
import { MEMORY_CHOICES, StoryProfileStore, profileRows, charCount, tidy } from '../src/game/storyReunion.js';

// Value: protects=the frontend calls the exact story-profile endpoints; fails_when=a path or method drifts from StoryProfileController; why_new=S3 adds the calls; seam=fetch; no_claim=CSRF headers
test('story profile API paths match the server controller', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(`${init.method} ${String(url).replace(/^.*\/api\/v1/, '')}${init.body ? ` ${init.body}` : ''}`);
    return { ok: true, status: 200, text: async () => '{}', headers: { get: () => null }, blob: async () => null };
  };
  try {
    await storyApi.storyProfile();
    await storyApi.updateStoryProfile({ hobby: 'LOUNGING' });
    await storyApi.deleteStoryProfileField('memory');
  } finally { globalThis.fetch = original; }
  assert.deepEqual(calls, [
    'GET /me/story-profile',
    'PUT /me/story-profile {"hobby":"LOUNGING"}',
    'DELETE /me/story-profile/memory',
  ]);
});

// Value: protects=the phone '내 이야기' store loads once per owner, edits and deletes fields, and ignores answers for a previous owner; fails_when=a stale owner's profile shows or edits are dropped; why_new=story reunion removed, profile kept; seam=fake api; no_claim=server validation
test('story profile store loads per owner and applies edits', async () => {
  let loads = 0;
  const api = {
    storyProfile: async () => { loads += 1; return { nickname: '쭈니', reunionDone: true }; },
    updateStoryProfile: async (fields) => ({ nickname: '쭈니', ...fields, reunionDone: true }),
    deleteStoryProfileField: async () => ({ reunionDone: true }),
  };
  const store = new StoryProfileStore(api);
  assert.equal(await store.load(null), null);
  assert.equal((await store.load('p1')).nickname, '쭈니');
  await store.load('p1');
  assert.equal(loads, 1, '같은 주인은 한 번만 불러옴');
  assert.equal((await store.update('hobby', '산책')).hobby, '산책');
  assert.equal((await store.remove('nickname')).nickname, undefined);
  assert.equal(store.adopt({ nickname: '남' }, 'other'), store.get(), '다른 주인의 답은 무시');
  assert.equal(charCount('쭈니👋'), 3);
  assert.equal(tidy('  뒷산\n연 날리기 '), '뒷산 연 날리기');
  assert.deepEqual(MEMORY_CHOICES.map(([, label]) => label), ['개울에서 물고기 잡기', '해 질 때까지 공 차기', '떡볶이집 도장 깨기', '비밀기지 만들기']);
});

// Value: protects=the phone settings list story fields with edit and delete and hides internal flags; fails_when=markup drops a field label, option text or edit/delete control; why_new=S3 settings; seam=SSR render; no_claim=click flow
test('settings list story fields with edit and delete', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const { StoryProfileList } = await vite.ssrLoadModule('/src/components/Phone.jsx');
    const profile = { nickname: '쭈니', memory: 'SECRET_BASE', mbti: 'ENFP', reunionDone: true };
    const store = { subscribe: () => () => {}, get: () => profile, load: async () => profile };
    const settings = renderToStaticMarkup(React.createElement(StoryProfileList, { owner: 'p1', store }));
    assert.match(settings, /내 이야기/);
    assert.match(settings, /김싸피가 부르는 호칭<\/b><span>쭈니/);
    assert.match(settings, /어릴 적 추억<\/b><span>비밀기지 만들기/);
    assert.match(settings, /aria-label="MBTI 고치기"/);
    assert.match(settings, /aria-label="어릴 적 추억 지우기"/);
    assert.doesNotMatch(settings, /reunionDone/);
  } finally {
    await vite.close();
  }
  assert.deepEqual(profileRows({ dreamMood: 'STRUGGLING', reunionDone: true }).map((r) => r.text), ['고생 중']);
});
