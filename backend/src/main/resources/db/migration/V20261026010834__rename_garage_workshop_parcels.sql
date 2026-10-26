-- rename_garage_workshop_parcels
-- V15 에서 주택(한옥 · 흥인지문뷰)으로 만든 필지를 V29 가 차고 · 정비소 등급으로 바꿨는데 이름은 그대로 남아,
-- 섬 위 차고 · 정비소 건물에 "종로 한옥 101호" · "흥인지문뷰 202호 매물 상세 보기" 가 뜨던 것.
-- 필지 코드 · 소유권 · 가격은 그대로 두고 이름만 등급에 맞춘다 (201호는 V20261024160455 에서 강동구로 옮김).
-- 화면 쪽 정본 좌표 표(frontend/src/data/propertyLots.js)의 이름도 같이 바꿨다.
UPDATE property_parcels SET name = '종로 차고 101호' WHERE parcel_code = 'JONGNO-101';
UPDATE property_parcels SET name = '종로 차고 102호' WHERE parcel_code = 'JONGNO-102';
UPDATE property_parcels SET name = '강동 정비소 201호' WHERE parcel_code = 'JONGNO-201';
UPDATE property_parcels SET name = '종로 정비소 202호' WHERE parcel_code = 'JONGNO-202';
