import test from 'node:test';
import assert from 'node:assert/strict';
import { StoryQuests, questState, remaining, npcTopic } from '../src/game/storyQuest.js';
import { questApi } from '../src/api/questApi.js';
import { authApi } from '../src/api/authApi.js';
import { ui } from '../src/game/ui.js';

const cp = (code, x, z, extra = {}) => ({ code, label: `${code} 안내판`, position: { x, z }, radius: 3, nightOnly: false, ...extra });
const npc = (code) => ({ code, name: code === 'A' ? '해치 안내원' : '물결', position: { x: 0, z: 0 } });
const Q1 = { code: 'S1', title: '첫 산책', repeatType: 'ONCE', rewardCoins: 30, objectiveConfig: { type: 'VISIT', targetCount: 2 }, npc: npc('A'),
  prerequisiteCode: null, checkpoints: [cp('G', 10, 0), cp('H', 20, 0)], dialog: { offer: ['부탁해'], progress: ['다녀와'], complete: ['고마워'] } };
const Q2 = { ...Q1, code: 'S2', title: '대문', prerequisiteCode: 'S1', checkpoints: [cp('N', 0, 30, { nightOnly: true })] };
const H1 = { ...Q1, code: 'H1', title: '여의도', npc: npc('B'), prerequisiteCode: 'S1' };
const run = (code, status, reached = [], extra = {}) => ({ questRunId: `${code}-${status}`, questCode: code, status, currentCount: reached.length, targetCount: 2, rewardCoins: 30, reachedCheckpoints: reached, ...extra });

test('questState: 선행 잠금 → 열림 → 진행 → 완료(한 번만)', () => {
  assert.equal(questState(Q2, []).state, 'locked');
  assert.equal(questState(Q2, []).prerequisite, 'S1');
  assert.equal(questState(Q1, []).state, 'open');
  assert.equal(questState(Q1, [run('S1', 'IN_PROGRESS', ['G'])]).state, 'active');
  assert.equal(questState(Q1, [run('S1', 'READY_TO_CLAIM', ['G', 'H'])]).state, 'ready');
  assert.equal(questState(Q1, [run('S1', 'CLAIMED', ['G', 'H'])]).state, 'done');
  assert.equal(questState(Q2, [run('S1', 'CLAIMED')]).state, 'open');
  // 선행 퀘스트가 진행 중이기만 해서는 열리지 않는다
  assert.equal(questState(Q2, [run('S1', 'READY_TO_CLAIM')]).state, 'locked');
  // 여러 번 하는 퀘스트는 끝낸 뒤에도 다시 받을 수 있다
  assert.equal(questState({ ...Q1, repeatType: 'UNLIMITED' }, [run('S1', 'CLAIMED')]).state, 'open');
});

test('remaining·npcTopic: 서버 기록 기준으로 남은 곳과 NPC 대화 주제를 고른다', () => {
  assert.deepEqual(remaining(Q1, run('S1', 'IN_PROGRESS', ['G'])).map((c) => c.code), ['H']);
  const quests = [Q1, Q2, H1];
  assert.equal(npcTopic('A', quests, []).quest.code, 'S1');
  assert.equal(npcTopic('B', quests, []).state, 'locked');
  assert.equal(npcTopic('A', quests, [run('S1', 'READY_TO_CLAIM', ['G', 'H'])]).state, 'ready');
  assert.equal(npcTopic('A', quests, [run('S1', 'CLAIMED')]).quest.code, 'S2');
  assert.equal(npcTopic('A', quests, [run('S1', 'CLAIMED'), run('S2', 'CLAIMED')]).state, 'finished');
  assert.equal(npcTopic('Z', quests, []), null);
});

test('daily eligibility uses the server period and repeat quests honour the daily cap', () => {
  const daily = { ...Q1, repeatType: 'DAILY', periodStart: '2026-10-21T20:00:00Z' };
  const yesterday = run('S1', 'CLAIMED', [], { acceptedAt: '2026-10-20T21:00:00Z' });
  assert.equal(questState(daily, [yesterday]).state, 'open');
  const today = run('S1', 'CLAIMED', [], { acceptedAt: '2026-10-21T20:00:00.001Z' });
  assert.equal(questState(daily, [yesterday, today]).state, 'done');
  assert.equal(questState({ ...daily, dailyAvailable: false }, []).state, 'unavailable');
  assert.equal(questState({ ...daily, dailyAvailable: false }, [run('S1','IN_PROGRESS',[],{acceptedAt:'2026-10-21T20:00:01Z'})]).state, 'active');
  const repeat = { ...daily, repeatType: 'UNLIMITED', objectiveConfig: { ...daily.objectiveConfig, dailyLimit: 5 } };
  assert.equal(questState(repeat, Array.from({ length: 5 }, () => today)).state, 'done');
  assert.equal(questState(repeat, [today]).state, 'open');
});

const controller = () => Object.assign(Object.create(StoryQuests.prototype), {
  generation: 1, owner: 'P', ready: true, busy: false, refreshFlight: null, quests: [Q1, Q2, H1], runs: [],
  cool: new Map(), npcs: new Map(), beacons: [], sent: new Map(), publish() {}, syncBeacons() {},
});

test('HUD summaries include every accepted quest, put rewards first and clear on logout', () => {
  const q = controller();
  q.runs = [run('S1', 'IN_PROGRESS', ['G']), run('S2', 'CLAIMED'), run('H1', 'READY_TO_CLAIM', ['G', 'H'])];
  StoryQuests.prototype.publish.call(q);
  assert.deepEqual(ui.get().storyQuests.map((s) => s.code), ['H1', 'S1']);
  assert.equal(ui.get().storyQuests[1].next, 'H 안내판');
  assert.match(ui.get().storyQuests[0].next, /물결.*보상/);
  q.owner = null;
  StoryQuests.prototype.publish.call(q);
  assert.deepEqual(ui.get().storyQuests, []);
  assert.equal(ui.get().storyQuest, null);
});

test('talk: 잠김·제안·진행·보상 대사가 서버 데이터에서 나온다', () => {
  const q = controller();
  const it = { npcCode: 'A', giver: '해치 안내원', tag: '#000' };
  const offer = q.talk(it);
  assert.deepEqual(offer.choices, ['할게요!', '다음에']);
  assert.ok(offer.lines.some((l) => l.includes('30냥')));
  const locked = q.talk({ ...it, npcCode: 'B', giver: '물결' });
  assert.ok(locked.lines.join('\n').includes("해치 안내원의 '첫 산책'"));
  q.runs = [run('S1', 'IN_PROGRESS', ['G'])];
  assert.ok(q.talk(it).lines.join('\n').includes('H 안내판'));
  q.runs = [run('S1', 'READY_TO_CLAIM', ['G', 'H'])];
  assert.equal(typeof q.talk(it).after, 'function');
  q.busy = true; // 보상 요청 중 다시 말 걸기 → 완료 대사·보상 요청을 되풀이하지 않음
  assert.equal(q.talk(it).after, undefined);
  q.busy = false; q.owner = null;
  assert.ok(q.talk(it).lines[0].includes('회원'));
});

test('update: 반경 안에서만 도착을 한 번 보내고, 밤 전용 지점은 낮에 보내지 않는다', async () => {
  const q = controller(), sent = [];
  q.runs = [run('S1', 'IN_PROGRESS'), run('S2', 'ACCEPTED', [], { targetCount: 1 })];
  q.quests = [Q1, { ...Q2, prerequisiteCode: null }];
  q.actions = { key: (a) => `k:${a}`, done() {} };
  authApi.me = async () => ({ player: { id: 'P' } });
  questApi.myQuestRuns = async () => q.runs;
  questApi.arrive = async (runId, code, pos, key) => { sent.push({ runId, code, pos, key }); return { questRun: { ...run('S1', 'IN_PROGRESS', [code]), questRunId: runId } }; };
  globalThis.performance ??= { now: () => Date.now() };
  q.update(0.016, 1, { x: 50, z: 50 }, false);
  assert.equal(sent.length, 0);
  q.update(0.016, 1, { x: 0, z: 30 }, false); // 밤 전용 지점, 낮
  assert.equal(sent.length, 0);
  q.update(0.016, 1, { x: 10.5, z: 0.4 }, false);
  await new Promise(setImmediate); await new Promise(setImmediate);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { runId: 'S1-IN_PROGRESS', code: 'G', pos: { x: 10.5, z: 0.4 }, key: 'k:arrive:S1-IN_PROGRESS:G' });
  assert.deepEqual(q.runs.find((r) => r.questCode === 'S1').reachedCheckpoints, ['G']);
  q.update(0.016, 2, { x: 10.5, z: 0.4 }, false); // 이미 기록한 곳은 다시 보내지 않음
  await new Promise(setImmediate);
  assert.equal(sent.length, 1);
});

test('stop: 계정이 바뀌면 늦게 온 도착 응답을 버린다', async () => {
  const q = controller(); let release;
  q.runs = [run('S1', 'IN_PROGRESS')];
  q.actions = { key: () => 'k', done() { throw new Error('old key cleared'); } };
  authApi.me = async () => ({ player: { id: 'P' } });
  questApi.arrive = () => new Promise((r) => { release = r; });
  const pending = q.arrive(q.runs[0], Q1.checkpoints[0], { x: 10, z: 0 });
  await new Promise(setImmediate);
  q.generation++; q.owner = 'Other'; q.runs = [];
  release({ questRun: run('S1', 'READY_TO_CLAIM') });
  await pending;
  assert.deepEqual(q.runs, []);
});
