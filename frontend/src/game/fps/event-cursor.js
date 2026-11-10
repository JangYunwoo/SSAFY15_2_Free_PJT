export function takeFreshEvents(room, cursor) {
  const lastEvent = Math.max(cursor?.epoch === room.epoch ? cursor.lastEvent : 0, ...room.events.map(event => event.eventId), 0);
  const events = cursor?.epoch === room.epoch
    ? room.events.filter(event => event.eventId > cursor.lastEvent && event.tick <= room.tick && room.tick - event.tick <= 60)
    : [];
  return { events, cursor: { epoch: room.epoch, lastEvent } };
}
