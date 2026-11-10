// 에이전트 목록 + 상세 (관리자 재설계 ②): 상태 · 진짜 문제 · 거르기 · 여러 명 고르기 · 명령 해석
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  agentState, countAgents, decorateAgents, dutyChoice, filterAgents, namesPreview, parseAgentCommand, realProblems, toggleSelection,
} from '../admin/agentWorkspace.js';

const list = [
  { loginId: 'a1', nickname: '가하', playerId: 'p1', enabled: true },
  { loginId: 'a2', nickname: '돼산', playerId: 'p2', enabled: true },
  { loginId: 'a3', nickname: '달린', playerId: null, enabled: true },
  { loginId: 'a4', nickname: '꺼진애', playerId: 'p4', enabled: false },
];

test('상태: 입장 전 · 꺼짐 · 출근 · 퇴근, 퇴근한 사람의 활동 없음은 문제가 아님', () => {
  const on = new Set(['p2']);
  assert.deepEqual(list.map((a) => agentState(a, on)), ['off', 'on', 'new', 'disabled']);
  assert.deepEqual(realProblems(['24시간 활동 없음', '오래 옷을 안 바꿈'], 'off'), ['오래 옷을 안 바꿈']);
  assert.deepEqual(realProblems(['24시간 활동 없음'], 'on'), ['24시간 활동 없음'], '출근 중인데 활동이 없으면 진짜 문제');
  const rows = decorateAgents(list, on, new Map([['p1', ['24시간 활동 없음']], ['p2', ['집 꾸미기 실패']]]));
  assert.deepEqual(countAgents(rows), { all: 4, on: 1, off: 1, new: 1, problem: 1, disabled: 1 });
  assert.deepEqual(filterAgents(rows, 'problem').map((r) => r.nickname), ['돼산']);
  assert.deepEqual(filterAgents(rows, 'all', 'A3').map((r) => r.nickname), ['달린'], '로그인 아이디로도 찾는다');
});

test('여러 명 고르기: 한 명 토글, Shift 는 범위', () => {
  const ids = ['a1', 'a2', 'a3', 'a4'];
  let s = toggleSelection(new Set(), ids, 'a1');
  assert.deepEqual([...s], ['a1']);
  s = toggleSelection(s, ids, 'a3', 'a1', true);
  assert.deepEqual([...s].sort(), ['a1', 'a2', 'a3']);
  s = toggleSelection(s, ids, 'a2');
  assert.deepEqual([...s].sort(), ['a1', 'a3']);
  assert.equal(namesPreview(['가', '나', '다'], 2), '가, 나 외 1명');
});

test('근무 버튼: 개별 고정만 출근/퇴근 고정, 나머지는 자동', () => {
  assert.equal(dutyChoice(null), 'auto');
  assert.equal(dutyChoice({ mode: 'all_in', onDuty: true }), 'auto');
  assert.equal(dutyChoice({ mode: 'individual', onDuty: true }), 'in');
  assert.equal(dutyChoice({ mode: 'individual', onDuty: false }), 'out');
});

test('명령 입력칸: 정해진 명령만 요청으로 바꾸고, 모르면 막는다', () => {
  const ctx = { playerId: 'p1', nickname: '가하', stats: { life: 31, story: 45, minigame: 80, social: 37, explore: 47 }, actions: { fishing: '낚시', farming: '농사' }, onceOk: new Set(['fishing']) };
  assert.deepEqual(parseAgentCommand('출근', ctx).body, { playerIds: ['p1'], onDuty: true });
  assert.equal(parseAgentCommand('자동', ctx).body.onDuty, null);
  const rename = parseAgentCommand('이름 새벽달', ctx);
  assert.equal(rename.method, 'PATCH');
  assert.deepEqual(rename.body, { nickname: '새벽달' });
  assert.match(parseAgentCommand('이름 가하', ctx).error, /같아요/);
  assert.equal(parseAgentCommand('실행 낚시', ctx).body.activity, 'fishing');
  assert.match(parseAgentCommand('실행 농사', ctx).error, /한 번 실행할 수 있는 행동/, '한 번 실행 목록에 없는 행동은 막는다');
  const st = parseAgentCommand('성향 게임=60 사교=40', ctx);
  assert.deepEqual(st.body.stats, { life: 31, story: 45, minigame: 60, social: 40, explore: 47 });
  assert.match(parseAgentCommand('성향 게임=200', ctx).error, /0~100/);
  assert.deepEqual(parseAgentCommand('멈추기', ctx).body, { settings: { enabled: false } });
  assert.equal(parseAgentCommand('지시 광장에서 낚시해', ctx).body.text, '광장에서 낚시해');
  assert.match(parseAgentCommand('DROP TABLE players', ctx).error, /모르는 명령/, 'SQL 같은 건 보내지 않는다');
  assert.match(parseAgentCommand('출근', { nickname: '달린' }).error, /섬에 들어온 적이 없어서/);
});

test('화면: 목록은 이름 API 로 먼저 그리고, 여러 명 출퇴근은 한 번에, 삭제는 되돌리기 시간을 준다', () => {
  const src = readFileSync(new URL('../admin/AgentWorkspace.jsx', import.meta.url), 'utf8');
  assert.match(src, /\/admin\/agents\/names/);
  assert.match(src, /call\('POST', '\/admin\/agents\/duty', \{ playerIds: ids/);
  assert.match(src, /UNDO_MS/);
  assert.match(src, /askConfirm\(/);
  assert.match(src, /parseAgentCommand\(/);
});
