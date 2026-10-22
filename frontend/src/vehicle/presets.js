// 차 한 대의 preset 목록 다루기 (편집기 화면이 쓰는 순수 함수)
//  - 열 때는 장착 중(active) preset, 없으면 목록 맨 앞(서버 정렬: 최근 만든 것)
//  - 차 한 대에 active 는 하나뿐: 장착을 바꾸면 나머지는 모두 false

export const presetToOpen = (items) => items.find((p) => p.active) ?? items[0] ?? null;

/** 저장·이름 바꾸기 응답으로 같은 id 는 바꾸고, 새 preset 은 맨 앞에 */
export function upsertPreset(list, res) {
  return list.some((p) => p.customizationId === res.customizationId)
    ? list.map((p) => (p.customizationId === res.customizationId ? res : p))
    : [res, ...list];
}

export const markActive = (list, customizationId) => list.map((p) => ({ ...p, active: p.customizationId === customizationId }));

export const removePreset = (list, customizationId) => list.filter((p) => p.customizationId !== customizationId);

// ---------- 11단계: 저장 기록 · 옛 데이터 ----------
const CLASS_NAME = { OPEN: '오픈카', KEI: '경차', SEDAN: '세단', SUV: 'SUV', SPORTS: '스포츠카' };
const GRADE_NAME = { COMMON: '일반', PREMIUM: '고급', RARE: '희귀', ELITE: '최상급' };

/** 저장 기록 한 줄: "SUV 희귀 · 📷 · v3" (저장 때 차종 · 등급 · 사진 출처 · 버전). 기록 전 preset 은 빈 문자열 */
export function snapshotLabel(s) {
  if (!s) return '';
  return `${CLASS_NAME[s.bodyClass] ?? s.bodyClass} ${GRADE_NAME[s.gradeCode] ?? s.gradeCode}${s.photo ? ' · 📷' : ''} · v${s.version}`;
}

/**
 * 옛 · 깨진 꾸미기 문서를 안전한 기본값으로 읽기: 지금 계약으로 검사해서 맞으면 그대로,
 * 아니면 기본 꾸미기(base)에 알아볼 수 있는 색 · 마감만 옮긴다 (스티커 · 모르는 필드는 버림).
 * 반환 { doc, fallback, reason: null | 'missing' | 'template' | 'invalid' }
 */
export function safeCustomization(raw, validate, base) {
  if (raw && raw.templateCode === base.templateCode && raw.templateVersion === base.templateVersion && validate(raw).ok) {
    return { doc: raw, fallback: false, reason: null };
  }
  const hex = (v) => (typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v) ? v.toUpperCase() : null);
  const doc = {
    ...base,
    bodyColor: hex(raw?.bodyColor) ?? base.bodyColor,
    secondaryColor: hex(raw?.secondaryColor) ?? base.secondaryColor,
    finish: ['matte', 'glossy', 'metallic'].includes(raw?.finish) ? raw.finish : base.finish,
  };
  const reason = !raw ? 'missing' : raw.templateCode !== base.templateCode || raw.templateVersion !== base.templateVersion ? 'template' : 'invalid';
  return { doc, fallback: true, reason };
}
