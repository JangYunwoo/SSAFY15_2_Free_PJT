// ============================================================
//  🌱 텃밭 API — backend FarmController (docs/designs/farming-mvp.md §4)
//  가격 · 성장 · 희귀 판정은 서버가 정함. 바꾸는 요청은 누를 때마다 새 Idempotency-Key (재시도는 같은 키로)
// ============================================================
import { call, newKey } from './v1.js';

const farm = (id) => `/me/farms/${encodeURIComponent(id)}`;

export const farmApi = {
  // GET /me/farms → { serverTime, timeScale, farms: [{ farmId, parcelCode, name, plotCount, maxPlots, expandPrice|null,
  //   plots: [{ slot, cropCode|null, stage, stages|null, needsWater, harvestable, readyAt|null }] }], inventory: { 아이템코드: 수량 } }
  mine: () => call('GET', '/me/farms'),
  // 409 FARM_PLOT_OCCUPIED · 422 INSUFFICIENT_ITEM(씨앗 없음) · 404 FARM_NOT_OWNED | FARM_PLOT_NOT_FOUND → { farm, inventory }
  plant: (farmId, slot, cropCode, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/plant`, { cropCode }, key),
  // 409 FARM_WATER_NOT_NEEDED → { farm }
  water: (farmId, slot, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/water`, null, key),
  // 409 FARM_NOT_HARVESTABLE → { farm, harvested: [{ itemCode, quantity }], rare, inventory }
  harvest: (farmId, slot, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/harvest`, null, key),
  // 409 FARM_MAX_PLOTS · 422 INSUFFICIENT_COIN → { farm, price, coinBalance }
  expand: (farmId, key = newKey()) => call('POST', `${farm(farmId)}/expand`, null, key),
  // 400 UNKNOWN_CROP | INVALID_QUANTITY · 422 INSUFFICIENT_COIN → { itemCode, quantity(가진 수), price, coinBalance }
  buySeeds: (cropCode, quantity, key = newKey()) => call('POST', '/me/farm-shop/seeds', { cropCode, quantity }, key),
  // 400 FARM_ITEM_NOT_SELLABLE | INVALID_QUANTITY · 422 INSUFFICIENT_ITEM → { itemCode, quantity(남은 수), amount, coinBalance }
  sell: (itemCode, quantity, key = newKey()) => call('POST', '/me/farm-shop/crops/sell', { itemCode, quantity }, key),
};
