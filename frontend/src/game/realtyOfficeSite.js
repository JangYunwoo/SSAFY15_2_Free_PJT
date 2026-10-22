// 서울섬 부동산 건물 자리 (순수 데이터 — DOM/three 없이 동작, 건물은 realtyOffice.js)
//  내 집 북쪽 빈 잔디 · 동대문구 쪽. 길가 장식(벤치 · 덤불)과 닿지 않게 가장 가까운 차도에서 5칸 넘게 — tests/realtyOffice.test.js
export const REALTY_OFFICE = Object.freeze({ x: 33, z: -28, w: 5, d: 4, h: 2.6 });
// 문 앞 E 자리 · 나왔을 때 서는 자리 (정면 = 남쪽 +z, 대각선 차도 쪽)
export const REALTY_DOOR = Object.freeze({ x: REALTY_OFFICE.x, z: REALTY_OFFICE.z + REALTY_OFFICE.d / 2 + 0.7, retZ: REALTY_OFFICE.z + REALTY_OFFICE.d / 2 + 1.7 });
