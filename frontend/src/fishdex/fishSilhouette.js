// 물고기 도감 2D 실루엣 — 저장소 안에서 코드로 그린 단순 옆모습 (외부 그림 · 사진 · 모델을 쓰지 않음, 팀 소유).
// 어종 표의 "2D·3D 특징" 글만 보고 정한 체형 묶음(shape)마다 비율을 다르게 한다. 최종 그림은 아직 없음 (7번 문서 5장).
// 좌표: viewBox 0 0 120 60, 머리 = 오른쪽(+X, 3D 규칙과 같음).

// h: 몸 높이 비율 · len: 몸 길이(꼬리 제외) · tail: 꼬리 크기 · nose: 주둥이 뾰족함(0 둥금 ~ 1 뾰족) · dorsal: 등지느러미 높이 · belly: 배 처짐
const SHAPES = {
  stream: { h: 0.34, len: 82, tail: 15, nose: 0.6, dorsal: 6, belly: 0 },
  slender: { h: 0.22, len: 86, tail: 11, nose: 0.7, dorsal: 4, belly: 0 },
  deep: { h: 0.52, len: 74, tail: 15, nose: 0.4, dorsal: 9, belly: 0.1 },
  stout: { h: 0.4, len: 80, tail: 14, nose: 0.45, dorsal: 8, belly: 0.1 },
  grouper: { h: 0.46, len: 80, tail: 13, nose: 0.3, dorsal: 9, belly: 0.15 },
  tuna: { h: 0.4, len: 84, tail: 20, nose: 0.75, dorsal: 7, belly: 0.05 },
  round: { h: 0.62, len: 64, tail: 11, nose: 0.2, dorsal: 4, belly: 0.25 },
  ribbon: { h: 0.12, len: 100, tail: 4, nose: 0.9, dorsal: 3, belly: 0 },
  eel: { h: 0.16, len: 98, tail: 6, nose: 0.5, dorsal: 2, belly: 0 },
  flat: { h: 0.58, len: 72, tail: 12, nose: 0.25, dorsal: 3, belly: 0 },
  catfish: { h: 0.3, len: 86, tail: 12, nose: 0.15, dorsal: 4, belly: 0.1, whiskers: true },
  carp: { h: 0.42, len: 78, tail: 15, nose: 0.3, dorsal: 8, belly: 0.1, whiskers: true },
  goby: { h: 0.3, len: 78, tail: 11, nose: 0.1, dorsal: 6, belly: 0.15 },
};

export const FISH_SHAPES = Object.keys(SHAPES);

const r1 = (n) => Math.round(n * 10) / 10;

/** 체형 → SVG path 들 { body, tail, fin, eye: [cx, cy, r], whiskers } (모르는 체형은 stream) */
export function fishSilhouette(shape) {
  const p = SHAPES[shape] || SHAPES.stream;
  const cy = 30;
  const half = (p.h * 60) / 2;
  const head = 112, base = head - p.len; // 머리 끝 · 꼬리 시작
  const noseX = head, noseY = cy - half * 0.1;
  const top = cy - half, bottom = cy + half * (1 + p.belly);
  const mid = base + p.len * 0.45;
  const c = (1 - p.nose) * half; // 주둥이 둥글기
  const body = [
    `M${r1(noseX)} ${r1(noseY)}`,
    `C${r1(noseX - 2)} ${r1(noseY - c)} ${r1(mid + p.len * 0.25)} ${r1(top)} ${r1(mid)} ${r1(top)}`,
    `C${r1(mid - p.len * 0.25)} ${r1(top)} ${r1(base + 4)} ${r1(cy - half * 0.45)} ${r1(base)} ${r1(cy - half * 0.25)}`,
    `L${r1(base)} ${r1(cy + half * 0.25)}`,
    `C${r1(base + 4)} ${r1(cy + half * 0.5)} ${r1(mid - p.len * 0.25)} ${r1(bottom)} ${r1(mid)} ${r1(bottom)}`,
    `C${r1(mid + p.len * 0.25)} ${r1(bottom)} ${r1(noseX - 2)} ${r1(noseY + c + half * 0.2)} ${r1(noseX)} ${r1(noseY)}`,
    'Z',
  ].join(' ');
  const t = p.tail;
  const tail = `M${r1(base + 1)} ${cy} L${r1(base - t)} ${r1(cy - t * 0.9)} Q${r1(base - t * 0.55)} ${cy} ${r1(base - t)} ${r1(cy + t * 0.9)} Z`;
  const fin = p.dorsal > 0
    ? `M${r1(mid - p.len * 0.18)} ${r1(top + 1.5)} L${r1(mid - p.len * 0.05)} ${r1(top - p.dorsal)} L${r1(mid + p.len * 0.12)} ${r1(top + 1)} Z`
    : '';
  const eye = [r1(head - Math.max(6, p.len * 0.1)), r1(cy - half * 0.3), r1(Math.max(1.6, half * 0.16))];
  const whiskers = p.whiskers ? `M${r1(head - 3)} ${r1(cy + half * 0.2)} q8 6 14 4 M${r1(head - 4)} ${r1(cy + half * 0.3)} q6 9 10 12` : '';
  return { body, tail, fin, eye, whiskers };
}
