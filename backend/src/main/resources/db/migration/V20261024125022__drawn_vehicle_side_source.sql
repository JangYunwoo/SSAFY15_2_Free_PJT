-- drawn_vehicle_side_source
-- 그린 탈것 2판 "앞 + 옆" (docs/designs/drawn-vehicle-front-view.md §8-5): 옆모습 원본 그림도 보관한다.
-- 저장 문서가 깨졌을 때 두 그림으로 다시 만들기 위해. 앞모습 · 옆모습 한 장 탈것은 NULL.
ALTER TABLE drawn_vehicles ADD COLUMN side_source_file_id UUID REFERENCES uploaded_files (id);
-- 같은 원본 그림을 두 탈것이 나눠 갖지 않는다 (source_file_id 와 같은 이유)
CREATE UNIQUE INDEX uq_drawn_vehicle_side_source ON drawn_vehicles (side_source_file_id) WHERE side_source_file_id IS NOT NULL;
