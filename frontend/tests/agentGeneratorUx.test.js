import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GOAL_TYPES, applyGoals, randomize, resolveGoals } from '../admin/agentCardOptions.js';
import { pickCandidate, toggleGoalKeepingOne } from '../admin/agentGeneratorUx.js';

// 에이전트 추가 화면 (2026-11-07): 랜덤 · AI 버튼 위치, 미리보기만, 목표 다시 뽑기, 닉네임 후보

const base = { nickname: '', gender: 'm', likes: [], dislikes: [], stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 }, saving: 50, risk: 50, casino: 'rarely', spending: [] };

test('부딪히는 목표는 지우지 않고 다시 뽑는다: 저축형/카지노 안 함 + 도박, 돈 벌기 + 효율', () => {
  for (let i = 0; i < 200; i++) {
    const one = resolveGoals({ ...base, saving: 90 }, ['GAMBLER']);
    assert.equal(one.goalTypes.length, 1);
    assert.ok(!one.goalTypes.includes('GAMBLER'));
    assert.equal(one.wish, GOAL_TYPES.find((g) => g.code === one.goalTypes[0]).wish);
    const three = resolveGoals({ ...base, casino: 'never' }, ['RICH', 'EFFICIENT', 'GAMBLER']);
    assert.equal(three.goalTypes.length, 3);
    assert.equal(new Set(three.goalTypes).size, 3);
    assert.ok(!three.goalTypes.includes('GAMBLER'));
    assert.ok(!(three.goalTypes.includes('RICH') && three.goalTypes.includes('EFFICIENT')));
  }
  assert.deepEqual(resolveGoals({ ...base, saving: 20, casino: 'often' }, ['GAMBLER', 'FISH_DEX']).goalTypes, ['GAMBLER', 'FISH_DEX'], '안 부딪히면 그대로');
  const empty = resolveGoals(base, []);
  assert.ok(empty.goalTypes.length >= 1 && empty.goalTypes.length <= 3);
});

test('전부 랜덤 · 목표/경제만 랜덤: 목표는 늘 1~3개이고 모순 없음', () => {
  for (let i = 0; i < 300; i++) {
    for (const part of ['all', 'goals', 'economy']) {
      const c = randomize({ ...base, goalTypes: ['GAMBLER'] }, part);
      assert.ok(c.goalTypes.length >= 1 && c.goalTypes.length <= 3, `${part} ${c.goalTypes}`);
      if (c.goalTypes.includes('GAMBLER')) assert.ok(c.saving < 80 && c.casino !== 'never');
    }
  }
});

test('목표 체크: 마지막 하나는 끌 수 없고, 넷째를 고르면 가장 먼저 고른 것이 빠진다', () => {
  const one = { ...base, goalTypes: ['FISH_DEX'] };
  assert.deepEqual(toggleGoalKeepingOne(one, 'FISH_DEX', applyGoals).goalTypes, ['FISH_DEX']);
  const three = { ...base, goalTypes: ['FISH_DEX', 'HOME_OWNER', 'STORY'] };
  assert.deepEqual(toggleGoalKeepingOne(three, 'SOCIAL', applyGoals).goalTypes, ['HOME_OWNER', 'STORY', 'SOCIAL']);
  assert.deepEqual(toggleGoalKeepingOne(three, 'STORY', applyGoals).goalTypes, ['FISH_DEX', 'HOME_OWNER']);
});

test('닉네임 후보 고르기: 닉네임만 바뀌고 이름 유형은 서버가 다시 정하게 비운다', () => {
  const c = pickCandidate({ ...base, nickname: '옛이름', nicknameStyle: 'korean_name', summary: '그대로' }, '말랑수달');
  assert.equal(c.nickname, '말랑수달');
  assert.equal(c.summary, '그대로');
  assert.equal('nicknameStyle' in c, false);
  const same = { ...base, nickname: 'x' };
  assert.equal(pickCandidate(same, ''), same);
});

test('화면: 생성 버튼 네 개가 맨 위(첫 입력칸보다 먼저), 초안은 저장 API 를 부르지 않고, 닉네임 후보를 고르며 저장은 아래 [저장] 하나', () => {
  const src = readFileSync(new URL('../admin/AgentConsole.jsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('export function CreateAgent'));
  const top = body.slice(body.indexOf('return ('), body.indexOf('<fieldset>'));
  assert.match(top, /CREATE_ACTIONS\.map/, '생활형 · 게임형 · AI · 새 초안 버튼이 맨 위');
  assert.match(top, /aria-label="초안 만들기"/);
  const create = body.slice(body.indexOf('const create = useCallback'), body.indexOf('useEffect(() => { if (intent)'));
  assert.doesNotMatch(create, /agents\/full/, '초안 만들기는 저장하지 않는다');
  assert.doesNotMatch(create, /askText/, '이유를 먼저 묻지 않는다');
  const actions = body.slice(body.indexOf('agent-create-actions'));
  assert.match(actions.slice(0, actions.indexOf('</div>')), />저장</);
  assert.match(body, /다른 닉네임 후보 보기/);
  assert.match(body, /nickname-candidates/);
  assert.match(body, /aria-label="닉네임 후보"/);
  assert.match(body, /하나만 저장됩니다/);
  assert.match(body, /if \(!d \|\| !lines\) \{ setError\('행동 프로필이 바뀌지 않았어요/, '값이 안 바뀌면 성공으로 보이지 않는다');
  const list = src.slice(src.indexOf('export function AgentConsole'));
  assert.ok(list.indexOf('<CreateButtons') < list.indexOf('<table className="agent-table">'), '목록 위에 생성 버튼');
});

