// 지도 데이터 출처 (도로망: OpenStreetMap, ODbL 1.0) — 큰 지도 구석·설정 화면에서 같이 씀
//  원본·추출 날짜는 roads.json 의 source (scripts/export-roads.mjs 가 shared/seoul-roads.src.json 에서 옮겨 적음)
import ROADS from './roads.json' with { type: 'json' };

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
export const OSM_LICENSE = 'ODbL 1.0';
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const ROAD_SOURCE = ROADS.source; // 예: OpenStreetMap — BBBike 서울 추출본 (…) 2026-10-18 · ODbL-1.0 — © OpenStreetMap contributors (…)
export const ROAD_EXTRACT_DATE = (ROAD_SOURCE.match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
