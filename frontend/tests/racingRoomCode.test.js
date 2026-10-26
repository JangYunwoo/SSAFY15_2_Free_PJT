import test from 'node:test';
import assert from 'node:assert/strict';
import { roomCodeFrom, roomInvite } from '../src/racing/center/roomCode.ts';

test('멀티 방 코드: 초대 문구 통째 · 소문자 · 띄어쓰기를 붙여 넣어도 코드만', () => {
  const invite = roomInvite('K7QW2M', 'GT4', '용산 시가지 서킷');
  assert.match(invite, /코드: K7QW2M/);
  assert.equal(roomCodeFrom(invite), 'K7QW2M');
  assert.equal(roomCodeFrom('  k7qw2m '), 'K7QW2M');
  assert.equal(roomCodeFrom('방코드 k7qw2m 이야'), 'K7QW2M');
  assert.equal(roomCodeFrom('코드:ABCDEF'), 'ABCDEF');
  assert.equal(roomCodeFrom('없음'), '');
  assert.equal(roomCodeFrom('ABC10O'), ''); // 0 · 1 · O 는 코드에 없는 글자
});
