// 겨울을 전제로 한 섬 날씨. 서버와 동기화한 시각만으로 계산해 모든 주민이 같은 눈을 본다.
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const FADE_MS = 20 * 1000;
const SNOW_CHANCE = 0.35;
const scheduleCache = new Map();

function hash(value, salt) {
  let n = Math.imul(value ^ salt, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function scheduleForDay(day) {
  if (scheduleCache.has(day)) return scheduleCache.get(day);
  const windows = [];
  let start = 0;
  for (let index = 0; start < DAY_MS; index++) {
    const key = Math.imul(day, 1021) ^ index;
    const end = Math.min(DAY_MS, start + (3 + hash(key, 1) * 2) * MINUTE_MS);
    windows.push({ start, end, snow: hash(key, 2) < SNOW_CHANCE });
    start = end;
  }
  scheduleCache.set(day, windows);
  if (scheduleCache.size > 3) scheduleCache.delete(scheduleCache.keys().next().value);
  return windows;
}

function windowAt(windows, elapsed) {
  let low = 0;
  let high = windows.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const window = windows[middle];
    if (elapsed < window.start) high = middle - 1;
    else if (elapsed >= window.end) low = middle + 1;
    else return middle;
  }
  return windows.length - 1;
}

export function snowWeatherAt(nowMs) {
  if (!Number.isFinite(nowMs)) return 0;
  const day = Math.floor(nowMs / DAY_MS);
  const elapsed = nowMs - day * DAY_MS;
  const windows = scheduleForDay(day);
  const index = windowAt(windows, elapsed);
  const current = windows[index];
  if (!current.snow) return 0;

  // 같은 결과가 연속해서 나오면 한 번의 긴 눈으로 이어진다.
  const previous = index ? windows[index - 1] : scheduleForDay(day - 1).at(-1);
  const next = index < windows.length - 1 ? windows[index + 1] : scheduleForDay(day + 1)[0];
  const fadeIn = previous.snow ? 1 : Math.min(1, (elapsed - current.start) / FADE_MS);
  const fadeOut = next.snow ? 1 : Math.min(1, (current.end - elapsed) / FADE_MS);
  return Math.max(0, Math.min(fadeIn, fadeOut));
}
