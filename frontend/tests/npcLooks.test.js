import test from 'node:test';
import assert from 'node:assert/strict';
import { LookBook, NICK_MAX, bodyKey, cleanNick, isCharacterMesh, lookError, lookName } from '../src/game/npcLooks.js';
import { notebookCards } from '../src/game/npcNotebook.js';

test('이름표: 별명 + 작은 원래 이름, 별명이 없으면 원래 이름', () => {
  assert.equal(lookName('김싸피', '콩이'), '콩이 (김싸피)');
  assert.equal(lookName('김싸피', null), '김싸피');
  assert.equal(lookName('김싸피', ''), '김싸피');
});

test('별명 다듬기: 앞뒤 공백 · 빈 글 · 12자 · 줄바꿈 · 중괄호', () => {
  assert.deepEqual(cleanNick('  콩이 '), { nick: '콩이', error: '' });
  assert.deepEqual(cleanNick('   '), { nick: null, error: '' });
  assert.equal(cleanNick('가'.repeat(NICK_MAX)).nick, '가'.repeat(NICK_MAX));
  assert.ok(cleanNick('가'.repeat(NICK_MAX + 1)).error);
  assert.equal(cleanNick('🐶멍멍').nick, '🐶멍멍');
  assert.ok(cleanNick('콩\n이').error);
  assert.ok(cleanNick('{name}').error);
});

test('주민 몸: 앞모습 캐릭터 문서만 · 몸 열쇠는 id:revision', () => {
  assert.equal(isCharacterMesh({ version: 2, kind: 'inflate', view: 'front' }), true);
  assert.equal(isCharacterMesh({ version: 2, kind: 'inflate', view: 'side' }), false);
  assert.equal(isCharacterMesh({ version: 2, kind: 'chassis', view: 'front' }), false);
  assert.equal(isCharacterMesh(null), false);
  assert.equal(bodyKey({ vehicleId: 'v1', vehicleRevision: 3 }), 'v1:3');
  assert.equal(bodyKey({ vehicleId: null }), null);
  assert.equal(lookError({ code: 'NPC_LOOK_NOT_CHARACTER' }), '앞모습으로 그린 캐릭터 탈것만 주민 몸으로 쓸 수 있어요.');
});

test('회원 장부: 서버 것만 · 처음 별명 반응은 서버 대답 그대로 · 원래대로 · 계정이 바뀌면 지움', async () => {
  const calls = [];
  const api = {
    looks: async () => ({ looks: [{ code: 'rangi', vehicleId: 'v1', vehicleRevision: 2, nickname: '콩이' }] }),
    saveLook: async (code, body) => { calls.push(['put', code, body]); return { look: { code, ...body, vehicleRevision: body.vehicleId ? 1 : null }, reaction: { speech: '좋아!', emotion: 'happy' } }; },
    resetLook: async (code) => { calls.push(['delete', code]); },
  };
  const book = new LookBook({ api, member: () => true });
  assert.deepEqual(await book.refresh(), ['rangi']);
  assert.equal(book.nick('rangi'), '콩이');
  const r = await book.save('mongsil', { vehicleId: null, nickname: ' 몽몽 ' });
  assert.deepEqual(calls[0], ['put', 'mongsil', { vehicleId: null, nickname: '몽몽' }]);
  assert.equal(r.reaction.speech, '좋아!');
  assert.equal(book.nick('mongsil'), '몽몽');
  await book.reset('mongsil');
  assert.equal(book.get('mongsil'), null);
  await assert.rejects(book.save('rangi', { nickname: '가'.repeat(13) }), { code: 'INVALID_NPC_NICKNAME' });
  assert.deepEqual(book.clear(), ['rangi']);
  assert.equal(book.nick('rangi'), null);
});

test('손님 장부: 이번 탭 메모리 · 몸은 안 받음 · 반응은 주민마다 한 번', async () => {
  const api = { looks: async () => assert.fail('손님은 서버를 안 부름'), saveLook: async () => assert.fail('손님은 서버를 안 부름') };
  const book = new LookBook({ api, member: () => false });
  assert.deepEqual(await book.refresh(), []);
  const first = await book.save('rangi', { vehicleId: 'v1', nickname: '콩이' });
  assert.equal(first.look.vehicleId, null);
  assert.match(first.reaction.speech, /콩이/);
  assert.equal((await book.save('rangi', { nickname: '콩콩' })).reaction, null);
  assert.equal(book.nick('rangi'), '콩콩');
});

test('수첩 카드: 지금 자리의 별명이 카드에', () => {
  const cards = notebookCards({ residents: [{ code: 'rangi', name: '김싸피', facts: [] }] }, { rangi: { x: 1, z: 2, name: '김싸피', nick: '콩이' } });
  assert.equal(cards[0].nick, '콩이');
  assert.equal(cards[0].name, '김싸피');
});
