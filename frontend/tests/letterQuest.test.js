import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  itemToOpen, questItems, unseenItems,
  IDLE_EXTRA_SECONDS, NEXT_WALK_SECONDS, createLetterQuest, letterDue, mongsilIntroLines, newlyDone, pickWalkSeconds, runLetterAction,
} from '../src/game/letterQuest.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const hudSource = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
const mailSource = readFileSync(new URL('../src/components/PhoneMail.jsx', import.meta.url), 'utf8');

// 새 퀘스트 1차: 편지는 한 번에 하나 · 끝내고 30~60초 돌아다니면 다음 · 오래 안 하면 하나 더(최대 2통)
test('letter timing: walk 30-60s after the last letter is done, one extra after 10 idle minutes, never above the cap', () => {
  assert.deepEqual(NEXT_WALK_SECONDS, [30, 60]);
  assert.equal(pickWalkSeconds(() => 0), 30);
  assert.equal(pickWalkSeconds(() => 1), 60);
  const base = { open: 0, max: 2, remaining: 5, need: 40, idle: 0 };
  assert.equal(letterDue({ ...base, moved: 39 }), false);
  assert.equal(letterDue({ ...base, moved: 40 }), true);
  assert.equal(letterDue({ ...base, open: 1, moved: 999, idle: IDLE_EXTRA_SECONDS - 1 }), false, '열린 편지가 있으면 걷기만으로는 안 옴');
  assert.equal(letterDue({ ...base, open: 1, moved: 0, idle: IDLE_EXTRA_SECONDS }), true, '10분 동안 새 편지가 없으면 하나 더');
  assert.equal(letterDue({ ...base, open: 2, moved: 999, idle: 99999 }), false, '최대 2통');
  assert.equal(letterDue({ ...base, remaining: 0, moved: 999 }), false, '다 보냈으면 없음');
});

test('the letter clock asks the server for the next letter and pops a reward card when one is done', async () => {
  const calls = [];
  const done = [];
  let open = { letters: [{ code: 'LICENSE', title: '박문기의 편지', done: false }], open: 1, max: 2, remaining: 1 };
  const api = {
    list: async () => { calls.push('list'); return open; },
    next: async () => { calls.push('next'); return { letters: [], open: 0, max: 2, remaining: 2, sent: null }; },
  };
  const q = createLetterQuest({ api, random: () => 0, onDone: (l) => done.push(l.code) });
  q.tick(100, true);
  assert.deepEqual(calls, [], '시작 전에는 아무것도 안 함');
  q.start();
  await q.refresh();
  assert.equal(q.get().open, 1);
  q.tick(100, true);
  assert.equal(calls.includes('next'), false, '열린 편지가 있으면 걸어도 안 부름');
  open = { letters: [{ code: 'LICENSE', title: '박문기의 편지', done: true }], open: 0, max: 2, remaining: 1 };
  await q.refresh();
  assert.deepEqual(done, ['LICENSE'], '끝난 편지는 한 번 보상 팝업');
  await q.refresh();
  assert.deepEqual(done, ['LICENSE'], '두 번 띄우지 않음');
  q.tick(29, true);
  assert.equal(calls.includes('next'), false);
  q.tick(1, true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.filter((c) => c === 'next').length, 1, '30초 돌아다니면 다음 편지');
});

test('letter clock: a brand-new resident gets the first letters right away, open letters are checked every 8s and pay coins', async () => {
  const calls = [];
  const done = [];
  const coins = [];
  let server = { letters: [], open: 0, max: 3, remaining: 4 };
  const starters = [
    { code: 'GOLDEN_STRAWBERRY', task: '황금딸기 수확하기', reward: 100, done: false },
    { code: 'NIGHT_VIEW', task: '서울 야경 보기', reward: 100, done: false },
    { code: 'LICENSE', task: '면허 발급받기', reward: 100, done: false },
  ];
  const api = {
    list: async () => { calls.push('list'); return server; },
    next: async () => { calls.push('next'); server = { letters: starters, open: 3, max: 3, remaining: 1, sent: starters.map((l) => l.code) }; return server; },
  };
  const q = createLetterQuest({ api, random: () => 0, onDone: (l) => done.push(l), onCoins: (b) => coins.push(b) });
  q.start();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, ['list', 'next'], '처음이면 걷지 않아도 바로 첫 편지들');
  assert.equal(q.get().open, 3);
  server = { letters: starters.map((l) => (l.code === 'LICENSE' ? { ...l, done: true } : l)), open: 2, max: 3, remaining: 1, coinBalance: 100 };
  q.tick(7, false);
  assert.equal(calls.length, 2);
  q.tick(1, false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.at(-1), 'list', '8초마다 끝났는지 확인 (가만히 있어도)');
  assert.deepEqual(done.map((l) => [l.code, l.reward]), [['LICENSE', 100]], '끝낸 편지 → 100냥 팝업');
  assert.deepEqual(coins, [100], '서버가 알려 준 잔액으로');
});

test('engine: finished letters use the old quest-complete popup with the coin reward', () => {
  assert.match(engineSource, /questCompleted\(\{ icon: '💌', kicker: 'LETTER', heading: '부탁 완료!', title: letter\.task \|\| letter\.title, coins: letter\.reward \|\| 0 \}\)/);
  assert.match(engineSource, /onCoins: \(balance\) => save\.setCoins\(balance\)/);
  assert.match(engineSource, /kind === 'namsan'\) \{/, '냥시장 편지 [가 보기] → 남산타워 입구');
});

test('Mongsil greets the new resident by name and points to fishing, farming and the real estate office', () => {
  const lines = mongsilIntroLines('다영캉');
  assert.equal(lines[0], '어머 너가 다영캉이구나~ 서울섬에 온 걸 환영해!');
  assert.match(lines.join(' '), /낚시하고 농사를 지으면/);
  assert.match(lines.join(' '), /동글서울 부동산으로 와/);
  assert.doesNotMatch(lines.join(' '), /은행|대출/);
  assert.equal(lines.at(-1), '그럼 행운을 빌어.');
  assert.match(mongsilIntroLines('')[0], /새 주민이구나/);
});

test('letter actions: license opens the license test guide, others use the story guide', () => {
  const log = [];
  const engine = { licenseTest: () => log.push('license'), guideMainStoryJob: (k) => log.push(k) };
  runLetterAction(engine, 'license');
  runLetterAction(engine, 'garage_draw');
  runLetterAction(engine, null);
  assert.deepEqual(log, ['license', 'garage_draw']);
});

test('newlyDone only reports letters that were open before', () => {
  assert.deepEqual(newlyDone([{ code: 'A', done: false }, { code: 'B', done: true }], [{ code: 'A', done: true }, { code: 'B', done: true }]).map((l) => l.code), ['A']);
});

test('wiring: tutorial end starts Mongsil, HUD shows the letter card, phone mail has a go button for letters', () => {
  const finish = engineSource.slice(engineSource.indexOf('function finishFirstTutorial('), engineSource.indexOf('// 💌 새 퀘스트 1차: 몽실 사장 인트로'));
  assert.match(finish, /startMongsilIntro\(\)/);
  assert.doesNotMatch(finish, /startMainStoryIntro\(true\)/);
  assert.match(engineSource, /letterQuest\.tick\(Math\.min\(\(nowT - letterTickAt\) \/ 1000, 1\), mode === 'world' && motion\.moving\)/, '실제 경과 시간으로 잼');
  assert.match(engineSource, /openDialog\(\{ name: m\.def\.name, tag: m\.def\.tag, lines: mongsilIntroLines\(S\.name\), after:/);
  assert.match(hudSource, /<QuestBang engine=\{engine\} \/>/);
  assert.doesNotMatch(hudSource, /LetterQuestCard|BankFlyer/);
  assert.match(engineSource, /'FLOWER_GIFT', 'BEST_FRIEND', 'NPC_LETTER'\]\.includes\(m\.mail\.kind\)/, '주민 편지는 오른쪽 위 메일 알림 대신 ❗');
  assert.doesNotMatch(hudSource, /MainStoryCard/); // 옛 미션 카드 · 콘텐츠 스탬프 창은 없음
  assert.match(mailSource, /NPC_LETTER: \{ icon: '💌'/);
  assert.match(mailSource, /NPC_LETTER: \{ label: \(t\) => t\('mailGoLetter'\), run: \(e, m\) => e\.fromPhone\(\(\) => e\.runLetterAction\(m\.data\?\.action\)\) \}/);
});

// ❗ (QuestBang): 안 끝낸 편지 · 안 본 것이 있으면 번쩍 · 누르면 안 본 것 중 먼저 온 것부터 (은행 전단지는 뺌 · 나중에 따로)
test('quest ! queue: open letters only, unseen first, otherwise the latest', () => {
  const letters = [{ code: 'LICENSE', done: false }, { code: 'NEW_CAR', done: false }, { code: 'OLD', done: true }];
  const items = questItems(letters);
  assert.deepEqual(items.map((i) => i.code), ['LICENSE', 'NEW_CAR']);
  assert.deepEqual(unseenItems(items, ['LICENSE']).map((i) => i.code), ['NEW_CAR']);
  assert.equal(itemToOpen(items, []).code, 'LICENSE');
  assert.equal(itemToOpen(items, ['LICENSE', 'NEW_CAR']).code, 'NEW_CAR', '다 봤으면 가장 최근 것');
  assert.equal(itemToOpen([], []), null);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(engine, /BANK_FLYER|bankFlyer/, '은행 전단지 안 옴');
});

// ❗ 를 누르면 '도움이 필요해!' 목록 (얼굴 + 짧은 할 일 · 스크롤) → 슬롯을 누르면 편지 · 버그 신고 단추와 안 겹치게 그 아래
test('quest ! opens a "도움이 필요해!" list of faces and short tasks; a slot opens the letter', async () => {
  const bang = readFileSync(new URL('../src/components/QuestBang.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(bang, /'도움이 필요해!'/);
  assert.match(bang, /<Face face=\{it\.face\} size=\{44\} \/>\s*<span className="quest-help-task">\{it\.task \|\| it\.title\}<\/span>/);
  assert.match(bang, /onClick=\{\(\) => setPanel\(\{ fresh: panel\.fresh, letter: it \}\)\}/);
  assert.match(bang, /<p>\{letter\.body\}<\/p>/);
  assert.match(css, /\.quest-help-list \{[^}]*overflow-y: auto;/, '길면 스크롤');
  assert.match(css, /\.quest-bang \{[^}]*position: fixed; right: 16px; top: calc\(48% \+ 64px\);/, '버그 신고 단추(top 48%) 아래');
  assert.match(css, /\.beta-feedback-button \{[^}]*top: 48%;/);
  const senders = readFileSync(new URL('../src/game/letterSenders.js', import.meta.url), 'utf8');
  assert.match(senders, /examiner: \(\) => EXAMINER_DEF\.look/);
  assert.match(senders, /farmer: \(\) => FARMER\.look/, '황금딸기 편지 = 농부 보리 얼굴');
  assert.match(senders, /mayor: \(\) => MAYOR_LOOK/, '야경 편지 = 냥시장 얼굴');
  assert.match(senders, /cardealer: \(\) => SHOP_INFO\.cardealer\?\.keeper\?\.look/);
  assert.match(senders, /bank: \(\) => SHOP_INFO\.bank\?\.keeper\?\.look/);
  assert.match(bang, /look \? <Portrait look=\{look\} size=\{size\} \/> : '💌'/, '모르는 얼굴은 💌');
});

// 첫 튜토리얼 동안엔 오른쪽 위 메일 알림(생활 정착 지원금 …)을 안 띄움 — [넘기기] 단추를 가림 · 메일은 폰에 그대로
test('first tutorial: no mail popups while it runs', () => {
  const popups = readFileSync(new URL('../src/components/MailPopups.jsx', import.meta.url), 'utf8');
  assert.match(popups, /if \(!popups\.length \|\| firstTutorial\) return null;/);
  assert.match(engineSource, /if \(!firstTut && !lottoWin && !m\.mail\.kind\?\.startsWith\('FRIEND_'\)/);
  const start = engineSource.slice(engineSource.indexOf('function startFirstTutorial('), engineSource.indexOf('function startFirstTutorial(') + 900);
  assert.match(start, /ui\.set\(\{ mailPopups: \[\] \}\)/);
});

// 몽실 사장: 내 옆에 서서 말하고, 대화가 끝나야 돌아감 (없는 따라가기 이름이면 바로 집으로 가 버려 대화가 꺼졌음)
test('Mongsil stands beside the player for the whole intro and leaves only after it', () => {
  const intro = engineSource.slice(engineSource.indexOf('async function startMongsilIntro('), engineSource.indexOf('// ---------- React가 부르는 함수들'));
  assert.match(intro, /walker\.summon\('__main_story_player__'/);
  assert.doesNotMatch(intro, /__quest_intro__/);
  assert.match(engineSource, /id === '__main_story_player__' \? player\?\.position/, '따라갈 이름이 내 캐릭터로 풀림');
  assert.ok(intro.indexOf('walker.stage(') < intro.indexOf('openDialog('), '대화 전에 그 자리에 세움');
  assert.match(intro, /after: \(\) => \{\s*finished = true;\s*prefs\.set\(QUEST_INTRO_KEY, true\);\s*leave\(\);/);
  assert.match(intro, /const leave = \(\) => \{ clearInterval\(watch\); m\.npc\.walker\.goHome\(\); mongsilIntroBusy = false; \};/);
  assert.match(intro, /if \(!finished && !dialog\) leave\(\);/);
});

// 옛 김싸피 메인 스토리(경복궁 한 바퀴 …)는 지움: 따라오지 않고, 말을 걸어도 다른 주민처럼 대화만 함
test('old Kim-SSAFY main story is gone: no following, no story talk', () => {
  assert.doesNotMatch(engineSource, /MAIN_STORY_RETIRED|personalStoryNpc|updateMainStoryJourney|startMainStoryIntro|mainStory\.presentation/);
  assert.doesNotMatch(engineSource, /rangi[^\n]*walker\.(summon|keepFollowing)/, '김싸피는 따라오지 않음');
});

// 첫 편지 물고기(파도) · 야경 완료는 전망대에서 '내려온 뒤'
test('night view finishes only after coming down from the tower; Pado sends the fishing letter', async () => {
  const tour = engineSource.slice(engineSource.indexOf('async function endTour('), engineSource.indexOf('// ---------- 시계: 실제 7초 = 게임 10분'));
  assert.ok(tour.indexOf("ui.set({ touring: false })") < tour.indexOf('letterQuest.nightView()'), '내려온 다음에 서버에 알림');
  assert.match(tour, /r\?\.reason === 'NOT_EVENING'/);
  assert.doesNotMatch(tour, /해치 안내원/);
  const calls = [];
  const done = [];
  const night = { code: 'NIGHT_VIEW', task: '서울 야경 보기', reward: 100, done: false };
  const q = createLetterQuest({
    api: {
      list: async () => ({ letters: [night], open: 1, max: 3, remaining: 2 }),
      next: async () => null,
      nightView: async () => { calls.push('night'); return { letters: [{ ...night, done: true }], open: 0, max: 3, remaining: 2, seen: true, coinBalance: 100 }; },
    },
    onDone: (l) => done.push(l.code),
  });
  q.start();
  await new Promise((r) => setTimeout(r, 0));
  const r = await q.nightView();
  assert.equal(r.seen, true);
  assert.deepEqual(done, ['NIGHT_VIEW']);
  const senders = readFileSync(new URL('../src/game/letterSenders.js', import.meta.url), 'utf8');
  assert.match(senders, /pado: \(\) => PADO_LOOK/);
  assert.match(readFileSync(new URL('../src/api/letterApi.js', import.meta.url), 'utf8'), /\/me\/letters\/night-view/);
});

// Value: protects=편지 한 장의 보상 칸과 초록 길 안내 단추가 같은 높이 · 너비로 한 줄에 서고 단추엔 이모지 없이 '길 안내'; fails_when=단추 문구 · 이모지가 돌아오거나 두 칸 크기가 따로 놂; why_new=단추 크기 불일치 신고; seam=QuestBang.jsx/style.css; no_claim=픽셀 크기
test('letter reward and the green guide button share one row with the same size', () => {
  const bang = readFileSync(new URL('../src/components/QuestBang.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(bang, /<div className="quest-help-actions">[\s\S]*?className="quest-help-reward"[\s\S]*?className="btn green quest-help-go"[\s\S]*?>길 안내<\/button>/);
  assert.doesNotMatch(bang, /📍|가 보기/);
  assert.match(css, /\.quest-help-actions > \.quest-help-reward, \.quest-help-actions > \.quest-help-go \{[^}]*height: 44px; margin: 0;[^}]*font-size: 15px;/);
  assert.doesNotMatch(css, /\.quest-help-go[^{]*\{[^}]*min-width/, '초록 단추는 글자 길이만큼');
});
