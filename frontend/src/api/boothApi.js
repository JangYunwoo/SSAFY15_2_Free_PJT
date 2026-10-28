// ============================================================
//  🧺 농부의마켓 부스 사기 · 팔기 API (회원만) — backend booth/MarketBoothController
//  가격 · 소유는 서버가 정함. 여기서 보내는 건 품목 · 수량 · 내 생선 id 뿐
// ============================================================
import { call, newKey } from './v1.js';

const b = (booth) => encodeURIComponent(booth);

export const boothApi = {
  // GET → { booth: { id, name, buys, sells }, crops: [{ itemCode, name, unitPrice, quantity }], fish: [{ id, speciesCode, name, lengthCm, salePrice }], goods: [{ itemCode, name, price, owned }], coinBalance }
  view: (booth) => call('GET', `/me/market-booths/${b(booth)}`),
  // { crops: [{ itemCode, quantity }], fishIds: [], all } → { soldCount, total, coinBalance, thanks }
  sell: (booth, body, key = newKey()) => call('POST', `/me/market-booths/${b(booth)}/sell`, body, key),
  // { itemCode, quantity } → { itemCode, quantity(가진 수), price, coinBalance, thanks }
  buy: (booth, body, key = newKey()) => call('POST', `/me/market-booths/${b(booth)}/buy`, body, key),
};
