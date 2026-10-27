export const MULTICAMPUS_DESK_X = Object.freeze([-2.7, 0, 2.7]);
export const MULTICAMPUS_STUDY_SEAT = Object.freeze({ y: -0.42, z: -0.35, standZ: 0.72, yaw: Math.PI });
export const MULTICAMPUS_STUDY_SPOTS = Object.freeze(MULTICAMPUS_DESK_X.map((x) => Object.freeze({
  kind: 'study', x, z: MULTICAMPUS_STUDY_SEAT.standZ, r: 0.72,
  label: '자리에 앉아 공부하기',
  seat: Object.freeze({ x, z: MULTICAMPUS_STUDY_SEAT.z, yaw: MULTICAMPUS_STUDY_SEAT.yaw }),
})));
export const MULTICAMPUS_CHAIR = Object.freeze({
  seatY: 0.45, seatHeight: 0.1, backY: 0.74, backHeight: 0.52,
});
