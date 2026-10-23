-- 디자인 장터: 차와 상관없는 "디자인 지문"
--  - 저장 기록의 data_sha256 은 문서 전체(차 id 포함)의 해시라, 산 디자인을 내 차로 옮겨 새로 저장하면 값이 달라진다
--  - design_sha256 은 차 id · 템플릿 · 출처를 뺀 색 · 마감 · 스티커만의 해시 (DesignMarketService.designSha256)
--  - 산 사람 · 남의 판매 글과 지문이 같으면 팔 수 없다. 예전 글은 값이 비어 있고, 다음 판매 등록 때 서버가 채운다
ALTER TABLE design_listings ADD COLUMN design_sha256 CHAR(64);
CREATE INDEX ix_design_listing_design_sha256 ON design_listings(design_sha256);
