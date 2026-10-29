// 동글스울 부동산 건물 자리 (순수 데이터 — DOM/three 없이 동작, 건물은 realtyOffice.js)
//  내 집 북쪽 빈 잔디 (main V67 랜드마크 실제 위치 기준으로 다시 고름 · 북악스카이웨이 쪽으로 조금 · 부지 밖 차도 조각을 잔디로 되돌리며 가까운 차도가 멀어짐). 길가 장식(벤치 · 덤불)과 닿지 않게 가장 가까운 차도에서 5칸 넘게 — tests/realtyOffice.test.js
export const REALTY_OFFICE = Object.freeze({ x: 26, z: -28, w: 5, d: 4, h: 2.6 }); // 2026-10-29 지도 정리: 남쪽으로 9칸 (경복궁 앞 동서 큰길 율곡로가 문 앞 5칸 · 예전 z -37)
// 문 앞 E 자리 · 나왔을 때 서는 자리 (정면 = 남쪽 +z, 내 집 쪽)
export const REALTY_DOOR = Object.freeze({ x: REALTY_OFFICE.x, z: REALTY_OFFICE.z + REALTY_OFFICE.d / 2 + 0.7, retZ: REALTY_OFFICE.z + REALTY_OFFICE.d / 2 + 1.7 });
