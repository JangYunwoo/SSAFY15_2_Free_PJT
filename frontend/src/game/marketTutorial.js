const STORAGE_PREFIX = 'seoulisland.marketTutorial.v1';

export const MARKET_TUTORIAL = Object.freeze({
  title: '수산시장 안내',
  lines: Object.freeze([
    '시장 안의 생선 매입상에게 다가가 E를 누르면 판매창이 열려요.',
    '잡은 생선은 종류와 길이에 따라 가격이 달라요. 한 마리씩 또는 모두 팔 수 있어요.',
    '안내를 다시 보고 싶다면 매입상의 판매창에서 튜토리얼을 눌러 주세요.',
  ]),
});

export function marketTutorialKey(player) {
  return `${STORAGE_PREFIX}:${player?.member && player.id ? `member:${player.id}` : 'guest'}`;
}

export function hasSeenMarketTutorial(player, storage = globalThis) {
  try { return (storage.localStorage ?? storage).getItem(marketTutorialKey(player)) === 'done'; }
  catch { return false; }
}

export function markMarketTutorialSeen(player, storage = globalThis) {
  try { (storage.localStorage ?? storage).setItem(marketTutorialKey(player), 'done'); }
  catch { /* 저장소를 못 써도 현재 플레이는 계속한다. */ }
}
