// 콘텐츠 스탬프 지도 표시 (docs/1101todo리스트.md #8): 아직 안 한 칸만 큰 지도 · 미니맵에 보여 준다.
//  - 이미 채운 칸은 표시하지 않는다 (섬에 잠긴 콘텐츠는 없음 · 2026-11-05)
//  - 자리는 칸의 길 안내 종류(서버 Item.guide)를 엔진이 실제 위치로 바꾼다 (resolve) · 자리를 못 찾는 칸은 뺀다
//  - 같은 자리를 가리키는 칸은 하나로 합친다 (이름은 · 로 이어 붙임)
export function passportMapMarks(passport, { resolve } = {}) {
  if (!passport || passport.complete || !resolve) return [];
  const marks = new Map();
  for (const item of passport.items || []) {
    if (item.done || !item.guide) continue;
    const at = resolve(item.guide);
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) continue;
    const key = `${Math.round(at.x * 10)},${Math.round(at.z * 10)}`;
    const mark = marks.get(key);
    if (mark) { mark.codes.push(item.code); mark.label = `${mark.label} · ${item.title}`; continue; }
    marks.set(key, { x: at.x, z: at.z, guide: item.guide, codes: [item.code], label: item.title });
  }
  return [...marks.values()];
}

