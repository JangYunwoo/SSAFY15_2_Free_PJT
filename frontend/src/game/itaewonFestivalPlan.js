// 이태원 지구촌 축제 마당 배치 (모델 좌표 · 배율 1.0 → 1단위 = 1칸 · 부지 15×8칸 = x ±7.5 · z ±4)
//  북쪽(-z) 무대 · 남쪽(+z) 경계 가운데 입구 아치 → 입구 통로 → 관객 공간 → 무대가 일직선
//  서쪽 줄: 케밥 · 타코 트럭 · 쌀국수 (동쪽을 봄) · 동쪽 줄: 츄러스 · 커리 · 버블티 (서쪽을 봄)
//  축제 소품은 경동시장(농부의마켓 · 나무색 · 줄무늬 천 차양 · 전구줄)과 겹치지 않게 축제 전용 (파스텔 무지개 · 지그재그 · 깃털 · 풍선 · 색종이)
export const PASTEL = Object.freeze({ mint: '#9fe6cf', lemon: '#fff1a6', pink: '#ffb8d2', sky: '#a6d8f7', lilac: '#cdb8f4', peach: '#ffcfa8' });
export const RAINBOW = Object.freeze([PASTEL.pink, PASTEL.peach, PASTEL.lemon, PASTEL.mint, PASTEL.sky, PASTEL.lilac]);

export const ITAEWON_FESTIVAL_PLAN = Object.freeze({
  half: [7.5, 4],
  // 무대: 넓고 낮은 밝은 원목 (앞 가장자리 바닥 조명) · 뒤에 배경 부스
  stage: { x0: -3.4, x1: 3.4, z0: -2.9, z1: -0.3, h: 0.35 },
  backdrop: { x0: -2.6, x1: 2.6, z0: -3.85, z1: -2.95, h: 2.2 },
  footlights: Array.from({ length: 11 }, (_, i) => [-3 + i * 0.6, -0.42]),
  rugs: [{ x: 0, z: -1.55, r: 1.05 }, { x: 0, z: -1.55, r: 0.6 }],
  samba: { x: 0, z: -1.55 },               // 러그 한가운데 (춤)
  talk: { x: 0, z: 0.45, r: 1.8 },          // 무대 앞에서 말 걸기 (퍼레이드 미니게임)
  ret: [0, 1.7],                            // 퍼레이드 끝나고 돌아오는 자리 (관객 공간)
  drums: [[-2.75, -1.4], [2.75, -1.4]],
  cannons: [[-3.0, -2.52], [3.0, -2.52]],   // 무대 뒤 양 모서리
  fans: [[-3.1, -0.62], [3.1, -0.62]],      // 무대 앞 양 모서리
  poles: [[-3.85, -1.6], [3.85, -1.6]],     // 키 큰 기둥 (깃발 줄을 잇는 곳)
  poleH: 3.3,
  // 먹거리: 노점 가운데 · 앞이 보는 쪽 (rot: 앞 +z 를 돌린 각) · 앞폭 1.2(앞 방향과 직각 = z) · 깊이 1.0 (x)
  booths: [
    { id: 'kebab', name: '케밥', x: -6.2, z: -2.45, rot: Math.PI / 2, awning: 'zigzag', colors: [PASTEL.pink, '#ffffff'] },
    { id: 'pho', name: '쌀국수', x: -6.2, z: 0.75, rot: Math.PI / 2, awning: 'stripe', colors: [PASTEL.sky, '#ffffff'] },
    { id: 'churros', name: '츄러스', x: 6.2, z: -2.45, rot: -Math.PI / 2, awning: 'stripe', colors: [PASTEL.lemon, '#ffffff'] },
    { id: 'curry', name: '커리', x: 6.2, z: -0.85, rot: -Math.PI / 2, awning: 'zigzag', colors: [PASTEL.mint, PASTEL.peach] },
    { id: 'bubbletea', name: '버블티', x: 6.2, z: 0.75, rot: -Math.PI / 2, awning: 'zigzag', colors: [PASTEL.lilac, '#ffffff'] },
  ],
  boothSize: [1.2, 1.0],
  // 타코 트럭: 케밥 · 쌀국수 사이 빈칸에 맞춰 줄임 (길이 1.4 × 폭 1.0) · 판매 창이 동쪽(무대 쪽)
  taco: { x: -6.2, z: -0.85, rot: Math.PI / 2, len: 1.4, wid: 1.0 },
  // 파라솔 테이블 (양옆 · 의자 둘 앉기)
  tables: [[-5.4, 2.9], [5.4, 2.9]],
  chairDx: 0.72,
  // 관객 공간 · 입구 통로 (비워 둠)
  audience: { x0: -3.4, x1: 3.4, z0: -0.1, z1: 3.0 },
  path: { x0: -1.4, x1: 1.4, z0: 3.0, z1: 4.0 },
  crowd: [[-2.0, 0.8], [-0.6, 1.5], [1.0, 0.85], [2.2, 1.6]], // 관객 넷 (박수 · 몸 흔들기)
  // 입구 아치 (남쪽 경계 가운데)
  arch: { z: 3.75, x: 1.7, h: 2.7 },
  // 장식
  balloons: [[-6.85, -3.45], [6.85, -3.45]], // 바구니는 공중 · 줄은 북쪽 말뚝 둘
  banners: [[-4.3, -3.4], [4.3, -3.4]],
  beds: [
    { x0: -4.8, x1: -4.2, z0: 1.5, z1: 2.4 }, { x0: 4.2, x1: 4.8, z0: 1.5, z1: 2.4 },
    { x0: -3.25, x1: -2.05, z0: 3.3, z1: 3.85 }, { x0: 2.05, x1: 3.25, z0: 3.3, z1: 3.85 },
  ],
  // 색종이 (인스턴싱 · 개수 제한): 대포 하나당 한 번에 BURST 장 · 동시에 보이는 건 최대 CONFETTI 장
  confetti: { count: 120, burst: 60, every: 7, life: 6.5 },
});
