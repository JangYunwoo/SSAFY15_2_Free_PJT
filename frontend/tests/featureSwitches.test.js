import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalidateSession, FEATURE_DISABLED_EVENT, featureDisabledMessage } from '../src/api/v1.js';
import { adminApi, featureSwitchBody, maintenanceEndText, SWITCH_MAX_DAYS } from '../admin/adminApi.js';

// 9번 2-d: 기능 스위치 · 점검 만료/연장

test('FEATURE_DISABLED 503: 서버 안내문 그대로 오류 메시지 + 토스트 이벤트', async () => {
  invalidateSession();
  const seen = [];
  const before = globalThis.dispatchEvent;
  globalThis.dispatchEvent = (e) => { if (e.type === FEATURE_DISABLED_EVENT) seen.push(e.detail); return true; };
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 'FEATURE_DISABLED', message: '축구장 점검 중이에요', details: { code: 'ROOM_SOCCER', message: '축구장 점검 중이에요' },
    }), { status: 503 });
    await assert.rejects(call('GET', '/soccer/rooms'), (e) => e.code === 'FEATURE_DISABLED' && e.status === 503 && e.message === '축구장 점검 중이에요');
    assert.deepEqual(seen, [{ code: 'ROOM_SOCCER', message: '축구장 점검 중이에요' }]);

    // 다른 503 은 토스트 이벤트 없음
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 'SOCCER_BUSY', message: '많아요' }), { status: 503 });
    await assert.rejects(call('GET', '/soccer/rooms'));
    assert.equal(seen.length, 1);
  } finally {
    globalThis.dispatchEvent = before;
  }
  assert.equal(featureDisabledMessage({}), '지금은 잠시 쓸 수 없는 기능이에요.');
});

test('스위치 바꾸기 본문: 사유 · 만료(미래 7일 이내) · 안내문 200자 · 화면이 본 version', () => {
  const now = Date.parse('2026-11-01T00:00:00Z');
  const sw = { code: 'ROOM_SOCCER', version: 3 };
  const ok = featureSwitchBody(sw, { enabled: false, expiresAt: '2026-11-02T00:00:00Z', message: '  점검 중  ', reason: ' 부하 점검 ' }, now);
  assert.deepEqual(ok.body, { enabled: false, expiresAt: '2026-11-02T00:00:00.000Z', message: '점검 중', reason: '부하 점검', expectedVersion: 3 });
  assert.equal(featureSwitchBody({ version: 0 }, { enabled: true, reason: '다시 켬' }, now).body.expiresAt, null);
  assert.equal(featureSwitchBody(undefined, { enabled: true, reason: '다시 켬' }, now).body.expectedVersion, 0);
  assert.equal(featureSwitchBody(sw, { enabled: false, reason: 'ㅇ' }, now).body.reason, 'ROOM_SOCCER 스위치 끄기', '메모가 짧거나 없으면 작업 이름');
  assert.match(featureSwitchBody(sw, { enabled: false, reason: '부하', expiresAt: '2026-10-31T23:00:00Z' }, now).error, /7일/);
  const far = new Date(now + (SWITCH_MAX_DAYS + 1) * 86_400_000).toISOString();
  assert.match(featureSwitchBody(sw, { enabled: false, reason: '부하', expiresAt: far }, now).error, /7일/);
  assert.match(featureSwitchBody(sw, { enabled: false, reason: '부하', message: '가'.repeat(201) }, now).error, /200자/);
  // 문자열 'false' 같은 값은 불리언으로만 보낸다
  assert.equal(featureSwitchBody(sw, { enabled: 'true', reason: '부하' }, now).body.enabled, false);
});

test('스위치 API: 바꾸기는 확인 창 키 그대로 PUT, 키 없으면 보내지 않음 · 되돌리기는 DELETE 사유', async () => {
  const calls = [];
  const api = adminApi(async (...args) => { calls.push(args); return { ok: true }; });
  await api.setFeatureSwitch('CASINO', { enabled: false }, 'key-12345678');
  await api.resetFeatureSwitch('CASINO', '점검 끝');
  await api.extendMaintenance('m1', '2026-11-01T02:00:00Z', '작업 길어짐');
  await assert.rejects(api.setFeatureSwitch('CASINO', { enabled: false }));
  assert.deepEqual(calls, [
    ['PUT', '/admin/feature-switches/CASINO', { enabled: false }, 'key-12345678'],
    ['DELETE', '/admin/feature-switches/CASINO', { reason: '점검 끝' }],
    ['POST', '/admin/maintenance/m1/extend', { endsAt: '2026-11-01T02:00:00Z', reason: '작업 길어짐' }],
  ]);
});

test('점검 기록 상태 칸: 자동 종료 · 끝낸 사람', () => {
  assert.equal(maintenanceEndText({ endedAt: 'x', endReason: 'EXPIRED' }), '예상 종료에 자동으로 끝남');
  assert.equal(maintenanceEndText({ endedAt: 'x', endReason: 'MANUAL', endedByName: '운영자' }), '끝냄 (운영자)');
  assert.equal(maintenanceEndText({ endedAt: 'x' }), '끝냄');
  assert.equal(maintenanceEndText({ active: true }), '진행 중');
  assert.equal(maintenanceEndText({ active: false }), '예약');
});
