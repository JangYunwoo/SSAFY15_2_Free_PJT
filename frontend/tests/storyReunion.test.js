import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
// @covers frontend/src/components/StoryRemiConversation.jsx
import { MainStory } from '../src/game/mainStory.js';
import { storyApi } from '../src/api/storyApi.js';
import {
  REUNION_SCRIPT, MEMORY_CHOICES, MEMORY_NONE, openingLines, nickReaction, memoryReaction, reunionBody,
  StoryProfileStore, needsLegacyReunion, profileRows, charCount,
} from '../src/game/storyReunion.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const names = { name: '민수' };

// Value: protects=the reunion talk follows script 1-2 word for word with one fixed reaction per choice and no LLM; fails_when=a line, choice label, reaction or the ⛑ free-text fallback drifts from the script; why_new=S3 adds REUNION_TALK; seam=none; no_claim=visual layout
test('reunion script lines, choices and fixed reactions match main-story-v2-script 1-2', () => {
  assert.deepEqual(openingLines(names), ['야… 민수? 진짜 너야? 와 진짜 오랜만이다!! 하나도 안 변했네 ㅋㅋ', '근데 잠깐, 나 너 뭐라고 불렀더라? 갑자기 기억이 안 나네 ㅋㅋㅋ']);
  assert.equal(nickReaction(null, names), '맞다맞다, 민수! 그냥 이름 불렀지 ㅋㅋ');
  assert.equal(nickReaction('쭈니', names), '아 맞다 쭈니!! 그거였지 ㅋㅋㅋ 오랜만에 부르니까 웃기다');
  assert.equal(REUNION_SCRIPT.nickChoice, '별명 직접 입력 (8자)');
  assert.equal(REUNION_SCRIPT.memoryTextChoice, '직접 입력 (30자)');
  assert.deepEqual(MEMORY_CHOICES.map(([, label]) => label), ['개울에서 물고기 잡기', '해 질 때까지 공 차기', '떡볶이집 도장 깨기', '비밀기지 만들기']);
  assert.equal(memoryReaction({ code: 'CREEK_FISHING' }), 'ㅋㅋㅋ 너 그때 신발 한 짝 떠내려 보냈잖아! 맞지?');
  assert.equal(memoryReaction({ code: 'SOCCER_TILL_DUSK' }), '맞다맞다, 엄마가 밥 먹으라고 부를 때까지 찼지. 너 슛 진짜 셌어');
  assert.equal(memoryReaction({ code: 'TTEOKBOKKI_STAMPS' }), '야 그 도장판 아직 있을걸? 열 개 모으면 한 접시 공짜였는데 ㅋㅋ');
  assert.equal(memoryReaction({ code: 'SECRET_BASE' }), '그 뒷산 비밀기지! 우리 거기다 뭐 묻어 놨던 것 같은데… 기억나?');
  assert.equal(memoryReaction({ text: '연 날리기' }), 'ㅋㅋㅋ 그거 아직도 기억나! 진짜 그땐 그게 세상에서 제일 재밌었지');
  assert.equal(memoryReaction({ code: MEMORY_NONE[0] }), 'ㅋㅋ 너무 많아서 못 고르지? 나도 그래');
  assert.equal(MEMORY_NONE[1], '말 안 할래');
  assert.equal(REUNION_SCRIPT.closing, '하… 진짜 반갑다. 서울섬 처음이지? 내가 다 보여 줄게. 일단 광장부터 한 바퀴 돌자!');
  assert.equal(REUNION_SCRIPT.skip, 'ㅋㅋ 할 얘기 너무 많으니까 걸으면서 하자!');
  assert.equal(REUNION_SCRIPT.skipLabel, '건너뛰기');
  assert.equal(charCount('쭈니👋'), 3);
});

// Value: protects=the request body sends only the chosen answer and skip ignores everything else; fails_when=skip leaks a nickname or memory, or free text loses its trim; why_new=S3 reunion endpoint; seam=none; no_claim=server validation
test('reunion body carries the nickname and one memory answer, or only skip', () => {
  assert.deepEqual(reunionBody({ skip: true, nick: '쭈니', memory: { code: 'SECRET_BASE' } }), { skip: true });
  assert.deepEqual(reunionBody({ nick: null, memory: { code: 'SECRET_BASE' } }), { memoryChoice: 'SECRET_BASE' });
  assert.deepEqual(reunionBody({ nick: ' 쭈 니 ', memory: { text: '  뒷산\n연 날리기 ' } }), { nickname: '쭈 니', memoryText: '뒷산 연 날리기' });
  assert.deepEqual(reunionBody({ memory: { code: 'NONE' } }), { memoryChoice: 'NONE' });
});

// Value: protects=the frontend calls the exact story-profile and reunion endpoints; fails_when=a path or method drifts from StoryProfileController; why_new=S3 adds four calls; seam=fetch; no_claim=CSRF headers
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
    await storyApi.reunion({ skip: true });
    await storyApi.consultRealtor({ reasonChoice: 'FRESH_START' });
  } finally { globalThis.fetch = original; }
  assert.deepEqual(calls, [
    'GET /me/story-profile',
    'PUT /me/story-profile {"hobby":"LOUNGING"}',
    'DELETE /me/story-profile/memory',
    'POST /story/reunion {"skip":true}',
    'POST /story/realtor-consultation {"reasonChoice":"FRESH_START"}',
  ]);
});

test('Mongsil opens the fixed chapter-four consultation before ordinary AI chat', () => {
  assert.match(engineSource, /it\.llm === 'mongsil'.*currentStep === 'CONSULT_REALTOR'/s);
  assert.match(engineSource, /realtorConsultation: \{ name: S\.name \|\| '' \}/);
});

// Value: protects=finishing the reunion advances the story snapshot and Kimssafy calls the player by the chosen nickname in chapter one; fails_when=the store drops the returned snapshot or the {nick} fallback breaks; why_new=S3 personalization; seam=fake api; no_claim=server transition
test('reunion store adopts the next story step and Kimssafy uses {nick} in chapter one', async () => {
  const base = { enabled: true, enrolled: true, kimssafyTutorialEnabled: true, status: 'ACTIVE', currentChapter: 1, assistLevel: 0, completedSteps: [] };
  const story = new MainStory({});
  story.snapshot = { ...base, currentStep: 'REUNION_TALK' };
  const sent = [];
  const api = {
    storyProfile: async () => ({ reunionDone: false }),
    reunion: async (body) => { sent.push(body); return { profile: { nickname: '쭈니', memory: 'SECRET_BASE', reunionDone: true }, mainStory: { ...base, currentStep: 'TOUR_GWANGHWAMUN' } }; },
    updateStoryProfile: async (fields) => ({ nickname: '쭈니', ...fields, reunionDone: true }),
    deleteStoryProfileField: async () => ({ reunionDone: true }),
  };
  const store = new StoryProfileStore(api, story);

  assert.equal((await store.load('p1')).reunionDone, false);
  assert.deepEqual(story.presentation().buttons[0], { action: 'main_story_reunion', label: '옛날 이야기 하자' });
  assert.equal(story.mission().title, '김싸피와 옛날 이야기');
  story.setPlayerName('민수');
  await store.reunion({ nick: '쭈니', memory: { code: 'SECRET_BASE' } });

  assert.deepEqual(sent, [{ nickname: '쭈니', memoryChoice: 'SECRET_BASE' }]);
  assert.equal(story.get().currentStep, 'TOUR_GWANGHWAMUN');
  assert.match(story.presentation().speech, /^쭈니! 우선 나랑 경복궁을 시계방향으로 한 바퀴/);
  // 지금 단계(경복궁 한 바퀴) 앞 칸은 완료 기록이 없어도 끝난 것으로 보인다 (끝낸 칸이 진행 중으로 남지 않게)
  assert.deepEqual(story.mission().checklist.slice(0, 3).map(({ label, done, active }) => [label, done, active]), [['김싸피 만나기', true, false], ['김싸피와 옛날 이야기', true, false], ['경복궁 한 바퀴', false, true]]);

  await store.remove('nickname');
  assert.match(story.presentation().speech, /^민수! 우선 나랑/); // 호칭을 지우면 캐릭터 이름
  story.setPlayerName(null);
  assert.match(story.presentation().speech, /^우선 나랑/);
  story.snapshot = { ...base, currentChapter: 2, currentStep: 'TRY_DELIVERY' };
  story.setNick('쭈니');
  assert.doesNotMatch(story.presentation().speech, /쭈니/); // 1장 밖은 아직 바꾸지 않는다 (S4)
});

// Value: protects=legacy players past the chapter-one start get one optional reunion without being pulled back; fails_when=the modal shows during REUNION_TALK, after reunionDone, while paused, or the checklist leaves REUNION_TALK unfinished for them; why_new=S3 legacy rule; seam=none; no_claim=engine timing
test('legacy reunion modal is offered only once the player is past the chapter-one start', () => {
  const s = (currentChapter, currentStep, extra = {}) => ({ enabled: true, enrolled: true, status: 'ACTIVE', currentChapter, currentStep, ...extra });
  assert.equal(needsLegacyReunion(s(1, 'OPEN_MAP'), { reunionDone: false }), true);
  assert.equal(needsLegacyReunion(s(4, 'BUY_FIRST_HOME'), { reunionDone: false }), true);
  assert.equal(needsLegacyReunion(s(6, 'COMPLETED', { status: 'COMPLETED' }), { reunionDone: false }), true);
  assert.equal(needsLegacyReunion(s(1, 'REUNION_TALK'), { reunionDone: false }), false);
  assert.equal(needsLegacyReunion(s(1, 'ARRIVE_GWANGHWAMUN'), { reunionDone: false }), false);
  assert.equal(needsLegacyReunion(s(3, 'WALKING_CHALLENGE'), { reunionDone: true }), false);
  assert.equal(needsLegacyReunion(s(3, 'WALKING_CHALLENGE', { status: 'PAUSED' }), { reunionDone: false }), false);
  assert.equal(needsLegacyReunion(s(3, 'WALKING_CHALLENGE'), null), false);

  const story = new MainStory({});
  story.snapshot = { ...s(1, 'OPEN_MAP'), completedSteps: [{ stepCode: 'MEET_KIMSSAFY' }, { stepCode: 'TOUR_GWANGHWAMUN' }] };
  const reunion = story.mission().checklist.find((item) => item.code === 'REUNION_TALK');
  assert.equal(reunion.done, true);
  assert.equal(story.mission().checklist.find((item) => item.active).code, 'OPEN_MAP');
});

// Value: protects=talking to Kimssafy at REUNION_TALK opens the fixed reunion window and the card button reopens it; fails_when=engine wiring or the guide label is dropped; why_new=S3 hook; seam=source contract; no_claim=runtime rendering
test('Kimssafy conversation and the mission card open the reunion window', () => {
  assert.match(engineSource, /if \(dialog === opened && reunionPending\(\)\) \{ closeDialog\(\); openReunion\('story'\); return; \}/);
  assert.match(engineSource, /b\.action === 'main_story_reunion'\) \{ closeDialog\(\); openReunion\('story'\); return; \}/);
  const card = readFileSync(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
  assert.match(card, /REUNION_TALK: '김싸피와 옛날 이야기'/);
  assert.match(card, /currentStep === 'REUNION_TALK'\) return engine\?\.openReunion\?\.\('story'\)/);
});

// Value: protects=the reunion window opens with the script greeting, both nickname answers and a skip button, and the legacy window can be closed; fails_when=markup drops a choice or the skip; why_new=S3 dialog; seam=SSR render; no_claim=click flow (covered by pure helpers above)
test('reunion dialog renders the greeting, nickname choices and skip; settings lists story fields with edit and delete', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    (await vite.ssrLoadModule('/src/i18n.js')).i18n.set('ko');
    const { ReunionDialog } = await vite.ssrLoadModule('/src/components/StoryReunion.jsx');
    const html = renderToStaticMarkup(React.createElement(ReunionDialog, { mode: 'story', name: '민수' }));
    assert.match(html, /야… 민수\? 진짜 너야\?/);
    assert.match(html, />민수 그대로</);
    assert.match(html, /✍ 별명 직접 입력 \(8자\)/);
    assert.match(html, />건너뛰기</);
    assert.doesNotMatch(html, /story-reunion-x/);
    const legacy = renderToStaticMarkup(React.createElement(ReunionDialog, { mode: 'legacy', name: '민수' }));
    assert.match(legacy, /aria-label="닫기 \(다시 묻지 않아요\)"/);

    const { RemiDialog } = await vite.ssrLoadModule('/src/components/StoryRemiConversation.jsx');
    const remi = renderToStaticMarkup(React.createElement(RemiDialog, { owner: 'p1' }));
    assert.match(remi, /평소에 어떤 취미/);
    assert.match(remi, />노래하기</);
    assert.match(remi, />나중에</);

    const { ConsultationDialog, REASONS } = await vite.ssrLoadModule('/src/components/StoryRealtorConsultation.jsx');
    const consultation = renderToStaticMarkup(React.createElement(ConsultationDialog));
    const { default: ko } = await vite.ssrLoadModule('/src/i18n/locales/ko.js');
    for (const [, label] of REASONS) assert.match(consultation, new RegExp(`>${ko[label]}<`));
    assert.deepEqual(REASONS.map(([, label]) => ko[label]), ['새 출발', '일', '꿈', '친구 따라', '그냥 궁금해서', '말 안 할래']);
    assert.match(consultation, /✍ 직접 입력/);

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
