// ============================================================
//  정비소 (13번 5장 · 10장 #9) — 화면용 도움 함수. 금액 · 내구도 정본은 서버 VehicleWear
//  - 레이싱 · 카트 10판마다 타는 차 내구도 −10% (최소 50%), 70% 아래면 최고 속도 −3%
//  - 수리비 = 차 가격 × 1% × 깎인 %/10, 한 주 300냥까지 (넘는 부분은 무료)
//  - 서버 플래그(VEHICLE_WEAR_ENABLED)가 꺼져 있으면 정비소를 그리지 않는다
// ============================================================
import { i18n } from '../i18n.js';

/** 정비소를 보일지: 서버가 켰고 고칠 차가 하나라도 있을 때 */
export function showRepairShop(data) {
  return !!data?.enabled && (data.items ?? []).some((it) => it.durability < 100);
}

/** 고칠 차 줄: 내구도 낮은 순. { id, durability, slowed, cost, charge, free, label } */
export function repairRows(data, nameOf = () => i18n.t('repairMyCar')) {
  if (!data?.enabled) return [];
  return (data.items ?? [])
    .filter((it) => it.durability < 100)
    .sort((a, b) => a.durability - b.durability)
    .map((it) => ({
      id: it.vehicleAssetId,
      durability: it.durability,
      slowed: !!it.slowed,
      cost: it.cost,
      charge: it.charge,
      free: it.charge === 0,
      label: i18n.t('repairRowLabel', { name: nameOf(it.vehicleAssetId), durability: it.durability, slowed: it.slowed ? i18n.t('repairSlowed') : '' }),
    }));
}

/** 수리 버튼 글자 */
export function repairButtonText(row) {
  if (row.free) return i18n.t('repairButtonFree');
  if (row.charge < row.cost) return i18n.t('repairButtonDiscount', { charge: row.charge, discount: row.cost - row.charge });
  return i18n.t('repairButton', { charge: row.charge });
}
