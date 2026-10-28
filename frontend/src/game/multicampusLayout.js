export const MULTICAMPUS_DESK_X = Object.freeze([-2.7, 0, 2.7]);
// 실내 주민(키 1.7 · 서 있을 때 엉덩이 0.35m)에 맞춘 낮은 책상 · 의자 — 모니터는 +z(의자 쪽)를 봄
export const MULTICAMPUS_DESK = Object.freeze({ z: -1.35, top: 0.6, depth: 0.72, width: 1.75 });
export const MULTICAMPUS_CHAIR = Object.freeze({
  z: -0.6, seatTop: 0.34, seatHeight: 0.08, width: 0.56, depth: 0.5, backHeight: 0.42,
});
// 앉은 자세 무릎 굽힘 (정강이가 의자 앞으로 내려옴 · 다른 주민 화면도 같은 값)
export const STUDY_KNEE = 1.25;
// 앉은 자리: 의자 가운데 · 모니터 쪽(-z)을 봄 · standZ = 다가가서 앉는 곳 (의자 뒤) · aside = 일어나면 서는 곳 (의자 옆, 가운데 통로 쪽)
export const MULTICAMPUS_STUDY_SEAT = Object.freeze({ z: MULTICAMPUS_CHAIR.z, standZ: 0.72, aside: 0.72, yaw: Math.PI });
export const MULTICAMPUS_STUDY_SPOTS = Object.freeze(MULTICAMPUS_DESK_X.map((x) => Object.freeze({
  kind: 'study', x, z: MULTICAMPUS_STUDY_SEAT.standZ, r: 0.72,
  label: '자리에 앉아 공부하기',
  seat: Object.freeze({
    x, z: MULTICAMPUS_STUDY_SEAT.z, yaw: MULTICAMPUS_STUDY_SEAT.yaw,
    stand: Object.freeze([x + (x > 0 ? -1 : 1) * MULTICAMPUS_STUDY_SEAT.aside, MULTICAMPUS_STUDY_SEAT.z]),
  }),
})));
