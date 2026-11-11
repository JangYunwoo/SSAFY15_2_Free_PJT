// Blender 원본은 m 단위, GLB 정면은 +Z. collision은 건물 본체만 막고 마당은 걸을 수 있다.
export const BUILDING_ASSETS = {
  cardealer: { file: 'vovol_car_showroom', scale: 0.15, siteOffsetX: 2.27, height: 18.97, collision: [-12.2, 12.2, -7.2, 7.2], mapGroundMeshes: ['GEO-SITE-paving'] }, // 맵의 보도블록과 높이 0인 모델 바닥판 중복을 제거 · 현관 위치는 유지
  noryangjin: { file: 'noryangjin_fish_market', scale: 0.12, height: 19.02, collision: [-25.5, 25.5, -9.25, 10.05] },
  king_sejong: { file: 'king_sejong_statue', scale: 0.27, height: 7.42, collision: [-4.25, 4.25, -3.15, 3.15] },
  yi_sun_sin: { file: 'yi_sun_sin_statue', scale: 0.22, height: 12.462, collision: [-3.4, 3.4, -2.9, 2.9] },
};
