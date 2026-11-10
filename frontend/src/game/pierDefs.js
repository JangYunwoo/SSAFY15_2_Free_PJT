// 한강 수상택시 선착장 목록 (순수 데이터 — watertaxi.js · scripts/bake-water-mask.mjs)
import { GANGDONG_PIER_TARGET } from './seoulMap.js';

export const PIER_DEFS = [
  { id: 'gangseo', name: '강서', gu: '강서구', lon: 126.817, lat: 37.586 },
  { id: 'ichon', name: '이촌', gu: '용산구', lon: 126.973, lat: 37.518 },
  { id: 'ttukseom', name: '뚝섬', gu: '광진구', lon: 127.067, lat: 37.529 },
  { id: 'gangdong', name: '강동', gu: '강동구', target: GANGDONG_PIER_TARGET },
  { id: 'yeouido', name: '여의도', gu: '영등포구', target: [-38.5, 61.2], bridgeGap: 1 }, // 여의도한강공원 나무 데크 광장 앞 (마포대교 남단 동쪽 · 다리와 2칸 띄우면 공원 앞에 자리가 없어 1칸)
  { id: 'jamwon', name: '잠원', gu: '서초구', target: [33, 77] },            // 반포대교 동쪽 잠원 강가 (논현 가구점 북서쪽)
  { id: 'jamsil', name: '잠실', gu: '송파구', target: [118, 68.5] },         // 롯데월드 뒤(북쪽) 강가 · 잠실대교 남단 동쪽
];
