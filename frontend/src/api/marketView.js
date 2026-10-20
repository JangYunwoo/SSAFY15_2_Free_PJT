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
  if (error.status === 429) return '요청이 잠시 몰렸어요. 잠시 뒤 같은 동작을 다시 해 주세요.';
  if (error.code === 'PRICE_CHANGED') return '판매 가격이 바뀌었어요. 새 가격을 확인하고 다시 구매해 주세요.';
  if (error.code === 'NETWORK' || error.code === 'INVALID_RESPONSE') return '서버 응답을 확인하지 못했어요. 같은 동작으로 다시 시도하면 중복 결제되지 않아요.';
  if (error.code === 'SESSION_CHANGED') return '로그인한 주민이 바뀌었어요. 다시 로그인해 주세요.';
  return error.message || '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}
