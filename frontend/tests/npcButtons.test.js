import test from 'node:test';
import assert from 'node:assert/strict';
import { NPC_ROW, npcRow, npcHint, statusStale, soonText, minutesLeft } from '../src/game/npcButtons.js';

const NOW = 1_000_000;
const ok = { state: 'ok' };
const sleepy = { state: 'soon', until: NOW + 125_000, clock: '05:00', when: '아침 5시', doing: 'sleep', note: 'refuse.sleepy', speech: '지금은 눈이 안 떠져. 아침 다섯 시쯤 일어나면 그때 같이 가자.' };
const resting = { state: 'no', doing: 'work', note: 'button.resting', speech: '오늘은 목이 좀 쉬어서 짧게만 얘기할게. 같이 다니는 건 다음에!' };

test('button row keeps its four places in every state (GPU off too)', () => {
  for (const status of [null, { buttons: { go_walk: ok, follow: ok, play: ok } }, { buttons: { go_walk: resting, follow: resting, play: resting } },
    { buttons: { go_walk: sleepy, follow: sleepy, play: sleepy } }]) {
    const row = npcRow(status, NOW);
    assert.equal(row.length, NPC_ROW.length);
    assert.equal(row.at(-1).action, 'end');
    assert.ok(!row.at(-1).disabled, '[잘 있어] 는 언제나 됨');
  }
  assert.deepEqual(npcRow({ buttons: { go_walk: ok, follow: ok, play: ok } }, NOW), NPC_ROW);
  assert.ok(npcRow(null, NOW).slice(0, 3).every((b) => b.disabled), '아직 모르면 회색 자리만');
});

test('sleeping resident: grey buttons show the island time and real minutes, [같이 가자] becomes a promise', () => {
  const row = npcRow({ buttons: { go_walk: sleepy, follow: sleepy, play: sleepy } }, NOW);
  assert.deepEqual(row[0], { action: 'promises', label: '🤙 약속 잡기 ▸' });
  assert.equal(row[1].label, '따라와 💤 아침 5시부터 (약 3분)');
  assert.ok(row[1].disabled && row[2].disabled);
  assert.equal(soonText(sleepy, NOW), '💤 아침 5시부터 (약 3분)');
  assert.equal(minutesLeft(NOW + 10_000, NOW), 1);
  assert.match(npcHint({ buttons: { go_walk: sleepy } }, NOW), /^💤 아침 5시부터 \(약 3분\) · 지금은 눈이 안 떠져/);
});

test('GPU resting: grey buttons + the resident line under the row', () => {
  const status = { mode: 'rest', buttons: { go_walk: resting, go_ride: resting, follow: resting, play: resting } };
  assert.ok(npcRow(status, NOW).slice(0, 3).every((b) => b.disabled));
  assert.equal(npcHint(status, NOW), resting.speech);
  assert.equal(npcHint({ buttons: { go_walk: ok, follow: ok, play: ok } }, NOW), '');
});

test('a promise is shown under the row and the status goes stale when the time comes', () => {
  const status = { buttons: { go_walk: sleepy }, promise: { action: 'go_walk', place: 'gyeongbok', at: NOW + 60_000, when: '아침 5시' } };
  assert.equal(npcHint(status, NOW), '🤙 아침 5시에 같이 가기로 약속했어요 (약 1분 뒤)');
  assert.equal(statusStale(status, NOW), false);
  assert.equal(statusStale(status, NOW + 60_000), true);
  assert.equal(statusStale({ buttons: { go_walk: sleepy } }, sleepy.until + 1), true);
  assert.equal(statusStale(null, NOW), false);
});

// ---- 11단계: 부탁 단추 · 부탁 한 줄 · 토스트 · AI 고지 ----
import { npcRequestChip, ACCEPT_CHIP, requestHint, requestToast, firstAiNotice, resetAiNoticeForTest, AI_NOTICE, AI_NOTICE_KEY } from '../src/game/npcButtons.js';

test('request chip: [부탁 있어?] by default, hand-over for deliveries, done when ready', () => {
  assert.deepEqual(npcRequestChip(null), { action: 'request', label: '🙋 부탁 있어?' });
  assert.deepEqual(npcRequestChip({ state: 'new' }), { action: 'request', label: '🙋 부탁 있어?' });
  assert.deepEqual(npcRequestChip({ state: 'gift' }), { action: 'request', label: '🙋 부탁 있어?' }, '선물은 눌러 봐야 앎');
  assert.equal(npcRequestChip({ state: 'open', kind: 'tell', label: '💬 몽실 사장에게 말 전하기' }).label, '🙋 부탁 있어?');
  assert.equal(npcRequestChip({ state: 'open', kind: 'deliver', item: '상추' }).label, '🎁 상추 건네기');
  assert.equal(npcRequestChip({ state: 'ready', kind: 'tell' }).label, '✅ 부탁 다 했어!');
  assert.equal(requestHint({ state: 'open', label: '💬 몽실 사장에게 말 전하기' }), '📝 부탁: 💬 몽실 사장에게 말 전하기');
  assert.match(requestHint({ state: 'ready', label: '🚶 경복궁까지 같이 가기' }), /했어요! 알려 주면 끝$/);
  assert.equal(requestHint({ state: 'done', label: 'x' }), '');
  assert.equal(requestHint(null), '');
});

test('request toast shows server amounts as they are', () => {
  assert.equal(requestToast({ state: 'done', bells: 120 }), '🙋 부탁 끝! +120냥 · 친밀도가 올랐어요');
  assert.match(requestToast({ state: 'done', bells: 0 }), /오늘 받을 냥은 다 받았어요/);
  assert.match(requestToast({ state: 'gift', label: '🎁 나무 의자' }), /^🎁 나무 의자을\(를\) 받았어요/);
  assert.equal(requestToast({ state: 'asked', label: '🎁 상추 1개 가져다주기', bells: 100 }), '📝 새 부탁: 🎁 상추 1개 가져다주기 (100냥)');
  assert.equal(requestToast({ state: 'none' }), '');
});

test('AI notice (draft) shows once: remembered in storage, once per tab when storage is blocked', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  resetAiNoticeForTest();
  assert.equal(firstAiNotice(storage), true);
  assert.equal(store.get(AI_NOTICE_KEY), '1');
  assert.equal(firstAiNotice(storage), false, '같은 탭 두 번째');
  resetAiNoticeForTest();
  assert.equal(firstAiNotice(storage), false, '다음 탭이어도 이미 봤음');
  resetAiNoticeForTest();
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(firstAiNotice(blocked), true);
  assert.equal(firstAiNotice(blocked), false);
  assert.match(AI_NOTICE, /생성형 AI/);
});

test('accept chip: closes the dialog after a new request', () => {
  assert.deepEqual(ACCEPT_CHIP, { action: 'accept', label: '👍 수락하기' });
});
