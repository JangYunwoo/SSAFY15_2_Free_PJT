// Dashboard calculations use server quotes only. Cash and property values are shown
// separately because this view does not load bank debt or vehicle resale values.
export const PROPERTY_CATEGORIES = { HOME: '주택', APARTMENT: '아파트', OFFICETEL: '오피스텔', FARM: '텃밭' };

// 텃밭(FARM): 농장 빌딩 텃밭(FARMTOWER-*)과 예전에 산 농장섬 전체(FARMISLAND, V65 부터 새로 팔지 않음).
//  빈 텃밭은 한 칸씩 팔지 않고 목록에 [텃밭 분양받기] 카드 하나로 보여 준다 (농사 담당 · docs/designs/farming-mvp.md §5-1)
export const FARM_LOT_CLAIM_ID = 'farm-lot-claim';
export const isFarmTowerLot = (p) => p?.propertyClass === 'FARM' && (p.claim || String(p.parcelCode || '').startsWith('FARMTOWER-'));
export function farmLotClaimCard(price) {
  return { parcelId: FARM_LOT_CLAIM_ID, claim: true, name: '농장 빌딩 텃밭 분양', district: '농장섬', propertyClass: 'FARM', developmentStage: 'BUILT',
    exteriorStyle: 'FARM', status: 'AVAILABLE', price, incomePerMinute: 0, maintenancePerMinute: 0, netIncomePerMinute: 0,
    description: '농장섬 농장 빌딩의 텃밭 한 칸을 분양받아요. 빈 자리 중 가장 아래층부터 드리고, 다 차면 위층이 새로 생겨요. 받으면 바로 밭 4칸이 생기고 12칸까지 넓힐 수 있어요.' };
}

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
