// 지하철 2호선 (주요 역만) · STATIONS 순서는 실제 2호선 순환 방향(시청 → 왕십리 → 잠실 → 강남 → 신도림 → 홍대입구 → 시청)
export const LINE2 = '#33a23d';
export const STATIONS = [
  { id: 'cityhall', name: '시청', lon: 126.9770, lat: 37.5657, near: '덕수궁·광화문' },
  { id: 'wangsimni', name: '왕십리', lon: 127.0371, lat: 37.5613, near: '성동구청·서울숲' },
  { id: 'jamsil', name: '잠실', lon: 127.1000, lat: 37.5133, near: '롯데월드타워·석촌호수' },
  { id: 'gangnam', name: '강남', lon: 127.0276, lat: 37.4979, near: '강남대로·테헤란로' },
  { id: 'sindorim', name: '신도림', lon: 126.8913, lat: 37.5088, near: '구로·영등포' },
  { id: 'hongdae', name: '홍대입구', lon: 126.9245, lat: 37.5572, near: '홍대 거리·연남동' },
];
