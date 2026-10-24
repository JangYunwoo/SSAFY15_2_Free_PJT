export function visibleRouletteRooms(rooms = [], query = '') {
  const needle = query.trim().toLocaleLowerCase('ko-KR');
  return rooms.filter((room) => String(room.name ?? '').toLocaleLowerCase('ko-KR').includes(needle))
    .sort((a, b) => Number(Boolean(a.hasPassword)) - Number(Boolean(b.hasPassword))
      || Number(b.count ?? 0) - Number(a.count ?? 0));
}
