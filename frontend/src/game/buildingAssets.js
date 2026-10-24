// Blender 원본은 m 단위, GLB 정면은 +Z. collision은 건물 본체만 막고 마당은 걸을 수 있다.
export const BUILDING_ASSETS = {
  cafe_curve: { file: 'starbucks_curve_dt', scale: 0.24, siteOffsetX: 1.5, height: 10.52, collision: [-8.5, 8.5, -5.6, 5.6] },
  cafe_timber: { file: 'starbucks_timber_dt', scale: 0.24, siteOffsetX: 1.5, height: 12.896, collision: [-9.7, 9.8, -6, 6] },
  cafe_garden: { file: 'starbucks_garden_dt', scale: 0.26, siteOffsetX: 1.5, height: 4.716, collision: [-7.3, 7.3, -5, 5.75] },
  salon: { file: 'modern_white_villa', scale: 0.21, height: 7.568, collision: [-7.4, 7.4, -4.9, 4.9] },
  clinic: { file: 'urban_corner_clinic', scale: 0.22, siteOffsetX: 0.59, height: 15.09, collision: [-5.5, 5.5, -3.5, 3.3] }, // 0.34 는 은행보다 두 배 넘게 높아서 줄임 · siteOffsetX 로 현관을 출입구 자리(x -0.37)에 그대로 둠
  cardealer: { file: 'vovol_car_showroom', scale: 0.15, siteOffsetX: 2.27, height: 18.97, collision: [-12.2, 12.2, -7.2, 7.2] }, // 0.19 는 은행보다 한참 높아서 줄임 · siteOffsetX 로 왼쪽 현관을 접근로 끝(x -1.615)에 그대로 둠
  noryangjin: { file: 'noryangjin_fish_market', scale: 0.12, height: 19.02, collision: [-25.5, 25.5, -9.25, 10.05] },
  king_sejong: { file: 'king_sejong_statue', scale: 0.27, height: 7.42, collision: [-4.25, 4.25, -3.15, 3.15] },
  yi_sun_sin: { file: 'yi_sun_sin_statue', scale: 0.22, height: 12.462, collision: [-3.4, 3.4, -2.9, 2.9] },
  dongnimmun: {
    file: 'dongnimmun_gate', scale: 0.19, height: 14.22,
    // 아치 중앙과 앞마당은 열고 교각·전면 돌기둥·표석만 막는다.
    collisions: [
      [-6.1, -3.3, -2.8, 2.8], [3.3, 6.1, -2.8, 2.8],
      [-5.7, -3.6, 4.725, 6.575], [3.6, 5.7, 4.725, 6.575],
      [-4.55, -4.15, 6.55, 6.85],
    ],
  },
};

// 물길과 기존 시설 사이의 마른 땅. 부지 전체를 예약해 나무·선로가 건물을 관통하지 않게 한다.
// 좌표는 넓히기 전(1배) 값 — seoulMap.js LANDMARKS 에 섞이면서 W() 로 넓혀짐 (여기서 따로 쓰지 말 것)
export const CAFE_SITES = [
  { id: 'cafe_curve', gu: '성동구', x: 49.5, z: 4.5, hw: 3.8, hd: 3.1, zone: 1, ground: 'plaza', door: [0, 3.5] },
  { id: 'cafe_timber', gu: '은평구', x: -22, z: -52, hw: 3.9, hd: 3.3, zone: 1, ground: 'plaza', door: [0, 3.7] },
  { id: 'cafe_garden', gu: '강서구', x: -82.5, z: 1.5, hw: 3.6, hd: 3, zone: 1, ground: 'plaza', door: [0, 3.4] },
];
