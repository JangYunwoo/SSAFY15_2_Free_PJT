-- 흥인지문뷰 201호(정비소)를 종로 큰길가에서 강동구 동쪽 빈 땅으로 옮김 (맵 좌표는 frontend src/data/propertyLots.js 가 정본)
--  서버엔 좌표가 없어서 표시용 구(district)만 바꿈 · 필지 코드·이름·가격·소유 기록은 그대로
UPDATE property_parcels SET district = '강동구' WHERE parcel_code = 'JONGNO-201';
