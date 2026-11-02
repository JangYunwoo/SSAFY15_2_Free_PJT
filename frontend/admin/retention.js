// "다시 온 사람" (리텐션) 계산 — 화면 없이 도는 순수 함수 (tests/adminRetention.test.js)
//  하루 지표(/admin/metrics/daily)의 날짜별 가입 수 · D1 · D7 을 가입 수로 가중 평균해 기간 숫자를 낸다.
//  D1 = 가입한 다음 날 다시 들어온 비율, D7 = 7일 뒤에 다시 들어온 비율. 아직 그날이 안 지난 값은 null (세지 않음).

/** 날짜별 줄 → 기간 요약 { signups, d1, d7, d1Days, d7Days } (비율은 0~1, 셀 수 없으면 null) */
export function retentionSummary(days) {
  let signups = 0, d1Base = 0, d1Back = 0, d7Base = 0, d7Back = 0, d1Days = 0, d7Days = 0;
  for (const d of days || []) {
    const n = Number(d.newSignups) || 0;
    signups += n;
    if (d.d1Retention != null && n > 0) { d1Base += n; d1Back += n * Number(d.d1Retention); d1Days++; }
    if (d.d7Retention != null && n > 0) { d7Base += n; d7Back += n * Number(d.d7Retention); d7Days++; }
  }
  return { signups, d1: d1Base ? d1Back / d1Base : null, d7: d7Base ? d7Back / d7Base : null, d1Days, d7Days };
}

/** 목표와 비교한 한 줄 판정 (D1 40% · D7 20% 기준) */
export const RETENTION_GOAL = { d1: 0.4, d7: 0.2 };
export function verdict(rate, goal) {
  if (rate == null) return { tone: 'muted', text: '아직 셀 수 없어요' };
  if (rate >= goal) return { tone: 'good', text: '좋아요' };
  if (rate >= goal * 0.6) return { tone: 'warn', text: '조금 낮아요' };
  return { tone: 'bad', text: '낮아요 — 첫 시간을 살펴보세요' };
}

export const pct = (r) => (r == null ? '-' : `${Math.round(Number(r) * 1000) / 10}%`);

/** 기간 두 개 비교 (개선 전 · 후): 차이 %p */
export function compare(before, after) {
  const diff = (a, b) => (a == null || b == null ? null : Math.round((b - a) * 1000) / 10);
  return { d1: diff(before.d1, after.d1), d7: diff(before.d7, after.d7) };
}

/** YYYY-MM-DD 문자열 날짜 더하기 (한국 날짜 그대로) */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
