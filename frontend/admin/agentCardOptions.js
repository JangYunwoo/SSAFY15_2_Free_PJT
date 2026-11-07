// ============================================================
//  에이전트 카드 선택 목록 (2026-11-07)
//  성격 · 말투 · 경제 성향 · 목표 종류를 정해진 항목에서 고르고, 칸마다 무작위로 채울 수 있다.
//  코드는 서버 AgentOptions · AgentGoalTypes 와 같다 (서버가 다시 검사한다).
// ============================================================

export const PERSONALITY_TYPES = [
  { code: 'CHEERFUL', label: '활발한 분위기 메이커', talk: [70, 95], top: 'social', likes: ['chat', 'explore'] },
  { code: 'CALM', label: '느긋한 생활인', talk: [25, 55], top: 'life', likes: ['fishing', 'farming'] },
  { code: 'COMPETITIVE', label: '승부욕 강한 게이머', talk: [35, 70], top: 'minigame', likes: ['minigame', 'kart'] },
  { code: 'CURIOUS', label: '호기심 많은 산책러', talk: [40, 70], top: 'explore', likes: ['explore'] },
  { code: 'SHY', label: '낯가리는 조용한 유저', talk: [10, 35], top: 'life', likes: ['fishing'] },
  { code: 'PLANNER', label: '계산 빠른 계획형', talk: [30, 55], top: 'story', likes: ['story'] },
  { code: 'FREE', label: '즉흥적인 자유인', talk: [50, 80], top: 'explore', likes: ['explore', 'minigame'] },
];

export const SPEECH_TYPES = [
  { code: 'SHORT', label: '짧은 반말 (ㄱㄱ · ㅇㅇ)', speech: '짧은 반말' },
  { code: 'PLAYFUL', label: '장난 많은 반말 (ㅋㅋ)', speech: '장난 많은 반말, ㅋㅋ 많음' },
  { code: 'CASUAL', label: '편한 반말', speech: '편한 반말' },
  { code: 'SOFT_POLITE', label: '부드러운 존댓말', speech: '부드러운 존댓말' },
  { code: 'CHEERY_POLITE', label: '존댓말 + 이모티콘 (ㅎㅎ)', speech: '존댓말, 이모티콘 (ㅎㅎ)' },
];

/** 경제 성향: 저축 · 위험 범위와 카지노 · 소비 우선순위를 함께 정한다 (서로 모순되지 않게) */
export const ECONOMY_TYPES = [
  { code: 'SAVER', label: '알뜰 저축형', saving: [75, 95], risk: [10, 30], casino: ['never', 'rarely'], spending: ['savings', 'home'] },
  { code: 'BALANCED', label: '균형형', saving: [40, 65], risk: [30, 60], casino: ['rarely', 'sometimes'], spending: ['home', 'style'] },
  { code: 'SPENDER', label: '사고 싶은 건 사는 형', saving: [15, 40], risk: [40, 70], casino: ['rarely', 'sometimes'], spending: ['style', 'furniture'] },
  { code: 'RISKY', label: '한탕형', saving: [10, 30], risk: [70, 95], casino: ['sometimes', 'often'], spending: ['car', 'style'] },
  { code: 'MINIMAL', label: '최소 노력형', saving: [50, 70], risk: [20, 45], casino: ['rarely'], spending: ['savings'] },
];

export const GOAL_TYPES = [
  { code: 'RICH', label: '돈 많이 벌기', wish: '돈 많이 벌기' },
  { code: 'EFFICIENT', label: '적게 일하고 효율적으로', wish: '적당히 벌고 쉬기' },
  { code: 'FASHIONISTA', label: '패셔니스타', wish: '옷 모으기' },
  { code: 'FURNITURE', label: '가구 욕심', wish: '집 꾸미기' },
  { code: 'GAME_ADDICT', label: '게임 중독', wish: '미니게임 고수' },
  { code: 'GAMBLER', label: '도박 중독', wish: '카지노 대박' },
  { code: 'FISH_DEX', label: '수산생물 도감 채우기', wish: '수산생물 도감 200종 채우기' },
  { code: 'HOME_OWNER', label: '집 사기', wish: '내 집 마련' },
  { code: 'CAR_LOVER', label: '차 사기', wish: '내 차 갖기' },
  { code: 'STORY', label: '메인스토리 끝까지', wish: '메인스토리 끝까지' },
  { code: 'SOCIAL', label: '친구 많이 사귀기', wish: '친구 많이 만들기' },
  { code: 'EXPLORER', label: '섬 구석구석 탐험', wish: '서울섬 맛집 도장깨기' },
];

const STAT_KEYS = ['life', 'story', 'minigame', 'social', 'explore'];
const between = (rng, [a, b]) => Math.round(a + (b - a) * rng());
const pickOne = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

/** 성격을 고르면 성격 설명 · 대화 빈도 · 좋아하는 것을 채운다 */
export function applyPersonality(card, code, rng = Math.random) {
  const p = PERSONALITY_TYPES.find((x) => x.code === code);
  if (!p) return card;
  const likes = [...new Set([...p.likes, ...(card.likes || [])])].filter((x) => !(card.dislikes || []).includes(x)).slice(0, 5);
  return { ...card, personalityType: code, summary: p.label, talk: between(rng, p.talk), likes };
}

export function applySpeech(card, code) {
  const s = SPEECH_TYPES.find((x) => x.code === code);
  return s ? { ...card, speechType: code, speech: s.speech } : card;
}

/** 경제 성향: 범위 안에서 저축 · 위험을 뽑고, 카지노는 성향이 허락하는 것 중에서 (도박 중독 목표면 적극 쪽) */
export function applyEconomy(card, code, rng = Math.random) {
  const e = ECONOMY_TYPES.find((x) => x.code === code);
  if (!e) return card;
  const gambler = (card.goalTypes || []).includes('GAMBLER');
  const casinoChoices = gambler ? e.casino.filter((c) => c === 'sometimes' || c === 'often') : e.casino;
  const casino = casinoChoices.length ? pickOne(rng, casinoChoices) : e.casino[0];
  const dislikes = casino === 'never' ? [...new Set([...(card.dislikes || []), 'casino'])] : (card.dislikes || []).filter((x) => x !== 'casino');
  return { ...card, economyType: code, saving: between(rng, e.saving), risk: between(rng, e.risk), casino, spending: e.spending, dislikes,
    likes: (card.likes || []).filter((x) => !dislikes.includes(x)) };
}

/** 목표 종류 1~3개 (첫 종류가 꿈 문장). 저축형 · 카지노 안 함이면 도박 중독은 뺀다 */
export function applyGoals(card, codes) {
  let list = [...new Set(codes)].filter((c) => GOAL_TYPES.some((g) => g.code === c)).slice(0, 3);
  if ((card.saving ?? 50) >= 80 || card.casino === 'never') list = list.filter((c) => c !== 'GAMBLER');
  if (!list.length) return { ...card, goalTypes: [] };
  return { ...card, goalTypes: list, wish: GOAL_TYPES.find((g) => g.code === list[0]).wish };
}

/** 이 목표가 지금 고른 것 · 성향과 부딪히는지 (서버 AgentGoalTypes.conflicts 와 같은 규칙) */
export function goalConflicts(card, code, chosen) {
  if (code === 'GAMBLER' && ((card.saving ?? 50) >= 80 || card.casino === 'never')) return true;
  return (code === 'RICH' && chosen.includes('EFFICIENT')) || (code === 'EFFICIENT' && chosen.includes('RICH'));
}

/**
 * 무작위 · 경제 성향 변경용: 부딪히는 목표를 지우지 않고 다른 목표로 다시 뽑는다 → 늘 1~3개 (2026-11-07).
 * 고른 개수(1~3)는 그대로 두고, 비어 있으면 새로 뽑는다.
 */
export function resolveGoals(card, codes, rng = Math.random) {
  const valid = (c) => GOAL_TYPES.some((g) => g.code === c);
  const wanted = [...new Set(codes || [])].filter(valid);
  const source = wanted.length ? wanted : randomGoalCodes(rng);
  const size = Math.max(1, Math.min(3, source.length));
  const out = [];
  for (const c of source) {
    if (out.length >= size) break;
    if (!out.includes(c) && !goalConflicts(card, c, out)) out.push(c);
  }
  const pool = GOAL_TYPES.map((g) => g.code).filter((c) => !source.includes(c));
  while (out.length < size && pool.length) {
    const c = pool.splice(Math.floor(rng() * pool.length) % pool.length, 1)[0];
    if (!goalConflicts(card, c, out)) out.push(c);
  }
  return { ...card, goalTypes: out, wish: GOAL_TYPES.find((g) => g.code === out[0])?.wish ?? card.wish };
}

/** 성향 5개를 따로따로 무작위로 (하나는 높게 · 하나는 낮게 섞어 서로 다르게) */
export function randomStats(rng = Math.random, top = null) {
  const stats = {};
  for (const k of STAT_KEYS) stats[k] = between(rng, [10, 90]);
  if (top && stats[top] < 70) stats[top] = between(rng, [70, 95]);
  // 다 비슷하면(차이 30 미만) 가장 낮은 칸은 더 낮게, 가장 높은 칸은 높게 — 높은 칸을 낮춰 버리는 일이 없게 서로 다른 칸만 고친다
  const values = Object.values(stats);
  if (Math.max(...values) - Math.min(...values) < 30) {
    const order = [...STAT_KEYS].sort((a, b) => stats[a] - stats[b]);
    stats[order[0]] = between(rng, [5, 15]);
    if (stats[order[4]] < 60) stats[order[4]] = between(rng, [60, 90]);
  }
  return stats;
}

export function randomGoalCodes(rng = Math.random) {
  const pool = GOAL_TYPES.map((g) => g.code).sort(() => rng() - 0.5);
  const n = 1 + Math.floor(rng() * 3) % 3;
  const out = [];
  for (const c of pool) {
    if (out.length >= n) break;
    if ((c === 'RICH' && out.includes('EFFICIENT')) || (c === 'EFFICIENT' && out.includes('RICH'))) continue;
    out.push(c);
  }
  return out;
}

/** 칸 하나만 무작위로: personality · speech · stats · economy · goals · all */
export function randomize(card, part = 'all', rng = Math.random) {
  let c = { ...card };
  if (part === 'personality' || part === 'all') c = applyPersonality({ ...c, likes: [] }, pickOne(rng, PERSONALITY_TYPES).code, rng);
  if (part === 'speech' || part === 'all') c = applySpeech(c, pickOne(rng, SPEECH_TYPES).code);
  if (part === 'stats' || part === 'all') c = { ...c, stats: randomStats(rng, PERSONALITY_TYPES.find((p) => p.code === c.personalityType)?.top) };
  if (part === 'goals' || part === 'all') c = resolveGoals(c, randomGoalCodes(rng), rng);
  if (part === 'economy' || part === 'all') c = applyEconomy(c, pickOne(rng, ECONOMY_TYPES).code, rng);
  // 경제 성향과 부딪히는 목표(저축형 + 도박)는 지우지 않고 다시 뽑는다 → 목표는 늘 1~3개
  if (part === 'all' || part === 'economy' || part === 'goals') c = resolveGoals(c, c.goalTypes || [], rng);
  return c;
}
