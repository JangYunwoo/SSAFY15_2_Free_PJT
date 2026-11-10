import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardToSql, importResultText, parseCardsInput, sqlStrings } from '../admin/agentCardText.js';

// 에이전트 카드 붙여넣기 (2026-11-09): JSON · SQL 에서 카드 꺼내기, 수정 화면 SQL 보기

test('JSON 하나 · 배열 · {cards} 를 모두 카드 목록으로 읽고, 로그인 id 는 뺀다', () => {
  assert.deepEqual(parseCardsInput('{"nickname":"하나","loginId":"x1"}'), { kind: 'json', cards: [{ nickname: '하나' }] });
  assert.equal(parseCardsInput('[{"nickname":"a"},{"nickname":"b"}]').cards.length, 2);
  assert.equal(parseCardsInput('{"cards":[{"nickname":"a"}]}').cards[0].nickname, 'a');
});

test('SQL INSERT 에서는 작은따옴표 안의 {…} JSON 만 꺼낸다 (\'\' 는 작은따옴표)', () => {
  const sql = `INSERT INTO agent_cards(login_id, nickname, card) VALUES
('daesan01', '돼산', '{"loginId":"daesan01","nickname":"돼산","summary":"it''s me"}'),
('waka', '와카', '{"nickname":"와카"}');`;
  const r = parseCardsInput(sql);
  assert.equal(r.kind, 'sql');
  assert.deepEqual(r.cards, [{ nickname: '돼산', summary: "it's me" }, { nickname: '와카' }]);
  assert.deepEqual(sqlStrings("('a', 'b''c')"), ['a', "b'c"]);
});

test('읽을 수 없는 글 · 카드 없는 SQL · 카드가 아닌 값 · 50장 넘음은 이유와 함께 막는다', () => {
  assert.match(parseCardsInput('').error, /붙여 넣어/);
  assert.match(parseCardsInput('{bad').error, /JSON 을 읽지/);
  assert.match(parseCardsInput("INSERT INTO x VALUES ('a')").error, /찾지 못했어요/);
  assert.match(parseCardsInput('[1,2]').error, /모양/);
  assert.match(parseCardsInput('SELECT 1').error, /INSERT/);
  assert.match(parseCardsInput(JSON.stringify(Array.from({ length: 51 }, () => ({ nickname: 'a' })))).error, /50장/);
});

test('카드 → SQL → 다시 읽으면 같은 카드 (로그인 id 제외)', () => {
  const card = { loginId: 'agentabc', nickname: "오'늘", stats: { life: 1 } };
  const sql = cardToSql(card);
  assert.match(sql, /^INSERT INTO agent_cards/);
  assert.deepEqual(parseCardsInput(sql).cards, [{ nickname: "오'늘", stats: { life: 1 } }]);
});

test('만들기 결과는 성공 수와 실패한 카드 이유를 한 줄로', () => {
  assert.equal(importResultText({ created: 2, failed: 0, results: [] }), '2장 만들었어요');
  assert.equal(importResultText({ created: 1, failed: 1, results: [{ index: 1, nickname: '둘', ok: false, error: '이미 쓰고 있는 닉네임입니다.' }] }),
    '1장 만들었어요 · 1장 실패 — 2번 둘: 이미 쓰고 있는 닉네임입니다.');
});

test('목록 화면은 이름만 부르는 API 를 쓰고 무거운 표 API 는 부르지 않는다', () => {
  const cards = readFileSync(new URL('../admin/AgentCards.jsx', import.meta.url), 'utf8');
  assert.match(cards, /\/admin\/agents\/names/);
  assert.doesNotMatch(cards, /board\/page/);
  const agents = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8');
  assert.match(agents, /<AgentWorkspace /);
  assert.match(agents, /<AgentImport /);
});
