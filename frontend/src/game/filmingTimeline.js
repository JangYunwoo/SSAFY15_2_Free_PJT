export const FILM_DURATION = 24;

export const FILM_SAVEPOINTS = Object.freeze([
  { id: 'window', label: '창밖 보기', time: 0 },
  { id: 'phone', label: '휴대폰 꺼내기', time: 9 },
  { id: 'arrival', label: '시청역 도착', time: 17 },
]);

export function filmSavepointTime(id) {
  return FILM_SAVEPOINTS.find((point) => point.id === id)?.time ?? 0;
}

export function filmPose(time) {
  const t = Math.max(0, Math.min(FILM_DURATION, time));
  const smooth = (a, b) => {
    const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
  return {
    time: t,
    look: smooth(5, 9),
    phone: smooth(9, 12),
    station: smooth(15, 22),
    speed: 1 - smooth(16, 22),
    done: t >= FILM_DURATION,
  };
}
