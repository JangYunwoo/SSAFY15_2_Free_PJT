import { PROPERTY_LOT_BY_CODE } from '../data/propertyLots.js';
import { RESIDENCE_UNIT_BY_CODE } from '../data/residences.js';
// Dashboard calculations use server quotes only. Cash and property values are shown
// separately because this view does not load bank debt or vehicle resale values.
export const PROPERTY_CATEGORIES = { HOME: '단독주택', APARTMENT: '아파트', OFFICETEL: '오피스텔', FARM: '텃밭' };

// 텃밭(FARM): 농장 빌딩 텃밭(FARMTOWER-*)과 예전에 산 농장섬 전체(FARMISLAND, V68 부터 새로 팔지 않음).
//  빈 텃밭은 한 칸씩 팔지 않고 부동산 창의 [텃밭 분양] 탭에서 분양받는다 (RealtyShop.jsx · docs/designs/farming-mvp.md §5-1)
export const isFarmTowerLot = (p) => p?.propertyClass === 'FARM' && String(p.parcelCode || '').startsWith('FARMTOWER-');

// 동글스울 지도에 실제 건물이 있는 매물: 부동산 필지 자리(propertyLots.js) 또는 주거 건물 세대(residences.js).
//  서버 카탈로그에만 있고 지도에 건물이 없는 매물은 부동산 창 매물 목록에 내지 않는다 (이미 산 것은 내 부동산에 그대로)
export const isOnMapProperty = (p) => PROPERTY_LOT_BY_CODE.has(p?.parcelCode) || RESIDENCE_UNIT_BY_CODE.has(p?.parcelCode);

export function isBrowsableProperty(property) {
  return property?.developmentStage !== 'LAND' && Object.hasOwn(PROPERTY_CATEGORIES, property?.propertyClass)
    && (property.propertyClass !== 'FARM' || property.parcelCode === 'FARMISLAND' || isFarmTowerLot(property));
}

export function propertyAssets(mine, parcels) {
  const quotes = new Map(parcels.map(p => [p.parcelId, p]));
  return mine.filter(p => p.propertyClass !== 'SHOP').reduce((total, p) => {
    const quote = quotes.get(p.parcelId);
    total.propertyValue += Number(quote?.price ?? p.sellQuote?.currentPrice ?? p.purchasePrice ?? 0);
    total.claimable += Number(p.claimableIncome || 0);
    if (p.status === 'ACTIVE') total.perMinute += Number(p.netIncomePerMinute ?? quote?.netIncomePerMinute ?? 0);
    return total;
  }, { propertyValue: 0, claimable: 0, perMinute: 0 });
}

export function marketSeries(market, hours = 24) {
  const entries = (market?.history || []).map(p => ({ time: Date.parse(p.recordedAt), price: Number(p.price) }))
    .filter(p => Number.isFinite(p.time) && Number.isFinite(p.price) && p.price > 0).sort((a,b) => a.time-b.time);
  if (!entries.length) return [];
  const now = Math.max(entries.at(-1).time, Date.parse(market.asOf) || entries.at(-1).time);
  const start = Math.max(entries[0].time, hours ? now - hours * 3600000 : entries[0].time);
  const previous = entries.filter(p => p.time <= start).at(-1);
  const result = entries.filter(p => p.time > start);
  if (previous) result.unshift({ ...previous, time: start });
  const current = Number(market.currentPrice);
  if (Number.isFinite(current) && current > 0 && (!result.length || now > result.at(-1).time)) result.push({time:now,price:current});
  return result;
}

export function quoteChange(series) {
  if (series.length < 2) return 0;
  return (series.at(-1).price - series[0].price) / series[0].price * 100;
}
