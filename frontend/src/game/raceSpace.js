// 도로 레이스 같이 달리기 방의 레이스 공간 (장소 race:{방})
//  같은 지도지만 같은 방 사람끼리만 보이고(섬 주민 · 세워 둔 차 숨김), 섬에 있는 사람에게는 레이스 중인 사람과 그 차가 안 보인다
//  others.js(보이기) · roadRoom.js(내 장소)가 같이 씀

export const isRace = (place) => typeof place === 'string' && place.startsWith('race:');

/** 내가 레이스 방 안이면 같은 방인지(true/false), 아니면 null(섬 규칙대로) */
export const sameRaceSpace = (mine, theirs) => (isRace(mine) ? theirs === mine : null);

/** 이 방에서 레이스 공간(race:{방})에 있어야 하는지: 출발부터 끝날 때까지, 관전 · 나감 제외 */
export function raceSpace(room) {
  if (!room || !['countdown', 'racing', 'finished'].includes(room.phase)) return null;
  const me = room.players?.find((p) => p.id === room.me);
  return me && !me.spectator && !me.left ? `race:${room.id}` : null;
}
