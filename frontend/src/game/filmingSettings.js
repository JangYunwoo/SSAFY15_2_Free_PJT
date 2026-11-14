export function parseFilmingTime(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function filmingSnowIntensity(weatherIntensity, override) {
  if (override === false) return 0;
  if (override === true) return 1;
  return weatherIntensity;
}

export function nextFilmingSnowOverride(current) {
  return current !== true;
}
