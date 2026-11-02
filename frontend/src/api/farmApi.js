// ============================================================
//  🌱 텃밭 API — backend FarmController (docs/designs/farming-mvp.md §4)
//  가격 · 성장 · 희귀 판정은 서버가 정함. 바꾸는 요청은 누를 때마다 새 Idempotency-Key (재시도는 같은 키로)
// ============================================================
import { call, newKey } from './v1.js';

const farm = (id) => `/me/farms/${encodeURIComponent(id)}`;

export const farmApi = {
  // GET /me/farms → { serverTime, timeScale, farms: [{ farmId, parcelCode, name, lotNo|null, floor|null, plotCount, maxPlots, expandPrice|null,
  //   plots: [{ slot, cropCode|null, stage, stages|null, needsWater(심고 첫 물 전), harvestable, readyAt|null(다음 단계), harvestAt|null(다 자람) }] }], inventory: { 아이템코드: 수량 } }
  mine: () => call('GET', '/me/farms'),
  // 409 FARM_PLOT_OCCUPIED · 422 INSUFFICIENT_ITEM(씨앗 없음) · 404 FARM_NOT_OWNED | FARM_PLOT_NOT_FOUND → { farm, inventory }
  plant: (farmId, slot, cropCode, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/plant`, { cropCode }, key),
  // 409 FARM_WATER_NOT_NEEDED → { farm }
  water: (farmId, slot, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/water`, null, key),
  // 심은 칸을 비료 1개로 바로 다 자라게 함 (물 주기 전도 됨) · 409 FARM_FERTILIZER_NOT_NEEDED · 422 INSUFFICIENT_ITEM → { farm, inventory }
  fertilize: (farmId, slot, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/fertilize`, null, key),
  // 409 FARM_NOT_HARVESTABLE → { farm, harvested: [{ itemCode, quantity }], rare, inventory }
  harvest: (farmId, slot, key = newKey()) => call('POST', `${farm(farmId)}/plots/${slot}/harvest`, null, key),
  // 409 FARM_MAX_PLOTS · 422 INSUFFICIENT_COIN → { farm, price, coinBalance }
  expand: (farmId, key = newKey()) => call('POST', `${farm(farmId)}/expand`, null, key),
  // 400 UNKNOWN_CROP | INVALID_QUANTITY · 422 INSUFFICIENT_COIN → { itemCode, quantity(가진 수), price, coinBalance }
  buySeeds: (cropCode, quantity, key = newKey()) => call('POST', '/me/farm-shop/seeds', { cropCode, quantity }, key),
  // 400 INVALID_QUANTITY · 422 INSUFFICIENT_COIN → { itemCode, quantity(가진 수), price, coinBalance }
  buyFertilizer: (quantity, key = newKey()) => call('POST', '/me/farm-shop/fertilizer', { quantity }, key),
  // 400 FARM_ITEM_NOT_SELLABLE | INVALID_QUANTITY · 422 INSUFFICIENT_ITEM → { itemCode, quantity(남은 수), amount, coinBalance }
  sell: (itemCode, quantity, key = newKey()) => call('POST', '/me/farm-shop/crops/sell', { itemCode, quantity }, key),
  // 농장 빌딩 텃밭 분양받기: 빈 칸 중 가장 아래, 다 찼으면 위층에 새 칸
  // 409 FARM_LIMIT_REACHED(한 사람당 하나) · 422 INSUFFICIENT_COIN → { farm(lotNo · floor 포함), price, coinBalance }
  claim: (key = newKey()) => call('POST', '/me/farm-lots', null, key),
  // GET 농장 빌딩 한 층 → { floor, floors, lotsPerFloor, lotPrice, lots: [{ lotNo, owner, mine, farm }] } · 404 FARM_FLOOR_NOT_FOUND
  floor: (floor) => call('GET', `/me/farm-lots?floor=${encodeURIComponent(floor)}`),
};
