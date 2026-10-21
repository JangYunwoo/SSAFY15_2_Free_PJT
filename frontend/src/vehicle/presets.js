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
