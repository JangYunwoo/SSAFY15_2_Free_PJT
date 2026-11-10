// 에이전트 한 명 출퇴근 (2026-11-10)
// Value: protects=개별 출근 · 퇴근 · 자동 교대 복귀 결과 표시; fails_when=실행기가 꺼져 있는데 출근 완료로 보이거나, 접속 전인데 완료로 보임; why_new=상세 출퇴근 버튼; seam=agentDutyUx.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DUTY_ACTIONS, DUTY_POLL_MS, DUTY_WATCH_MS, dutyActionLabel, dutyChip, dutyLines, dutyRequestState, nameDuty, offDutyCommandHint,
} from '../admin/agentDutyUx.js';

const status = (patch = {}) => ({ online: false, onDuty: false, enabled: true, mode: 'auto', reason: '교대 쉼', runner: { state: 'applied' }, ...patch });

test('버튼 세 개: 지금 출근(true) · 지금 퇴근(false) · 자동 교대 복귀(null), 갱신은 최대 15초', () => {
  assert.deepEqual(DUTY_ACTIONS.map((a) => [a.label, a.onDuty]), [['지금 출근', true], ['지금 퇴근', false], ['자동 교대 복귀', null]]);
  assert.equal(DUTY_WATCH_MS, 15_000);
  assert.ok(DUTY_POLL_MS > 0 && DUTY_POLL_MS < DUTY_WATCH_MS);
  assert.equal(dutyActionLabel(true), '출근');
  assert.equal(dutyActionLabel(false), '퇴근');
  assert.equal(dutyActionLabel(null), '자동 교대 복귀');
});

test('상태 세 줄: 접속 여부 / 출근 여부(누가 정했는지) / 실행기 반영 여부', () => {
  assert.equal(dutyLines(null), null);
  const on = dutyLines(status({ online: true, onDuty: true, mode: 'individual' }));
  assert.equal(on.presence.text, '접속 중 (섬에 있음)');
  assert.equal(on.duty.text, '출근 · 이 에이전트만 고정');
  assert.equal(on.runner.kind, 'ok');
  assert.equal(dutyLines(status({ mode: 'all_in', onDuty: true })).duty.text, '출근 · 모두 출근 (전체 설정)');
  assert.equal(dutyLines(status({ enabled: false })).duty.text, '퇴근 · 관리자가 끔');
  assert.equal(dutyLines(status()).presence.text, '접속 안 함');
  assert.equal(dutyLines(status({ runner: { state: 'waiting' } })).runner.kind, 'waiting');
  assert.match(dutyLines(status({ runner: { state: 'stale' } })).runner.text, /실행기 미응답/);
  assert.equal(dutyLines(status({ runner: { state: 'none' } })).runner.kind, 'error');
  assert.equal(dutyLines(status({ runner: null })).runner.kind, 'error');
});

test('지금 출근: 실제 접속하면 출근 완료, 실행기가 15초 안에 안 읽으면 출근 요청됨 · 실행기 미응답', () => {
  const waiting = status({ onDuty: true, mode: 'individual', runner: { state: 'waiting' } });
  assert.deepEqual(dutyRequestState(waiting, true, 3_000), { kind: 'waiting', text: '출근 요청됨 · 실행기 확인 중…', done: false });
  assert.deepEqual(dutyRequestState(waiting, true, 15_000), { kind: 'error', text: '출근 요청됨 · 실행기 미응답', done: true });
  const stale = status({ onDuty: true, runner: { state: 'stale' } });
  assert.equal(dutyRequestState(stale, true, 16_000).text, '출근 요청됨 · 실행기 미응답');
  const read = status({ onDuty: true, runner: { state: 'applied' } });
  assert.equal(dutyRequestState(read, true, 5_000).text, '출근 반영됨 · 섬에 들어오는 중…');
  assert.equal(dutyRequestState(read, true, 5_000).done, false);
  assert.equal(dutyRequestState(read, true, 15_000).text, '출근 반영됨 · 아직 섬에 접속 안 함');
  assert.equal(dutyRequestState(read, true, 15_000).done, true);
  assert.deepEqual(dutyRequestState(status({ onDuty: true, online: true }), true, 4_000), { kind: 'ok', text: '출근 완료', done: true });
  // 접속만 했고 실행기가 새 상태를 아직 안 읽었으면 완료가 아니다
  assert.equal(dutyRequestState(status({ onDuty: true, online: true, runner: { state: 'waiting' } }), true, 4_000).done, false);
});

test('지금 출근이 서버에서 적용 안 되면(꺼진 에이전트) 바로 실패로 보인다', () => {
  const r = dutyRequestState(status({ onDuty: false, reason: '관리자가 끔' }), true, 1_000);
  assert.equal(r.kind, 'error');
  assert.match(r.text, /관리자가 끔/);
  assert.equal(r.done, true);
});

test('지금 퇴근: 섬에서 나가면 퇴근 완료, 하던 행동 중이면 반영됨 · 미응답은 따로', () => {
  assert.deepEqual(dutyRequestState(status(), false, 2_000), { kind: 'ok', text: '퇴근 완료', done: true });
  const busy = status({ online: true });
  assert.equal(dutyRequestState(busy, false, 2_000).text, '퇴근 반영됨 · 하던 행동을 마치는 중…');
  assert.equal(dutyRequestState(busy, false, 15_000).done, true);
  assert.equal(dutyRequestState(status({ online: true, runner: { state: 'waiting' } }), false, 15_000).text, '퇴근 요청됨 · 실행기 미응답');
  assert.equal(dutyRequestState(status({ onDuty: true, reason: '모두 출근' }), false, 1_000).kind, 'error');
});

test('자동 교대 복귀: 실행기가 읽으면 지금 출근/퇴근을 함께 보여 주고, 아니면 미응답', () => {
  assert.equal(dutyRequestState(status({ onDuty: true, online: true }), null, 1_000).text, '자동 교대 복귀 완료 · 지금 출근');
  assert.equal(dutyRequestState(status(), null, 1_000).text, '자동 교대 복귀 완료 · 지금 퇴근');
  assert.equal(dutyRequestState(status({ runner: { state: 'waiting' } }), null, 1_000).done, false);
  assert.equal(dutyRequestState(status({ runner: { state: 'waiting' } }), null, 15_000).text, '자동 교대 복귀 요청됨 · 실행기 미응답');
});

test('상태를 못 읽으면 15초 동안 기다리고 그다음 실패로 끝낸다', () => {
  assert.equal(dutyRequestState(null, true, 1_000).done, false);
  assert.equal(dutyRequestState(null, true, 15_000).kind, 'error');
});

test('목록 이름 옆 출근/퇴근 표시 · 퇴근 상태 행동 명령 안내', () => {
  assert.deepEqual(dutyChip({ onDuty: true }), { text: '출근', on: true });
  assert.deepEqual(dutyChip({ onDuty: false }), { text: '퇴근', on: false });
  assert.deepEqual(dutyChip({ status: '꺼짐', onDuty: false }), { text: '꺼짐', on: false });
  assert.match(offDutyCommandHint({ onDuty: false }), /자동으로 출근/);
  assert.equal(offDutyCommandHint({ onDuty: true }), '');
  assert.equal(offDutyCommandHint({ status: '꺼짐', onDuty: false }), '');
});

test('에이전트 목록(이름만): 이름 옆 출근/퇴근 표시와 그 한 명만 바꾸는 버튼', () => {
  const ids = new Set(['p1']);
  assert.deepEqual(nameDuty({ playerId: 'p1', enabled: true }, ids), { text: '출근', on: true, canToggle: true, action: '퇴근', want: false });
  assert.deepEqual(nameDuty({ playerId: 'p2', enabled: true }, ids), { text: '퇴근', on: false, canToggle: true, action: '출근', want: true });
  assert.equal(nameDuty({ playerId: null, enabled: true }, ids), null, '아직 입장 전이면 버튼 없음');
  assert.equal(nameDuty({ playerId: 'p1', enabled: false }, ids), null, '꺼진 에이전트는 버튼 없음');
  assert.deepEqual(nameDuty({ playerId: 'p1', enabled: true }, null), { text: '…', on: false, canToggle: false }, '출근 명단을 못 읽으면 버튼 숨김');
});

test('이름 목록 화면: 출근 명단을 읽고, 버튼은 그 에이전트 ID 하나만 보낸다 (모두 출근과 구분)', () => {
  const src = readFileSync(new URL('../admin/AgentCards.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes("call('GET', '/admin/agents/workforce'"), '출근 명단');
  assert.ok(src.includes("call('POST', '/admin/agents/duty', { playerIds: [a.playerId], onDuty: want"), '한 명만');
  assert.match(src, /nameDuty\(a, onDutyIds\)/);
  assert.match(src, /그 한 명만 바꿔요/);
  assert.doesNotMatch(src, /mode: 'all_in'|mode: 'all_out'/, '이름 목록에서 전체 모드를 바꾸지 않는다');
});
