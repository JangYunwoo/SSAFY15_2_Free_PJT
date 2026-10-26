-- retire_garage_land_parcels
-- 기획 결정 2026-10-26: 차고 칸 · 주차 · 보유 수익이 없어져 쓸모가 없어진 차고 · 정비소 매물과,
-- 지도에 건물(좌표)이 없는데 분양 중이던 빈 토지 · 차고를 새로 팔지 않는다.
-- 이미 산 주민의 소유 · 입장 · 판매는 그대로 둔다 (V68 판매 중지와 같은 방식). 화면도 섬 위 건물의
-- "매물 상세 보기" · 지도 핀을 내린다 (frontend/src/data/propertyLots.js retired).
UPDATE property_parcels SET sale_status = 'DISABLED'
 WHERE parcel_code IN ('JONGNO-101', 'JONGNO-102', 'JONGNO-201', 'JONGNO-202', 'SEONGSU-GARAGE', 'BUKCHON-LAND', 'SEONGSU-LAND');
