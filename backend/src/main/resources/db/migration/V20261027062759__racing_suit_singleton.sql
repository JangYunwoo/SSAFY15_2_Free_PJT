-- racing_suit_singleton
-- 레이싱 슈트는 판매할 수 없는 영구 승급 보상이다. 수량을 쌓지 않고 한 벌만 보유한다.
UPDATE customization_stock SET quantity = 1 WHERE item_code = 'racing_suit';

ALTER TABLE customization_stock
    ADD CONSTRAINT ck_customization_stock_racing_suit_singleton
    CHECK (item_code <> 'racing_suit' OR quantity = 1);
