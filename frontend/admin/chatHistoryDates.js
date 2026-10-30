const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function koreanToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function dateMidnight(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.getTime();
}

export function chatHistoryRange(startDate, endDate) {
  const start = dateMidnight(startDate);
  const end = dateMidnight(endDate);
  if (start === null || end === null) return { error: '시작일과 종료일을 올바르게 입력해 주세요.' };
  if (start > end) return { error: '종료일은 시작일과 같거나 이후여야 해요.' };
  return {
    range: {
      startDate, endDate,
      from: new Date(start - KST_OFFSET_MS).toISOString(),
      to: new Date(end + DAY_MS - KST_OFFSET_MS).toISOString(),
    },
  };
}
