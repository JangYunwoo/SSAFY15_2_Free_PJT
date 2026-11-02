-- 텃밭 칸 상한 12 → 16 (4 × 4).
--  shared/crops.json farm.maxPlots 와 CropCatalog.MAX_PLOTS_LIMIT 가 같이 지킨다. 이미 가진 텃밭은 그대로 (12칸 이하).
ALTER TABLE farm_instances DROP CONSTRAINT ck_farm_instance_plot_count;
ALTER TABLE farm_instances ADD CONSTRAINT ck_farm_instance_plot_count CHECK (plot_count BETWEEN 1 AND 16);

ALTER TABLE farm_plots DROP CONSTRAINT ck_farm_plot_slot;
ALTER TABLE farm_plots ADD CONSTRAINT ck_farm_plot_slot CHECK (slot_index BETWEEN 0 AND 15);
