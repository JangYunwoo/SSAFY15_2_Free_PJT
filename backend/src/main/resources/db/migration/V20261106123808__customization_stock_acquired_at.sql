-- customization_stock_acquired_at
-- 주민 편지(옷 사기 · 머리 바꾸기)가 "편지가 온 뒤에 산 것"만 인정하려고 꾸미기 재고에 얻은 시각을 남긴다.
-- 이미 있는 줄은 이 마이그레이션이 적용된 시각이 되므로, 이 뒤에 오는 편지보다 항상 앞선다.
ALTER TABLE customization_stock ADD COLUMN acquired_at TIMESTAMPTZ NOT NULL DEFAULT now();
