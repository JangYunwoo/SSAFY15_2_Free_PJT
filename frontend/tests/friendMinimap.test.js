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

import { friendMapPlaces, refreshFriendTarget, friendBlink, friendPlaceId, FRIEND_PLACE_CAT } from '../src/game/friendMap.js';
import { searchMapPlaces } from '../src/game/mapSearch.js';

const dots = [
  { x: 10, z: 20, name: '민지', member: 'minji_full', friend: true },
  { x: 30, z: 40, name: '준호', member: 'junho', friend: false },
  { x: 50, z: 60, name: '수아', member: '수아', friend: true },
];

test('지도 검색에서 친구 이름을 치면 그 친구의 지금 자리가 결과로 나온다', () => {
  const places = friendMapPlaces(dots);
  assert.deepEqual(places.map((p) => p.name), ['민지', '수아'], '친구가 아닌 주민은 검색에 올라오지 않는다');
  assert.equal(places[0].cat, FRIEND_PLACE_CAT);
  assert.equal(places[0].id, friendPlaceId('민지'));
  assert.deepEqual([places[0].x, places[0].z], [10, 20]);
  assert.deepEqual(places[0].aliases, ['minji_full'], '전체 회원 닉네임으로도 찾는다');
  assert.deepEqual(places[1].aliases, [], '표시 이름과 같은 닉네임은 별칭으로 겹치지 않는다');
  assert.equal(searchMapPlaces(places, '민지')[0].friend, '민지');
  assert.equal(searchMapPlaces(places, 'MINJI')[0].name, '민지');
  assert.deepEqual(searchMapPlaces(places, '친구').map((p) => p.name).sort(), ['민지', '수아'], '「친구」로 검색하면 친구 전부');
  assert.deepEqual(searchMapPlaces(places, '준호'), []);
  assert.deepEqual(friendMapPlaces([]), []);
});

test('찾은 친구 표식은 친구가 움직이면 따라가고, 지도에서 사라지면 마지막 자리에 남는다', () => {
  const target = friendMapPlaces(dots)[0];
  refreshFriendTarget(target, [{ x: 11, z: 22, name: '민지', friend: true }]);
  assert.deepEqual([target.x, target.z], [11, 22]);
  refreshFriendTarget(target, []);
  assert.deepEqual([target.x, target.z], [11, 22]);
  const place = { id: 'x', x: 1, z: 2 };
  assert.equal(refreshFriendTarget(place, dots), place, '장소 표식은 건드리지 않는다');
  assert.deepEqual([place.x, place.z], [1, 2]);
  assert.equal(refreshFriendTarget(null, dots), null);
});

test('반짝임 세기는 0과 1 사이를 주기적으로 오간다', () => {
  for (const now of [0, 225, 450, 675, 900, 1234]) {
    const t = friendBlink(now);
    assert.ok(t >= 0 && t <= 1, `${now}: ${t}`);
  }
  assert.ok(Math.abs(friendBlink(225) - 1) < 1e-9, '1/4 주기에서 가장 밝다');
  assert.ok(Math.abs(friendBlink(675)) < 1e-9, '3/4 주기에서 가장 어둡다');
  assert.ok(Math.abs(friendBlink(0) - friendBlink(900)) < 1e-9, '한 주기 뒤 같은 세기');
});
