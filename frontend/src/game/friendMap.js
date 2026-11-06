// 지도 친구 표시는 공개 번호나 잘린 표시 이름이 아니라 서버가 확인한 전체 회원 닉네임으로 판정한다.
export const friendNicknameSet = (names = []) => new Set(names.filter((name) => typeof name === 'string' && name));

export const isMapFriend = (memberNickname, friends) =>
  typeof memberNickname === 'string' && memberNickname.length > 0 && friends.has(memberNickname);

// 지도 검색에서 친구 이름을 찾을 수 있게 하는 항목. 지금 지도에 보이는 친구(dots 의 friend)만 올라온다.
export const FRIEND_PLACE_CAT = '친구';
export const friendPlaceId = (name) => `friend:${name}`;
export const friendMapPlaces = (dots = []) => dots.filter((d) => d.friend && d.name).map((d) => ({
  id: friendPlaceId(d.name), cat: FRIEND_PLACE_CAT, name: d.name, x: d.x, z: d.z, friend: d.name,
  aliases: d.member && d.member !== d.name ? [d.member] : [],
}));

// 친구는 계속 움직이므로 지도 표식은 매 프레임 지금 자리로 따라간다. 지도에서 사라지면 마지막 자리를 유지한다.
export const refreshFriendTarget = (target, dots = []) => {
  if (!target?.friend) return target;
  const dot = dots.find((d) => d.friend && d.name === target.friend);
  if (dot) { target.x = dot.x; target.z = dot.z; }
  return target;
};

// 반짝임 세기 0~1 (주기 period ms): 찾은 친구 자리를 눈에 띄게 깜빡인다.
export const friendBlink = (now, period = 900) => 0.5 + 0.5 * Math.sin((now / period) * Math.PI * 2);
