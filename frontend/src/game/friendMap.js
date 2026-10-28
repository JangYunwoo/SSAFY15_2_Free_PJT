// 지도 친구 표시는 공개 번호나 잘린 표시 이름이 아니라 서버가 확인한 전체 회원 닉네임으로 판정한다.
export const friendNicknameSet = (names = []) => new Set(names.filter((name) => typeof name === 'string' && name));

export const isMapFriend = (memberNickname, friends) =>
  typeof memberNickname === 'string' && memberNickname.length > 0 && friends.has(memberNickname);
