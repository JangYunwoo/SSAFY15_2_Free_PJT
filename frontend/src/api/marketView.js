import { i18n, localizedErrorMessage } from '../i18n.js';

// 한 탭의 연결 실패가 관계없는 거래까지 막지 않도록 필요한 계약만 읽는다.
export async function loadMarketView(client, tab, filters) {
  const common = { templates: client.templates(), wallet: client.wallet(), me: client.read('/me') };
  const section = tab === 'earn'
    ? { earnings: client.earnings(), sales: client.sales(), purchases: client.purchases() }
    : tab === 'mine'
      ? { designs: client.designs(), licenses: client.licenses(), targets: client.targets() }
      : { listed: client.listings(filters), licenses: client.licenses(), targets: client.targets() };
  const entries = Object.entries({ ...common, ...section });
  return Object.fromEntries(await Promise.all(entries.map(async ([key, value]) => [key, await value])));
}

export function marketMessage(error) {
  if (error.status === 429) return i18n.t('marketErrorBusy');
  if (error.code === 'PRICE_CHANGED') return i18n.t('marketErrorPriceChanged');
  if (error.code === 'NETWORK' || error.code === 'INVALID_RESPONSE') return i18n.t('marketErrorNoResponse');
  if (error.code === 'SESSION_CHANGED') return i18n.t('marketErrorSessionChanged');
  if (i18n.get() === 'ko') return error.message || i18n.t('marketErrorGeneric');
  return localizedErrorMessage(error, i18n.t, 'marketErrorGeneric');
}
