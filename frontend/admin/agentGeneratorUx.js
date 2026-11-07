// 에이전트 추가 화면 도우미 (2026-11-07): 닉네임 후보 고르기 · 목표 체크를 1개 아래로 못 내리게

/** 후보를 고르면 닉네임만 바꾼다 (이름 유형은 서버가 이름에서 다시 정한다) */
export function pickCandidate(card, nickname) {
  if (!nickname) return card;
  const next = { ...card, nickname };
  delete next.nicknameStyle;
  return next;
}

/**
 * 목표 체크 켜기/끄기. 마지막 하나는 끌 수 없고(목표는 늘 1개 이상), 3개가 넘으면 가장 먼저 고른 것이 빠진다.
 * apply 는 agentCardOptions.applyGoals (성향과 부딪히는 직접 선택은 거기서 막힌다).
 */
export function toggleGoalKeepingOne(card, code, apply) {
  const now = card.goalTypes || [];
  if (now.includes(code)) {
    if (now.length <= 1) return card;
    return apply(card, now.filter((x) => x !== code));
  }
  return apply(card, [...now, code].slice(-3));
}
