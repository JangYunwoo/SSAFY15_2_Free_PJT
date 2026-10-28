import assert from 'node:assert/strict';
import test from 'node:test';
import { friendNicknameSet, isMapFriend } from '../src/game/friendMap.js';

test('소셜 API가 확인한 전체 회원 닉네임만 지도 친구 표식이 된다', () => {
  const friends = friendNicknameSet(['민지', '', null]);
  assert.equal(isMapFriend('민지', friends), true);
  assert.equal(isMapFriend('준호', friends), false);
  assert.equal(isMapFriend(null, friends), false, '비회원 손님은 친구로 표시하지 않는다');
});

test('로그아웃하거나 친구 관계가 사라진 빈 목록에서는 친구 표식이 해제된다', () => {
  assert.equal(isMapFriend('민지', friendNicknameSet([])), false);
});
