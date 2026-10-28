export function requireBlackjackSoloRoom(room) {
  if (room?.solo === true && Array.isArray(room.members)
    && room.members.filter((member) => member.bot === true).length === 2) return room;
  throw new Error('AI가 없는 방이 만들어졌어요. 백엔드 서버를 다시 실행한 뒤 시도해 주세요.');
}
